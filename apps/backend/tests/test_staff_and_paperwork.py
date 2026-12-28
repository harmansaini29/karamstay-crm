import base64
from datetime import date
from decimal import Decimal

from app.core.security import utc_now
from app.features.agreements.models import Agreement
from app.features.payments.models import Invoice, LedgerEntry
from app.features.properties.models import Property, Unit
from app.features.tenants.models import Tenancy, Tenant
from tests.factories import auth_headers, create_user


def test_check_in_creates_paperwork_fee_and_initial_invoice(client, db_session):
    owner = create_user(db_session, role_name="owner", email="owner_pw@test.com")
    prop = Property(owner_id=owner.id, name="Test PG", address="Street 1", property_type="PG")
    db_session.add(prop)
    db_session.flush()

    unit = Unit(
        property_id=prop.id,
        unit_no="Room 101",
        unit_type="private",
        rent=8000,
        deposit=8000,
        status="vacant",
    )
    db_session.add(unit)
    db_session.flush()

    tenant = Tenant(name="Arjun Singh", phone="+919876543299", created_by_id=owner.id)
    db_session.add(tenant)
    db_session.flush()

    headers = auth_headers(client, email=owner.email)
    payload = {
        "tenant_id": tenant.id,
        "unit_id": unit.id,
        "start_date": str(utc_now().date()),
        "monthly_rent": 8500.0,
        "security_deposit": 10000.0,
        "paperwork_fee": 750.0,
        "billing_day": 5,
        "installment_count": 1,
    }
    response = client.post("/api/v1/tenancies", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    data = response.json()
    assert float(data["paperwork_fee"]) == 750.0

    # Verify ledger entries include paperwork_fee
    entries = db_session.query(LedgerEntry).filter(LedgerEntry.tenancy_id == data["id"]).all()
    types = {e.entry_type: float(e.amount) for e in entries}
    assert types.get("paperwork_fee") == 750.0
    assert types.get("security_deposit") == 10000.0
    assert types.get("rent") == 8500.0

    # Verify initial invoice was auto-created for rent + deposit + paperwork_fee = 19250.0
    invoice = db_session.query(Invoice).filter(Invoice.tenancy_id == data["id"]).first()
    assert invoice is not None
    assert float(invoice.amount) == 19250.0
    assert invoice.status == "pending"


def test_staff_dashboard_hides_revenue_and_pending_dues(client, db_session):
    owner = create_user(db_session, role_name="owner", email="owner_dash@test.com")
    staff = create_user(db_session, role_name="staff", email="staff_dash@test.com")

    prop = Property(owner_id=owner.id, name="Staff Guard PG", address="Sector 21", property_type="PG")
    db_session.add(prop)
    db_session.flush()

    unit = Unit(
        property_id=prop.id,
        unit_no="202",
        unit_type="room",
        rent=12000,
        deposit=12000,
        status="occupied",
    )
    db_session.add(unit)
    db_session.flush()

    tenant = Tenant(name="Aman Verma", phone="+919810000088")
    db_session.add(tenant)
    db_session.flush()

    today = utc_now().date()
    tenancy = Tenancy(
        tenant_id=tenant.id,
        unit_id=unit.id,
        start_date=date(2026, 1, 1),
        monthly_rent=Decimal("12000.00"),
        security_deposit=Decimal("12000.00"),
        status="active",
    )
    db_session.add(tenancy)
    db_session.flush()

    invoice = Invoice(
        tenancy_id=tenancy.id,
        billing_period=today.strftime("%Y-%m"),
        due_date=today,
        amount=Decimal("12000.00"),
        status="pending",
    )
    db_session.add(invoice)
    db_session.commit()

    # Owner should see real revenue and dues
    owner_headers = auth_headers(client, email=owner.email)
    owner_res = client.get("/api/v1/analytics/dashboard", headers=owner_headers)
    assert owner_res.status_code == 200
    owner_data = owner_res.json()
    assert float(owner_data["pending_dues_total"]) >= 12000.0

    # Staff must see 0.00 for revenue and dues
    staff_headers = auth_headers(client, email=staff.email)
    staff_res = client.get("/api/v1/analytics/dashboard", headers=staff_headers)
    assert staff_res.status_code == 200
    staff_data = staff_res.json()
    assert float(staff_data["revenue_this_month"]) == 0.0
    assert float(staff_data["pending_dues_total"]) == 0.0


def test_replace_docx_agreement_endpoint(client, db_session):
    owner = create_user(db_session, role_name="owner", email="owner_docx@test.com")
    prop = Property(owner_id=owner.id, name="Docx PG", address="City", property_type="PG")
    db_session.add(prop)
    db_session.flush()

    unit = Unit(property_id=prop.id, unit_no="U1", unit_type="room", rent=5000, deposit=5000)
    db_session.add(unit)
    db_session.flush()

    tenant = Tenant(name="Test Tenant", phone="+919999999901")
    db_session.add(tenant)
    db_session.flush()

    tenancy = Tenancy(
        tenant_id=tenant.id,
        unit_id=unit.id,
        start_date=utc_now().date(),
        monthly_rent=Decimal("5000.00"),
        security_deposit=Decimal("5000.00"),
    )
    db_session.add(tenancy)
    db_session.flush()

    agreement = Agreement(
        tenancy_id=tenancy.id,
        tenant_id=tenant.id,
        template_id="A",
        template_name="Standard Agreement",
        status="pending_tenant_fill",
        tracker_stage=1,
    )
    db_session.add(agreement)
    db_session.commit()

    headers = auth_headers(client, email=owner.email)
    dummy_docx_content = base64.b64encode(b"PK\x03\x04test_docx_content").decode("utf-8")
    payload = {
        "file_name": "reissued_agreement_11month.docx",
        "file_base64": dummy_docx_content,
    }
    res = client.post(f"/api/v1/agreements/{agreement.id}/replace-docx", json=payload, headers=headers)
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["docx_file_name"] == "reissued_agreement_11month.docx"
    assert data["docx_generated_at"] is not None
    assert data["tracker_stage"] >= 2


def test_replace_and_delete_agreement_docx_and_pdf(client, db_session):
    owner = create_user(db_session, role_name="owner", email="owner_ag_crud@test.com")
    prop = Property(owner_id=owner.id, name="Doc CRUD PG", address="Mumbai", property_type="PG")
    db_session.add(prop)
    db_session.flush()

    unit = Unit(property_id=prop.id, unit_no="U9", unit_type="room", rent=10000, deposit=10000)
    db_session.add(unit)
    db_session.flush()

    tenant = Tenant(name="Neha Patil", phone="+919999999902")
    db_session.add(tenant)
    db_session.flush()

    tenancy = Tenancy(
        tenant_id=tenant.id,
        unit_id=unit.id,
        start_date=utc_now().date(),
        monthly_rent=Decimal("10000.00"),
        security_deposit=Decimal("10000.00"),
    )
    db_session.add(tenancy)
    db_session.flush()

    agreement = Agreement(
        tenancy_id=tenancy.id,
        tenant_id=tenant.id,
        template_id="A",
        template_name="Standard Agreement",
        status="docx_generated",
        tracker_stage=2,
    )
    db_session.add(agreement)
    db_session.commit()

    headers = auth_headers(client, email=owner.email)
    docx_b64 = base64.b64encode(b"PK\x03\x04word_bytes").decode("utf-8")
    pdf_b64 = base64.b64encode(b"%PDF-1.4\nmain_pdf_bytes").decode("utf-8")

    # Upload/replace both docx & pdf
    r_docx = client.post(
        f"/api/v1/agreements/{agreement.id}/replace-docx",
        json={"file_name": "custom.docx", "file_base64": docx_b64},
        headers=headers,
    )
    assert r_docx.status_code == 200
    assert r_docx.json()["docx_download_url"]

    r_pdf = client.post(
        f"/api/v1/agreements/{agreement.id}/replace-pdf",
        json={"file_name": "main.pdf", "file_base64": pdf_b64},
        headers=headers,
    )
    assert r_pdf.status_code == 200
    assert r_pdf.json()["pdf_download_url"]

    # Download both
    assert client.get(f"/api/v1/agreements/{agreement.id}/file?doc_type=docx", headers=headers).status_code == 200
    assert client.get(f"/api/v1/agreements/{agreement.id}/file?doc_type=pdf", headers=headers).status_code == 200

    # Delete docx -> docx gone, pdf still available
    del_docx = client.delete(f"/api/v1/agreements/{agreement.id}/file?doc_type=docx", headers=headers)
    assert del_docx.status_code == 200
    assert del_docx.json()["docx_file_name"] is None
    assert del_docx.json()["docx_download_url"] is None
    assert del_docx.json()["pdf_download_url"] is not None
    assert client.get(f"/api/v1/agreements/{agreement.id}/file?doc_type=docx", headers=headers).status_code == 404

    # Delete pdf -> pdf gone too
    del_pdf = client.delete(f"/api/v1/agreements/{agreement.id}/file?doc_type=pdf", headers=headers)
    assert del_pdf.status_code == 200
    assert del_pdf.json()["pdf_download_url"] is None
    assert client.get(f"/api/v1/agreements/{agreement.id}/file?doc_type=pdf", headers=headers).status_code == 404


def test_check_in_proration_toggle_and_token_deduction(client, db_session):
    owner = create_user(db_session, role_name="owner", email="owner_prorate@test.com")
    staff = create_user(db_session, role_name="staff", email="staff_prorate@test.com")
    prop = Property(owner_id=owner.id, name="Prorate PG", address="Powai", property_type="PG")
    db_session.add(prop)
    db_session.flush()

    u1 = Unit(property_id=prop.id, unit_no="P1", unit_type="private", rent=9000, deposit=10000, status="vacant")
    u2 = Unit(property_id=prop.id, unit_no="P2", unit_type="private", rent=9000, deposit=10000, status="vacant")
    db_session.add_all([u1, u2])
    db_session.flush()

    t1 = Tenant(name="Tenant Prorated", phone="+919876500001")
    t2 = Tenant(name="Tenant FullMonth", phone="+919876500002")
    db_session.add_all([t1, t2])
    db_session.commit()

    staff_headers = auth_headers(client, email=staff.email)

    # Toggle ON on Nov 10 (30-day month): 30 - 10 = 20 days -> 9000 * 20/30 = 6000;
    # plus 10000 deposit + 500 paperwork - 2000 token = 14500 initial invoice; monthly_rent remains 9000.
    r1 = client.post(
        "/api/v1/tenancies",
        json={
            "tenant_id": t1.id,
            "unit_id": u1.id,
            "start_date": "2026-11-10",
            "monthly_rent": 9000.0,
            "security_deposit": 10000.0,
            "paperwork_fee": 500.0,
            "token_amount": 2000.0,
            "prorate_first_month": True,
            "billing_day": 1,
            "installment_count": 1,
        },
        headers=staff_headers,
    )
    assert r1.status_code == 201, r1.text
    d1 = r1.json()
    assert float(d1["monthly_rent"]) == 9000.0
    assert float(d1["first_month_rent"]) == 6000.0
    assert float(d1["token_amount"]) == 2000.0
    assert d1["prorate_first_month"] is True

    inv1 = db_session.query(Invoice).filter(Invoice.tenancy_id == d1["id"]).one()
    assert float(inv1.amount) == 14500.0

    # Toggle OFF on Nov 10: full 9000 rent + 10000 deposit - 1500 token = 17500 initial invoice
    r2 = client.post(
        "/api/v1/tenancies",
        json={
            "tenant_id": t2.id,
            "unit_id": u2.id,
            "start_date": "2026-11-10",
            "monthly_rent": 9000.0,
            "security_deposit": 10000.0,
            "paperwork_fee": 0.0,
            "token_amount": 1500.0,
            "prorate_first_month": False,
            "billing_day": 1,
            "installment_count": 1,
        },
        headers=staff_headers,
    )
    assert r2.status_code == 201, r2.text
    d2 = r2.json()
    assert float(d2["monthly_rent"]) == 9000.0
    assert float(d2["first_month_rent"]) == 9000.0

    inv2 = db_session.query(Invoice).filter(Invoice.tenancy_id == d2["id"]).one()
    assert float(inv2.amount) == 17500.0
