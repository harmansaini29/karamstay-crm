from decimal import Decimal
from functools import lru_cache

from pydantic import AnyHttpUrl, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "KaramStay"
    environment: str = "local"
    database_url: str
    jwt_secret_key: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30
    backend_cors_origins: list[AnyHttpUrl] = []

    whatsapp_cloud_api_token: str | None = None
    whatsapp_phone_number_id: str | None = None
    whatsapp_api_base_url: str = "https://graph.facebook.com/v20.0"
    whatsapp_template_language: str = "en_US"
    whatsapp_otp_button_enabled: bool = False

    firebase_service_account_json: str | None = None
    firebase_service_account_file: str | None = None

    aws_s3_bucket: str | None = None
    aws_region: str = "ap-south-1"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    s3_presigned_url_expire_seconds: int = 300

    # SMS & WhatsApp OTP Gateway Credentials
    sms_gateway_provider: str = "mock"
    twilio_account_sid: str | None = None
    twilio_auth_token: str | None = None
    twilio_from_phone: str | None = None
    fast2sms_api_key: str | None = None
    msg91_auth_key: str | None = None
    msg91_sender_id: str | None = None
    whatsapp_otp_template: str = "karamstay_otp_login"

    rate_limit_enabled: bool = True

    otp_expire_minutes: int = 10
    otp_length: int = 6

    late_fee_grace_days: int = 3
    late_fee_percent_per_day: Decimal = Decimal("1.0")
    invoice_generation_day: int = 1

    # Email SMTP OTP Settings (Used when Owner switches Tenant OTP channel to Email)
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from_email: str | None = None
    smtp_from_name: str = "KaramStay"
    smtp_use_tls: bool = True

    # Smart Collect / Virtual Accounts CMS Settings
    smart_collect_enabled: bool = True
    smart_collect_provider: str = "bank_cms"
    icici_cms_prefix: str = "KARMI"
    icici_cms_ifsc: str = "ICIC0000104"
    icici_cms_webhook_secret: str | None = None
    hdfc_cms_prefix: str = "KARMH"
    hdfc_cms_ifsc: str = "HDFC0000060"
    hdfc_cms_webhook_secret: str | None = None
    smart_collect_webhook_secret: str | None = None
    smart_collect_whitelisted_ips: list[str] = Field(default_factory=list)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
