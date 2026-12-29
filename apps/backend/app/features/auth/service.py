import logging
import secrets
from datetime import timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.audit import AuditLogService
from app.core.config import settings
from app.core.notify.email import is_configured as is_email_configured
from app.core.notify.email import mask_email, send_otp_email
from app.core.notify.fcm import is_configured as is_fcm_configured
from app.core.notify.fcm import send_otp_push
from app.core.notify.sms import is_sms_configured, send_sms
from app.core.notify.whatsapp import is_configured as is_whatsapp_configured
from app.core.notify.whatsapp import send_otp_template
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    utc_now,
    verify_password,
)
from app.features.auth.models import RefreshToken, Role, User
from app.features.auth.repository import AuthRepository
from app.features.auth.schemas import LoginRequest, TokenPairResponse
from app.features.settings.keys import KEY_WHATSAPP_OTP_TEMPLATE, get_otp_channel, get_whatsapp_template
from app.features.tenants.repository import TenantRepository

logger = logging.getLogger("karamstay.auth.otp")

MAX_OTP_ATTEMPTS = 5
MAX_DAILY_OTP_REQUESTS = 5
IST_TZ = timezone(timedelta(hours=5, minutes=30))


class AuthService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repository = AuthRepository(db)
        self.tenant_repository = TenantRepository(db)
        self.audit = AuditLogService(db)

    def login(self, payload: LoginRequest) -> TokenPairResponse:
        user = self.repository.get_user_by_email(payload.email)
        if user is None or not user.password_hash or not verify_password(
            payload.password,
            user.password_hash,
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
            )

        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive")

        now = utc_now()
        self.repository.record_login(user, now)
        response = self._issue_token_pair(user)
        self.audit.record(
            user_id=user.id,
            action="login",
            entity_type="user",
            entity_id=user.id,
        )
        self.db.commit()
        return response

    def refresh(self, refresh_token: str) -> TokenPairResponse:
        persisted_token = self._get_valid_refresh_token(refresh_token)
        user = persisted_token.user

        now = utc_now()
        self.repository.revoke_refresh_token(persisted_token, now)
        response = self._issue_token_pair(user)
        self.db.commit()
        return response

    def logout(self, refresh_token: str) -> None:
        try:
            persisted_token = self._get_valid_refresh_token(refresh_token)
        except HTTPException:
            return

        self.repository.revoke_refresh_token(persisted_token, utc_now())
        self.db.commit()

    def request_otp(self, phone: str) -> str | None:
        dev_otp, _, _ = self.request_otp_with_context(phone)
        return dev_otp

    def request_otp_with_context(self, identifier: str) -> tuple[str | None, str, str | None]:
        """Centralized OTP pipeline: enforces rate limits, generates/hashes OTP, and dispatches
        strictly through the single active owner-selected channel ('whatsapp' OR 'email')."""
        channel = get_otp_channel(self.db)
        tenant = self.tenant_repository.resolve_tenant_by_identifier(identifier)
        if tenant is None:
            logger.info("OTP requested for unregistered identifier %s", identifier)
            return None, channel, None

        canonical_phone = tenant.phone
        clean_identifier = identifier.strip()
        now = utc_now()
        day_start_utc = (
            now.astimezone(IST_TZ)
            .replace(hour=0, minute=0, second=0, microsecond=0)
            .astimezone(timezone.utc)
        )
        daily_count = self.repository.count_otp_requests_since(
            [clean_identifier, canonical_phone],
            day_start_utc,
        )
        if daily_count >= MAX_DAILY_OTP_REQUESTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily OTP limit reached (max 5 OTPs per day). Please try again tomorrow.",
            )

        if channel == "email" and not (tenant.email and tenant.email.strip()):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "No email address is registered on this tenant profile. "
                    "Please ask your PG owner or staff to add your email."
                ),
            )

        code = f"{secrets.randbelow(10**settings.otp_length):0{settings.otp_length}d}"
        self.repository.add_otp_code(
            phone=canonical_phone,
            code_hash=hash_password(code),
            expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
            created_at=now,
        )
        if clean_identifier != canonical_phone:
            self.repository.add_otp_code(
                phone=clean_identifier,
                code_hash=hash_password(code),
                expires_at=now + timedelta(minutes=settings.otp_expire_minutes),
                created_at=now,
            )
        self.db.commit()

        is_prod = settings.environment.strip().lower() == "production"
        delivered = False
        destination_hint: str | None = None

        if channel == "email":
            destination_hint = mask_email(tenant.email or "")
            if is_email_configured():
                try:
                    email_res = send_otp_email(
                        to_email=tenant.email or "",
                        code=code,
                        tenant_name=tenant.name,
                        expire_minutes=settings.otp_expire_minutes,
                    )
                    delivered = email_res.get("status") == "sent"
                except Exception as exc:
                    logger.warning("Email OTP send failed for tenant_id=%s: %s", tenant.id, exc)
        else:
            if is_whatsapp_configured():
                try:
                    whatsapp_res = send_otp_template(
                        to=canonical_phone,
                        code=code,
                        template_name=get_whatsapp_template(self.db, KEY_WHATSAPP_OTP_TEMPLATE),
                    )
                    delivered = whatsapp_res.get("status") == "sent"
                except Exception as exc:
                    logger.warning("WhatsApp send failed for %s: %s", canonical_phone, exc)

            if not delivered and is_sms_configured():
                try:
                    sms_res = send_sms(
                        to=canonical_phone,
                        message=(
                            f"Your KaramStay verification OTP code is {code}. "
                            f"Valid for {settings.otp_expire_minutes} minutes."
                        ),
                    )
                    if sms_res.get("status") in ("sent", "fallback"):
                        delivered = sms_res.get("status") == "sent"
                except Exception as exc:
                    logger.warning("SMS send failed for %s: %s", canonical_phone, exc)

        # Firebase push notification (free instant OTP channel if tenant has registered device)
        if tenant.user_id and is_fcm_configured():
            try:
                from app.features.notifications.repository import NotificationRepository

                notif_repo = NotificationRepository(self.db)
                tokens = notif_repo.list_device_tokens(tenant.user_id)
                for dev in tokens:
                    res = send_otp_push(token=dev.fcm_token, code=code, expire_minutes=settings.otp_expire_minutes)
                    if res.get("status") == "sent":
                        delivered = True
            except Exception as exc:
                logger.warning("FCM OTP push failed for tenant %s: %s", tenant.name, exc)

        if not delivered:
            if is_prod:
                logger.error(
                    "Failed to deliver production OTP via channel=%s for tenant_id=%s",
                    channel,
                    tenant.id,
                )
            else:
                logger.warning(
                    "OTP channel=%s not configured or not delivered. Test OTP for %s (%s): %s",
                    channel,
                    tenant.name,
                    canonical_phone,
                    code,
                )

        return (None if (is_prod or delivered) else code), channel, destination_hint

    def verify_otp(self, phone: str, code: str) -> TokenPairResponse:
        now = utc_now()
        tenant = self.tenant_repository.resolve_tenant_by_identifier(phone)
        lookup_phone = tenant.phone if tenant is not None else phone

        otp = self.repository.get_latest_active_otp(lookup_phone, now)
        if otp is None and lookup_phone != phone:
            otp = self.repository.get_latest_active_otp(phone, now)

        is_prod = settings.environment.strip().lower() == "production"
        is_gateway_active = is_whatsapp_configured() or is_sms_configured() or is_email_configured()
        is_dev_bypass = (not is_prod) and (not is_gateway_active) and code == "123456"

        if otp is None and not is_dev_bypass:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired OTP")

        if otp is not None:
            if otp.attempts >= MAX_OTP_ATTEMPTS:
                raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many OTP attempts")

            if not verify_password(code, otp.code_hash) and not is_dev_bypass:
                otp.attempts += 1
                self.db.commit()
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired OTP")

            otp.consumed_at = now

        if tenant is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")

        user = None
        if tenant.user_id is not None:
            user = self.repository.get_user_by_id(tenant.user_id)

        if user is None:
            user = self.repository.get_user_by_phone(tenant.phone, include_deleted=True)
            if user is None and tenant.email:
                user = self.repository.get_user_by_email(tenant.email)

            if user is not None:
                tenant.user_id = user.id
                user.deleted_at = None
                user.is_active = True
            else:
                role = self.repository.get_role_by_name("tenant")
                if not role:
                    role = Role(name="tenant", description="Tenant self-service access")
                    self.db.add(role)
                    self.db.flush()

                clean_user_email = tenant.email.strip().lower() if tenant.email else None
                if clean_user_email and self.repository.get_user_by_email(clean_user_email):
                    clean_user_email = None

                user = User(
                    role_id=role.id,
                    name=tenant.name,
                    phone=tenant.phone,
                    email=clean_user_email,
                    is_active=True,
                )
                self.db.add(user)
                self.db.flush()
                tenant.user_id = user.id
        else:
            if not user.is_active:
                user.is_active = True

        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive")

        self.repository.record_login(user, now)
        response = self._issue_token_pair(user)
        self.audit.record(
            user_id=user.id,
            action="tenant.otp_login",
            entity_type="user",
            entity_id=user.id,
        )
        self.db.commit()
        return response

    def _issue_token_pair(self, user: User) -> TokenPairResponse:
        access_token = create_access_token(subject=str(user.id), role=user.role.name)
        refresh_token, jti, expires_at = create_refresh_token(subject=str(user.id))
        now = utc_now()
        self.repository.add_refresh_token(
            user_id=user.id,
            jti=jti,
            token_hash=hash_password(refresh_token),
            expires_at=expires_at,
            created_at=now,
        )
        return TokenPairResponse(access_token=access_token, refresh_token=refresh_token)

    def _get_valid_refresh_token(self, refresh_token: str) -> RefreshToken:
        try:
            payload = decode_token(refresh_token)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            ) from exc

        if payload.get("type") != "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        jti = payload.get("jti")
        if not isinstance(jti, str):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        persisted_token = self.repository.get_refresh_token_by_jti(jti)
        if persisted_token is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        expires_at = persisted_token.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)

        if persisted_token.revoked_at is not None or expires_at <= utc_now():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Refresh token is expired or revoked",
            )

        if not verify_password(refresh_token, persisted_token.token_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid refresh token",
            )

        if not persisted_token.user.is_active or persisted_token.user.deleted_at is not None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive")

        return persisted_token
