from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.notify.email import is_configured as is_email_configured
from app.core.notify.whatsapp import is_configured as is_whatsapp_configured
from app.core.rate_limit import limiter
from app.db.session import get_db
from app.features.auth.dependencies import get_current_user
from app.features.auth.models import User
from app.features.auth.schemas import (
    LoginRequest,
    OtpConfigResponse,
    OtpRequestRequest,
    OtpRequestResponse,
    OtpVerifyRequest,
    RefreshTokenRequest,
    TokenPairResponse,
    UserResponse,
)
from app.features.auth.service import AuthService
from app.features.settings.keys import get_otp_channel

router = APIRouter()


@router.post("/login", response_model=TokenPairResponse)
@limiter.limit("10/minute")
def login(
    request: Request,
    payload: LoginRequest,
    db: Annotated[Session, Depends(get_db)],
) -> TokenPairResponse:
    return AuthService(db).login(payload)


@router.post("/refresh", response_model=TokenPairResponse)
def refresh(
    payload: RefreshTokenRequest,
    db: Annotated[Session, Depends(get_db)],
) -> TokenPairResponse:
    return AuthService(db).refresh(payload.refresh_token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(payload: RefreshTokenRequest, db: Annotated[Session, Depends(get_db)]) -> Response:
    AuthService(db).logout(payload.refresh_token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserResponse)
def me(current_user: Annotated[User, Depends(get_current_user)]) -> User:
    return current_user


@router.get("/otp/config", response_model=OtpConfigResponse)
def get_otp_config(db: Annotated[Session, Depends(get_db)]) -> OtpConfigResponse:
    channel = get_otp_channel(db)
    resolved = "email" if channel == "email" else "whatsapp"
    return OtpConfigResponse(
        otp_channel=resolved,
        whatsapp_otp_enabled=(resolved == "whatsapp"),
        email_otp_enabled=(resolved == "email"),
        whatsapp_configured=is_whatsapp_configured(),
        email_configured=is_email_configured(),
    )


@router.post("/otp/request", response_model=OtpRequestResponse)
@limiter.limit("5/minute")
def request_otp(
    request: Request,
    payload: OtpRequestRequest,
    db: Annotated[Session, Depends(get_db)],
) -> OtpRequestResponse:
    dev_otp, channel, destination_hint = AuthService(db).request_otp_with_context(payload.phone)
    msg = (
        "If the tenant account is registered, an OTP has been sent to your registered email."
        if channel == "email"
        else "If the phone number is registered, an OTP has been sent via WhatsApp."
    )
    return OtpRequestResponse(
        message=msg,
        dev_otp=dev_otp,
        channel="email" if channel == "email" else "whatsapp",
        destination_hint=destination_hint,
    )


@router.post("/otp/verify", response_model=TokenPairResponse)
@limiter.limit("10/minute")
def verify_otp(
    request: Request,
    payload: OtpVerifyRequest,
    db: Annotated[Session, Depends(get_db)],
) -> TokenPairResponse:
    return AuthService(db).verify_otp(payload.phone, payload.code)
