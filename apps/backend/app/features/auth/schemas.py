from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(min_length=32)


class OtpRequestRequest(BaseModel):
    phone: str = Field(min_length=5, max_length=255)


class OtpRequestResponse(BaseModel):
    message: str = "If the account is registered, an OTP has been sent."
    dev_otp: str | None = None
    channel: Literal["whatsapp", "email"] = "whatsapp"
    destination_hint: str | None = None


class OtpConfigResponse(BaseModel):
    otp_channel: Literal["whatsapp", "email"] = "whatsapp"
    whatsapp_otp_enabled: bool = True
    email_otp_enabled: bool = False
    whatsapp_configured: bool = False
    email_configured: bool = False


class OtpVerifyRequest(BaseModel):
    phone: str = Field(min_length=5, max_length=255)
    code: str = Field(min_length=4, max_length=8)


class TokenPairResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str | None
    phone: str | None
    is_active: bool
    role: RoleResponse
    created_at: datetime
    updated_at: datetime
