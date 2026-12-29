import html
import logging
import smtplib
from email.message import EmailMessage
from typing import Any

from app.core.config import settings

logger = logging.getLogger("karamstay.notify.email")


class EmailSendError(Exception):
    pass


def is_configured() -> bool:
    host = (settings.smtp_host or "").strip()
    user = (settings.smtp_username or "").strip()
    password = (settings.smtp_password or "").strip()
    return bool(host and user and password and password != "REPLACE_ME")


def mask_email(email: str) -> str:
    clean = (email or "").strip()
    if "@" not in clean:
        return "***"
    local, domain = clean.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*" if local else "*"
    else:
        masked_local = f"{local[:2]}{'*' * min(4, len(local) - 2)}"
    return f"{masked_local}@{domain}"


def send_otp_email(
    *,
    to_email: str,
    code: str,
    tenant_name: str = "Resident",
    expire_minutes: int | None = None,
) -> dict[str, Any]:
    """Send a 6-digit login OTP email via configured SMTP server (e.g. Gmail SMTP)."""
    if not is_configured():
        logger.warning("Email SMTP not configured; skipping Email OTP send to %s", mask_email(to_email))
        return {"status": "skipped", "reason": "not_configured"}

    ttl = expire_minutes or settings.otp_expire_minutes
    from_email = (settings.smtp_from_email or settings.smtp_username or "").strip()
    from_header = f"{settings.smtp_from_name} <{from_email}>"

    msg = EmailMessage()
    msg["Subject"] = f"{code} is your {settings.app_name} login OTP"
    msg["From"] = from_header
    msg["To"] = to_email.strip()

    plain_body = (
        f"Hello {tenant_name},\n\n"
        f"Your {settings.app_name} resident portal verification code is: {code}\n\n"
        f"This OTP is valid for {ttl} minutes. For your security, do not share this code with anyone.\n\n"
        f"- {settings.app_name} Security Desk"
    )
    safe_name = html.escape(tenant_name)
    html_body = f"""\
<html>
  <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
               background:#F8FAFC; padding:24px; color:#0F172A;">
    <div style="max-width:480px; margin:0 auto; background:#FFFFFF; border:1px solid #E2E8F0;
                border-radius:14px; padding:28px;">
      <div style="font-size:20px; font-weight:800; margin-bottom:6px;">
        Karam<span style="color:#E11D48;">Stay</span>
      </div>
      <div style="font-size:13px; color:#64748B; margin-bottom:20px;">
        Resident Portal Login Verification
      </div>
      <p style="font-size:15px; line-height:1.5; margin:0 0 16px;">
        Hello <strong>{safe_name}</strong>,
      </p>
      <p style="font-size:14px; color:#334155; line-height:1.5; margin:0 0 16px;">
        Use the verification code below to sign in to your KaramStay account:
      </p>
      <div style="background:#FFF1F2; border:1px solid #FECDD3; border-radius:10px;
                  padding:16px; text-align:center; margin:0 0 18px;">
        <span style="font-size:28px; font-weight:800; letter-spacing:8px; color:#BE123C;">{code}</span>
      </div>
      <p style="font-size:13px; color:#475569; margin:0 0 8px;">
        This code is valid for <strong>{ttl} minutes</strong>. Never share it with anyone.
      </p>
      <p style="font-size:12px; color:#94A3B8; margin:16px 0 0;
                border-top:1px solid #E2E8F0; padding-top:12px;">
        If you did not request this OTP, you can safely ignore this email.
      </p>
    </div>
  </body>
</html>
"""
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        host = (settings.smtp_host or "").strip()
        port = int(settings.smtp_port)
        user = (settings.smtp_username or "").strip()
        password = (settings.smtp_password or "").strip()

        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=10) as server:
                server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=10) as server:
                if settings.smtp_use_tls:
                    server.starttls()
                server.login(user, password)
                server.send_message(msg)
    except Exception as exc:
        logger.error("Email OTP send failed for %s: %s", mask_email(to_email), exc)
        raise EmailSendError(str(exc)) from exc

    return {"status": "sent", "channel": "email"}
