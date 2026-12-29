from app.core.security import hash_password
from app.features.auth.models import OtpCode
from app.features.auth.service import AuthService
from app.features.tenants.models import Tenant


def _seed_tenant(db_session, *, phone: str, name: str = "Ravi Kumar") -> Tenant:
    tenant = Tenant(name=name, phone=phone)
    db_session.add(tenant)
    db_session.commit()
    db_session.refresh(tenant)
    return tenant


def _request_otp_with_known_code(db_session, phone: str, code: str) -> None:
    AuthService(db_session).request_otp(phone)
    otp = db_session.query(OtpCode).filter_by(phone=phone).order_by(OtpCode.id.desc()).first()
    otp.code_hash = hash_password(code)
    db_session.commit()


def test_otp_request_for_unknown_phone_does_not_leak_existence(client, db_session):
    response = client.post("/api/v1/auth/otp/request", json={"phone": "+919999999999"})

    assert response.status_code == 200
    assert db_session.query(OtpCode).count() == 0


def test_otp_request_for_known_tenant_creates_a_code(client, db_session):
    _seed_tenant(db_session, phone="+919810000010")

    response = client.post("/api/v1/auth/otp/request", json={"phone": "+919810000010"})

    assert response.status_code == 200
    otp = db_session.query(OtpCode).filter_by(phone="+919810000010").one()
    assert otp.consumed_at is None
    assert otp.attempts == 0


def test_otp_verify_rejects_wrong_code(client, db_session):
    _seed_tenant(db_session, phone="+919810000011")
    client.post("/api/v1/auth/otp/request", json={"phone": "+919810000011"})

    response = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "+919810000011", "code": "000000"},
    )

    assert response.status_code == 401


def test_otp_verify_with_correct_code_logs_in_and_provisions_user(client, db_session):
    _seed_tenant(db_session, phone="+919810000012")
    _request_otp_with_known_code(db_session, "+919810000012", "123456")

    response = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "+919810000012", "code": "123456"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["access_token"]
    assert body["token_type"] == "bearer"

    tenant = db_session.query(Tenant).filter_by(phone="+919810000012").one()
    assert tenant.user_id is not None


def test_otp_verify_reuses_existing_linked_user_on_second_login(client, db_session):
    _seed_tenant(db_session, phone="+919810000014")
    _request_otp_with_known_code(db_session, "+919810000014", "111111")
    client.post("/api/v1/auth/otp/verify", json={"phone": "+919810000014", "code": "111111"})

    tenant = db_session.query(Tenant).filter_by(phone="+919810000014").one()
    first_user_id = tenant.user_id

    _request_otp_with_known_code(db_session, "+919810000014", "222222")
    response = client.post("/api/v1/auth/otp/verify", json={"phone": "+919810000014", "code": "222222"})

    assert response.status_code == 200
    db_session.refresh(tenant)
    assert tenant.user_id == first_user_id


def test_otp_code_cannot_be_reused(client, db_session):
    _seed_tenant(db_session, phone="+919810000015")
    _request_otp_with_known_code(db_session, "+919810000015", "333333")

    first = client.post("/api/v1/auth/otp/verify", json={"phone": "+919810000015", "code": "333333"})
    assert first.status_code == 200

    second = client.post("/api/v1/auth/otp/verify", json={"phone": "+919810000015", "code": "333333"})
    assert second.status_code == 401


def test_otp_max_attempts_locks_out(client, db_session):
    _seed_tenant(db_session, phone="+919810000013")
    client.post("/api/v1/auth/otp/request", json={"phone": "+919810000013"})

    for _ in range(5):
        response = client.post(
            "/api/v1/auth/otp/verify",
            json={"phone": "+919810000013", "code": "000000"},
        )
        assert response.status_code == 401

    locked_response = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "+919810000013", "code": "000000"},
    )
    assert locked_response.status_code == 429


def test_otp_request_normalizes_phone_and_returns_dev_otp(client, db_session):
    # Seed tenant with standard formatted phone
    _seed_tenant(db_session, phone="+919810000099", name="Normalized User")

    # Request OTP with spaces and without +91
    response = client.post("/api/v1/auth/otp/request", json={"phone": "9810000099"})
    assert response.status_code == 200
    data = response.json()
    assert data["dev_otp"] is not None

    # Verify using dev_otp and the alternate phone format
    verify_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9810000099", "code": data["dev_otp"]},
    )
    assert verify_res.status_code == 200
    assert "access_token" in verify_res.json()


def test_production_otp_never_exposes_dev_otp_or_bypass(client, db_session, monkeypatch):
    from app.core.config import settings

    _seed_tenant(db_session, phone="+919810000100", name="Prod Tenant")
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "whatsapp_cloud_api_token", None)
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", None)

    req = client.post("/api/v1/auth/otp/request", json={"phone": "9810000100"})
    assert req.status_code == 200
    assert req.json()["dev_otp"] is None

    bypass = client.post("/api/v1/auth/otp/verify", json={"phone": "+919810000100", "code": "123456"})
    assert bypass.status_code == 401


def test_otp_request_delivers_via_whatsapp_when_configured(client, db_session, monkeypatch):
    from app.core.config import settings

    _seed_tenant(db_session, phone="9810000101", name="WhatsApp Tenant")
    captured: dict = {}

    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "whatsapp_cloud_api_token", "test_meta_token")
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", "1234567890")

    def fake_send_otp(**kwargs):
        captured.update(kwargs)
        return {"status": "sent", "response": {"messages": [{"id": "wamid.123"}]}}

    monkeypatch.setattr("app.features.auth.service.send_otp_template", fake_send_otp)

    req = client.post("/api/v1/auth/otp/request", json={"phone": "+919810000101"})
    assert req.status_code == 200
    assert req.json()["dev_otp"] is None
    assert captured["template_name"] == "karamstay_otp_login"
    assert len(captured["code"]) == settings.otp_length

    verify = client.post("/api/v1/auth/otp/verify", json={"phone": "9810000101", "code": captured["code"]})
    assert verify.status_code == 200
    assert verify.json()["access_token"]


def test_otp_daily_limit_5_per_tenant(client, db_session):
    _seed_tenant(db_session, phone="+919810000102", name="Rate Limited Tenant")
    _seed_tenant(db_session, phone="+919810000103", name="Second Tenant")

    svc = AuthService(db_session)
    for i in range(5):
        # Mix phone formatting to verify canonical + raw deduping still enforces max 5/day
        phone_input = "9810000102" if i % 2 == 0 else "+919810000102"
        code = svc.request_otp(phone_input)
        assert code is not None

    blocked = client.post("/api/v1/auth/otp/request", json={"phone": "+919810000102"})
    assert blocked.status_code == 429
    assert "max 5 OTPs per day" in blocked.json()["message"]

    # Another tenant is completely unaffected
    other = client.post("/api/v1/auth/otp/request", json={"phone": "+919810000103"})
    assert other.status_code == 200


def test_otp_email_channel_pipeline_mutually_exclusive_with_whatsapp(client, db_session, monkeypatch):
    from app.core.config import settings
    from tests.factories import auth_headers, create_user

    create_user(db_session, role_name="owner", email="owner_email_otp@example.com")
    headers = auth_headers(client, email="owner_email_otp@example.com")

    # Seed tenant with email and tenant without email
    tenant_with_email = Tenant(name="Email Tenant", phone="+919810000201", email="tenant.otp@example.com")
    tenant_no_email = Tenant(name="No Email Tenant", phone="+919810000202", email=None)
    db_session.add_all([tenant_with_email, tenant_no_email])
    db_session.commit()

    # Switch owner OTP toggle to Email (auto disables WhatsApp OTP)
    switch_res = client.patch("/api/v1/settings", headers=headers, json={"email_otp_enabled": True})
    assert switch_res.status_code == 200
    assert switch_res.json()["otp_channel"] == "email"

    email_sent: dict = {}
    whatsapp_called = False

    def fake_send_email(**kwargs):
        email_sent.update(kwargs)
        return {"status": "sent", "channel": "email"}

    def fake_send_wa(**kwargs):
        nonlocal whatsapp_called
        whatsapp_called = True
        return {"status": "sent"}

    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "smtp_host", "smtp.gmail.com")
    monkeypatch.setattr(settings, "smtp_username", "karamstays@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "app-password-secret")
    monkeypatch.setattr(settings, "whatsapp_cloud_api_token", "wa_token")
    monkeypatch.setattr(settings, "whatsapp_phone_number_id", "123456789")
    monkeypatch.setattr("app.features.auth.service.send_otp_email", fake_send_email)
    monkeypatch.setattr("app.features.auth.service.send_otp_template", fake_send_wa)

    # Tenant missing email gets clear 422
    no_email_res = client.post("/api/v1/auth/otp/request", json={"phone": "+919810000202"})
    assert no_email_res.status_code == 422

    # Request by phone sends OTP via Email ONLY (WhatsApp stays OFF for OTP)
    req_res = client.post("/api/v1/auth/otp/request", json={"phone": "9810000201"})
    assert req_res.status_code == 200
    body = req_res.json()
    assert body["channel"] == "email"
    assert body["destination_hint"] == "te****@example.com"
    assert body["dev_otp"] is None
    assert whatsapp_called is False
    assert email_sent["to_email"] == "tenant.otp@example.com"

    # Verify works using either phone or tenant email identifier
    verify_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "tenant.otp@example.com", "code": email_sent["code"]},
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["access_token"]


