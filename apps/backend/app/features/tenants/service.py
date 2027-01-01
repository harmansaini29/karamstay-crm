import calendar
import re
from datetime import date
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import AuditLogService
from app.core.property_payments import get_configured_upi_for_property
from app.core.security import utc_now
from app.features.agreements.models import Agreement
from app.features.auth.models import Role, User
from app.features.notifications.models import Notification
from app.features.payments.models import Invoice, LedgerEntry
from app.features.properties.models import Bed, InventoryItem
from app.features.properties.repository import PropertyRepository
from app.features.tenants.models import Tenancy, Tenant
from app.features.tenants.repository import TenantRepository
from app.features.tenants.schemas import (
    TenancyCheckoutRequest,
    TenancyCreate,
    TenancyRentUpdate,
    TenantCreate,
    TenantUpdate,
)


def calculate_first_month_rent(
    monthly_rent: Decimal,
    start_date: date,
    prorate: bool,
) -> tuple[Decimal, int, int]:
    """Return (current_month_rent, billable_days, days_in_month).

    When prorate is True and check-in day > 1, days prior to check-in (start_date.day)
    are deducted from the month's total days (e.g. day 10 in a 30-day month -> 20 days).
    Full monthly_rent still applies from next month onwards.
    """
    days_in_month = calendar.monthrange(start_date.year, start_date.month)[1]
    if not prorate or start_date.day <= 1:
        return monthly_rent, days_in_month, days_in_month
    billable_days = max(0, days_in_month - start_date.day)
    prorated = (monthly_rent * Decimal(billable_days) / Decimal(days_in_month)).quantize(Decimal("0.01"))
    return prorated, billable_days, days_in_month


class TenantService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repository = TenantRepository(db)
        self.property_repository = PropertyRepository(db)
        self.audit = AuditLogService(db)

    def list_tenants(self, current_user: User) -> list[Tenant]:
        return self.repository.list_tenants(current_user.id, current_user.role.name)

    def create_tenant(self, payload: TenantCreate, current_user: User) -> Tenant:
        clean_phone = re.sub(r"[\s\-\(\)]", "", payload.phone.strip())
        if self.repository.get_tenant_by_phone(clean_phone) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant with this phone number already exists",
            )

        digits = "".join(c for c in clean_phone if c.isdigit())
        phone_candidates = [clean_phone]
        if len(digits) >= 10:
            last10 = digits[-10:]
            for cand in (last10, f"+91{last10}", f"91{last10}", f"0{last10}"):
                if cand not in phone_candidates:
                    phone_candidates.append(cand)

        # If a tenant with this phone was previously archived (soft-deleted), restore & update
        # instead of colliding on the unique tenants.phone constraint.
        archived_tenant = self.db.scalar(
            select(Tenant).where(
                Tenant.phone.in_(phone_candidates),
                Tenant.deleted_at.is_not(None),
            )
        )

        stmt_user = select(User).where(User.phone.in_(phone_candidates))
        existing_user = self.db.scalars(stmt_user).first()
        if existing_user is not None:
            existing_user.deleted_at = None
            existing_user.is_active = True
            user_id = existing_user.id
        else:
            user_id = None

        if not user_id:
            role_stmt = select(Role).where(Role.name == "tenant")
            tenant_role = self.db.scalars(role_stmt).first()
            if not tenant_role:
                tenant_role = Role(name="tenant", description="Tenant self-service access")
                self.db.add(tenant_role)
                self.db.flush()

            clean_email = payload.email.strip().lower() if payload.email else None
            if clean_email:
                email_user = self.db.scalar(select(User).where(User.email == clean_email))
                if email_user:
                    clean_email = None

            new_user = User(
                role_id=tenant_role.id,
                name=payload.name.strip(),
                phone=clean_phone,
                email=clean_email,
                is_active=True,
            )
            self.db.add(new_user)
            self.db.flush()
            user_id = new_user.id

        clean_tenant_email = payload.email.strip().lower() if payload.email else None
        if archived_tenant is not None:
            archived_tenant.deleted_at = None
            archived_tenant.user_id = user_id
            archived_tenant.name = payload.name.strip()
            archived_tenant.phone = clean_phone
            archived_tenant.email = clean_tenant_email
            archived_tenant.date_of_birth = payload.date_of_birth
            archived_tenant.occupation = payload.occupation
            archived_tenant.emergency_contact_name = payload.emergency_contact_name
            archived_tenant.emergency_contact_phone = payload.emergency_contact_phone
            archived_tenant.owner_notes = payload.owner_notes
            archived_tenant.status = "active"
            archived_tenant.updated_by_id = current_user.id
            tenant = archived_tenant
        else:
            tenant = Tenant(
                user_id=user_id,
                name=payload.name.strip(),
                phone=clean_phone,
                email=clean_tenant_email,
                date_of_birth=payload.date_of_birth,
                occupation=payload.occupation,
                emergency_contact_name=payload.emergency_contact_name,
                emergency_contact_phone=payload.emergency_contact_phone,
                owner_notes=payload.owner_notes,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            self.repository.add_tenant(tenant)

        try:
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant or account with this phone number or email already exists.",
            ) from exc
        self.audit.record(
            user_id=current_user.id,
            action="tenant.create",
            entity_type="tenant",
            entity_id=tenant.id,
        )
        # Notify active staff members
        staff_stmt = (
            select(User.id)
            .join(Role, Role.id == User.role_id)
            .where(Role.name == "staff", User.is_active.is_(True), User.deleted_at.is_(None))
        )
        staff_ids = list(self.db.scalars(staff_stmt))
        for s_id in staff_ids:
            self.db.add(
                Notification(
                    user_id=s_id,
                    channel="in_app",
                    notification_type="tenant_onboarded",
                    title="New Tenant Onboarded",
                    message=f"Tenant {tenant.name} ({tenant.phone}) has been registered in the system.",
                    status="unread",
                )
            )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant or account with this phone number or email already exists.",
            ) from exc
        self.db.refresh(tenant)
        return tenant

    def get_tenant_for_user(self, tenant_id: int, current_user: User) -> Tenant:
        tenant = self.repository.get_tenant(tenant_id)
        if tenant is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
        if current_user.role.name == "tenant":
            if tenant.user_id != current_user.id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tenant access denied")
        elif current_user.role.name == "manager" and not self.repository.manager_has_tenant(
            current_user.id,
            tenant_id,
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tenant access denied")
        # owner, accountant, and staff get unrestricted read access for finance/ops visibility
        return tenant

    def get_my_profile(self, current_user: User) -> Tenant:
        tenant = self.repository.get_tenant_by_user_id(current_user.id)
        if tenant is None and current_user.phone:
            tenant = self.repository.get_tenant_by_phone(current_user.phone)
            if tenant is not None:
                tenant.user_id = current_user.id
                self.db.commit()
        if tenant is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant profile not found")
        return tenant

    def update_tenant(self, tenant_id: int, payload: TenantUpdate, current_user: User) -> Tenant:
        tenant = self.get_tenant_for_user(tenant_id, current_user)
        update_data = payload.model_dump(exclude_unset=True)
        if "phone" in update_data and update_data["phone"]:
            update_data["phone"] = re.sub(r"[\s\-\(\)]", "", str(update_data["phone"]).strip())
        for field, value in update_data.items():
            setattr(tenant, field, value)
        tenant.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="tenant.update",
            entity_type="tenant",
            entity_id=tenant.id,
            metadata=update_data,
        )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A tenant or account with this phone number or email already exists.",
            ) from exc
        self.db.refresh(tenant)
        return tenant

    def _resolve_and_lock_beds(self, unit_id: int, bed_ids: list[int]) -> list[Bed]:
        if len(set(bed_ids)) != len(bed_ids):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Duplicate bed_ids")
        beds: list[Bed] = []
        for bed_id in bed_ids:
            bed = self.property_repository.get_bed(bed_id)
            if bed is None or bed.unit_id != unit_id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Bed {bed_id} not found on this unit",
                )
            if bed.status != "vacant":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Bed {bed_id} is already occupied",
                )
            beds.append(bed)
        return beds

    def check_in(self, payload: TenancyCreate, current_user: User) -> Tenancy:
        tenant = self.repository.get_tenant(payload.tenant_id)
        if tenant is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")

        unit = self.property_repository.get_unit(payload.unit_id)
        if unit is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unit not found")
        self.property_repository.get_property(unit.property_id)
        if current_user.role.name == "manager" and not self.property_repository.manager_has_property(
            current_user.id,
            unit.property_id,
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Property access denied")

        # Bed-level tenancies (shared/PG rooms) can coexist on one unit, so only the
        # whole-unit booking path (bed_ids is None) blocks on an existing active tenancy.
        beds: list[Bed] = []
        if payload.bed_ids is not None:
            beds = self._resolve_and_lock_beds(unit.id, payload.bed_ids)
        elif self.repository.get_active_tenancy_for_unit(unit.id) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Unit already has an active tenancy",
            )

        current_month_rent, billable_days, days_in_month = calculate_first_month_rent(
            payload.monthly_rent,
            payload.start_date,
            payload.prorate_first_month,
        )

        tenancy = Tenancy(
            tenant_id=tenant.id,
            unit_id=unit.id,
            start_date=payload.start_date,
            monthly_rent=payload.monthly_rent,
            security_deposit=payload.security_deposit,
            paperwork_fee=payload.paperwork_fee,
            token_amount=payload.token_amount,
            prorate_first_month=payload.prorate_first_month,
            first_month_rent=current_month_rent,
            billing_day=payload.billing_day,
            bed_ids=payload.bed_ids,
            status="active",
            created_by_id=current_user.id,
            updated_by_id=current_user.id,
        )
        self.repository.add_tenancy(tenancy)
        try:
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This unit or bed already has an active tenancy.",
            ) from exc

        from app.features.payments.smart_collect import assign_virtual_account_to_tenancy

        assign_virtual_account_to_tenancy(self.db, tenancy)
        self.db.flush()

        for bed in beds:
            bed.status = "occupied"
            bed.updated_by_id = current_user.id

        gross_initial_due = current_month_rent + payload.security_deposit + payload.paperwork_fee
        net_initial_due = max(Decimal("0.00"), gross_initial_due - payload.token_amount)
        is_prorated = payload.prorate_first_month and payload.start_date.day > 1 and billable_days < days_in_month
        rent_desc = (
            f"Prorated current month rent ({billable_days}/{days_in_month} days) on check-in"
            if is_prorated
            else "First month rent due on check-in"
        )

        if payload.installment_count <= 1:
            self.repository.add_ledger_entry(
                LedgerEntry(
                    tenancy_id=tenancy.id,
                    entry_type="security_deposit",
                    direction="debit",
                    amount=payload.security_deposit,
                    occurred_on=payload.start_date,
                    description="Security deposit due on check-in",
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                ),
            )
            self.repository.add_ledger_entry(
                LedgerEntry(
                    tenancy_id=tenancy.id,
                    entry_type="rent",
                    direction="debit",
                    amount=current_month_rent,
                    occurred_on=payload.start_date,
                    description=rent_desc,
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                ),
            )
            if payload.paperwork_fee > Decimal("0.00"):
                self.repository.add_ledger_entry(
                    LedgerEntry(
                        tenancy_id=tenancy.id,
                        entry_type="paperwork_fee",
                        direction="debit",
                        amount=payload.paperwork_fee,
                        occurred_on=payload.start_date,
                        description="Paperwork and onboarding fee due on check-in",
                        created_by_id=current_user.id,
                        updated_by_id=current_user.id,
                    ),
                )
            if payload.token_amount > Decimal("0.00"):
                self.repository.add_ledger_entry(
                    LedgerEntry(
                        tenancy_id=tenancy.id,
                        entry_type="token_adjustment",
                        direction="credit",
                        amount=payload.token_amount,
                        occurred_on=payload.start_date,
                        description="Booking token amount deducted from initial booking dues",
                        created_by_id=current_user.id,
                        updated_by_id=current_user.id,
                    ),
                )
        else:
            # Booking-time dues (deposit + current month rent + paperwork_fee - token_amount)
            # split across installments; recurring monthly rent from next month uses tenancy.monthly_rent.
            total_due = net_initial_due
            n = payload.installment_count
            base_amount = (total_due / n).quantize(Decimal("0.01"))
            allocated = Decimal("0.00")
            for i in range(n):
                is_last = i == n - 1
                amount = (total_due - allocated) if is_last else base_amount
                allocated += amount
                self.repository.add_ledger_entry(
                    LedgerEntry(
                        tenancy_id=tenancy.id,
                        entry_type="booking_installment",
                        direction="debit",
                        amount=amount,
                        occurred_on=payload.start_date,
                        description=f"Booking due installment {i + 1}/{n}",
                        created_by_id=current_user.id,
                        updated_by_id=current_user.id,
                    ),
                )

        # Auto-generate initial invoice for check-in dues
        billing_period = payload.start_date.strftime("%Y-%m")
        existing_invoice = self.db.scalar(
            select(Invoice).where(
                Invoice.tenancy_id == tenancy.id,
                Invoice.billing_period == billing_period,
                Invoice.deleted_at.is_(None),
            )
        )
        if existing_invoice is None:
            initial_invoice_amount = (
                (net_initial_due / payload.installment_count).quantize(Decimal("0.01"))
                if payload.installment_count > 1
                else net_initial_due
            )
            if initial_invoice_amount > Decimal("0.00"):
                initial_invoice = Invoice(
                    tenancy_id=tenancy.id,
                    billing_period=billing_period,
                    due_date=payload.start_date,
                    amount=initial_invoice_amount,
                    status="pending",
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                )
                self.db.add(initial_invoice)

        unit.status = "occupied"
        unit.updated_by_id = current_user.id

        # Auto-initialize legal rental agreement for this tenancy so room allocation
        # and agreement track sync immediately
        existing_ag = self.db.scalar(
            select(Agreement).where(Agreement.tenancy_id == tenancy.id, Agreement.deleted_at.is_(None))
        )
        if existing_ag is None:
            new_agreement = Agreement(
                tenancy_id=tenancy.id,
                tenant_id=tenant.id,
                template_id="A",
                template_name="Standard Agreement",
                status="form_submitted",
                tracker_stage=1,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            self.db.add(new_agreement)

        # Dispatch in-app check-in notifications to tenant and owner/managers
        if tenant.user_id:
            self.db.add(
                Notification(
                    user_id=tenant.user_id,
                    channel="in_app",
                    notification_type="check_in_confirmed",
                    title="Check-In Confirmed",
                    message=f"Welcome {tenant.name}! Your check-in for Unit {unit.unit_no} has been confirmed.",
                    status="unread",
                )
            )
        owner_manager_stmt = (
            select(User.id)
            .join(Role, Role.id == User.role_id)
            .where(Role.name.in_(["owner", "manager"]), User.is_active.is_(True), User.deleted_at.is_(None))
        )
        for u_id in self.db.scalars(owner_manager_stmt):
            if u_id != current_user.id:
                self.db.add(
                    Notification(
                        user_id=u_id,
                        channel="in_app",
                        notification_type="tenant_checked_in",
                        title="Tenant Checked In",
                        message=f"{tenant.name} has checked in to Unit {unit.unit_no}.",
                        status="unread",
                    )
                )

        self.audit.record(
            user_id=current_user.id,
            action="tenancy.check_in",
            entity_type="tenancy",
            entity_id=tenancy.id,
            metadata={"tenant_id": tenant.id, "unit_id": unit.id, "bed_ids": payload.bed_ids},
        )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Could not complete check-in due to an active tenancy or conflicting record.",
            ) from exc
        self.db.refresh(tenancy)
        return tenancy

    def _get_tenancy_for_user(self, tenancy_id: int, current_user: User) -> Tenancy:
        tenancy = self.repository.get_tenancy(tenancy_id)
        if tenancy is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenancy not found")
        role = current_user.role.name
        if role == "tenant":
            tenant = self.repository.get_tenant_by_user_id(current_user.id)
            if tenant is None or tenancy.tenant_id != tenant.id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tenancy access denied")
        elif role == "manager":
            unit = self.property_repository.get_unit(tenancy.unit_id)
            if unit is not None and not self.property_repository.manager_has_property(
                current_user.id,
                unit.property_id,
            ):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Property access denied")
        return tenancy

    def get_tenancy_detail(self, tenancy_id: int, current_user: User) -> Tenancy:
        return self._get_tenancy_for_user(tenancy_id, current_user)

    def list_tenancies(
        self,
        current_user: User,
        *,
        tenant_id: int | None = None,
        property_id: int | None = None,
    ) -> list[Tenancy]:
        return self.repository.list_tenancies(
            current_user_id=current_user.id,
            role_name=current_user.role.name,
            tenant_id=tenant_id,
            property_id=property_id,
        )

    def get_my_tenancy_context(self, current_user: User) -> dict:
        tenant = self.repository.get_tenant_by_user_id(current_user.id)
        if tenant is None:
            return {
                "id": None,
                "tenant_id": None,
                "unit_id": None,
                "start_date": None,
                "monthly_rent": Decimal("0.00"),
                "security_deposit": Decimal("0.00"),
                "paperwork_fee": Decimal("0.00"),
                "billing_day": 1,
                "status": "pending_assignment",
                "bed_ids": None,
                "unit": None,
                "virtual_account_number": None,
                "virtual_ifsc": None,
                "virtual_vpa": None,
                "bank_provider": None,
                "virtual_account_name": None,
            }
        tenancy = self.repository.get_active_tenancy_for_tenant(tenant.id)
        if tenancy is None:
            return {
                "id": None,
                "tenant_id": tenant.id,
                "unit_id": None,
                "start_date": None,
                "monthly_rent": Decimal("0.00"),
                "security_deposit": Decimal("0.00"),
                "paperwork_fee": Decimal("0.00"),
                "billing_day": 1,
                "status": "pending_assignment",
                "bed_ids": None,
                "unit": None,
                "virtual_account_number": None,
                "virtual_ifsc": None,
                "virtual_vpa": None,
                "bank_provider": None,
                "virtual_account_name": None,
            }

        if not tenancy.virtual_account_number:
            from app.features.payments.smart_collect import assign_virtual_account_to_tenancy

            assign_virtual_account_to_tenancy(self.db, tenancy)
            self.db.commit()
            self.db.refresh(tenancy)

        unit = self.property_repository.get_unit(tenancy.unit_id)
        unit_ctx = None
        if unit is not None:
            property_ = self.property_repository.get_property(unit.property_id)
            unit_ctx = {
                "id": unit.id,
                "unit_no": unit.unit_no,
                "building": unit.building,
                "floor": unit.floor,
                "property_id": unit.property_id,
                "property_name": property_.name if property_ is not None else "",
                "payment_upi_id": (
                    (
                        property_.payment_upi_id.strip()
                        if property_.payment_upi_id and property_.payment_upi_id.strip()
                        else get_configured_upi_for_property(
                            property_name=property_.name,
                            property_id=property_.id,
                            db_upi_id=property_.payment_upi_id,
                        )
                    )
                    if property_ is not None
                    else None
                ),
            }
        bed_labels = None
        if tenancy.bed_ids:
            bed_objs = list(self.db.scalars(select(Bed).where(Bed.id.in_(tenancy.bed_ids))))
            if bed_objs:
                bed_labels = [b.bed_no for b in bed_objs]

        return {
            "id": tenancy.id,
            "tenant_id": tenancy.tenant_id,
            "unit_id": tenancy.unit_id,
            "start_date": tenancy.start_date,
            "monthly_rent": tenancy.monthly_rent,
            "security_deposit": tenancy.security_deposit,
            "paperwork_fee": tenancy.paperwork_fee,
            "token_amount": tenancy.token_amount,
            "prorate_first_month": tenancy.prorate_first_month,
            "first_month_rent": tenancy.first_month_rent,
            "billing_day": tenancy.billing_day,
            "status": tenancy.status,
            "bed_ids": tenancy.bed_ids,
            "bed_labels": bed_labels,
            "unit": unit_ctx,
            "virtual_account_number": tenancy.virtual_account_number,
            "virtual_ifsc": tenancy.virtual_ifsc,
            "virtual_vpa": tenancy.virtual_vpa,
            "bank_provider": tenancy.bank_provider,
            "virtual_account_name": f"KaramStay - {tenant.name}",
        }

    def checkout(
        self,
        tenancy_id: int,
        payload: TenancyCheckoutRequest,
        current_user: User,
    ) -> tuple[Tenancy, Decimal, Decimal, Decimal]:
        tenancy = self._get_tenancy_for_user(tenancy_id, current_user)
        if tenancy.status != "active":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tenancy is not active")

        unit = self.property_repository.get_unit(tenancy.unit_id)
        if unit is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unit not found")

        move_out_date = payload.move_out_date or utc_now().date()

        damage_deduction = Decimal("0.00")
        for charge in payload.damage_charges:
            item = self.db.get(InventoryItem, charge.inventory_item_id)
            if item is None or item.unit_id != unit.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Inventory item {charge.inventory_item_id} does not belong to this unit",
                )
            damage_deduction += charge.amount
            self.repository.add_ledger_entry(
                LedgerEntry(
                    tenancy_id=tenancy.id,
                    entry_type="damage_deduction",
                    direction="debit",
                    amount=charge.amount,
                    occurred_on=move_out_date,
                    description=charge.note or f"Damage deduction: {item.name}",
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                ),
            )

        # The security deposit itself is booked as a debit at check-in (money held, not owed),
        # so it's excluded here to isolate genuinely unpaid rent/other charges.
        total_debit, total_credit = self.repository.ledger_balance(tenancy.id, move_out_date)
        outstanding_dues = Decimal(str(total_debit)) - Decimal(str(total_credit)) - tenancy.security_deposit
        outstanding_dues = max(outstanding_dues, Decimal("0.00"))

        deposit_refund = tenancy.security_deposit - damage_deduction - outstanding_dues
        deposit_refund = max(deposit_refund, Decimal("0.00"))

        if deposit_refund > 0:
            self.repository.add_ledger_entry(
                LedgerEntry(
                    tenancy_id=tenancy.id,
                    entry_type="deposit_refund",
                    direction="credit",
                    amount=deposit_refund,
                    occurred_on=move_out_date,
                    description="Security deposit refund on checkout",
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                ),
            )

        tenancy.status = "checked_out"
        tenancy.move_out_date = move_out_date
        tenancy.end_date = move_out_date
        tenancy.updated_by_id = current_user.id

        if tenancy.bed_ids:
            for bed_id in tenancy.bed_ids:
                bed = self.property_repository.get_bed(bed_id)
                if bed is not None:
                    bed.status = "vacant"
                    bed.updated_by_id = current_user.id

        # A unit can host several concurrent bed-level tenancies, so it only goes back
        # to vacant once no other active tenancy (whole-unit or bed-level) remains on it.
        remaining = self.repository.list_active_tenancies_for_unit(unit.id, exclude_tenancy_id=tenancy.id)
        if not remaining:
            unit.status = "vacant"
            unit.updated_by_id = current_user.id

        self.audit.record(
            user_id=current_user.id,
            action="tenancy.checkout",
            entity_type="tenancy",
            entity_id=tenancy.id,
            metadata={
                "outstanding_dues": str(outstanding_dues),
                "damage_deduction": str(damage_deduction),
                "deposit_refund": str(deposit_refund),
            },
        )
        self.db.commit()
        self.db.refresh(tenancy)
        return tenancy, outstanding_dues, damage_deduction, deposit_refund

    def delete_tenant(self, tenant_id: int, current_user: User) -> None:
        tenant = self.repository.get_tenant(tenant_id)
        if tenant is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found")
        if current_user.role.name not in ("owner", "manager"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail="Only owner or manager can delete tenant"
            )

        active_tenancies = list(self.db.scalars(
            select(Tenancy).where(
                Tenancy.tenant_id == tenant_id,
                Tenancy.status == "active",
                Tenancy.deleted_at.is_(None),
            )
        ))
        for tenancy in active_tenancies:
            tenancy.status = "completed"
            tenancy.move_out_date = utc_now().date()
            tenancy.deleted_at = utc_now()
            tenancy.updated_by_id = current_user.id
            if tenancy.bed_ids:
                beds = list(self.db.scalars(
                    select(Bed).where(Bed.id.in_(tenancy.bed_ids), Bed.deleted_at.is_(None))
                ))
                for b in beds:
                    b.status = "vacant"
                    b.updated_by_id = current_user.id

        tenant.status = "inactive"
        tenant.deleted_at = utc_now()
        tenant.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="tenant.soft_delete",
            entity_type="tenant",
            entity_id=tenant.id,
            metadata={"reason": "Tenant moved out / deleted from app"},
        )
        self.db.commit()

    def update_tenancy_rent(self, tenancy_id: int, payload: TenancyRentUpdate, current_user: User) -> Tenancy:
        if current_user.role.name != "owner":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owner can modify agreed rent")

        tenancy = self.db.scalar(
            select(Tenancy).where(Tenancy.id == tenancy_id, Tenancy.deleted_at.is_(None))
        )
        if tenancy is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenancy not found")

        old_rent = str(tenancy.monthly_rent)
        tenancy.monthly_rent = payload.monthly_rent
        tenancy.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="tenancy.rent_update",
            entity_type="tenancy",
            entity_id=tenancy.id,
            metadata={"old_rent": old_rent, "new_rent": str(payload.monthly_rent)},
        )
        self.db.commit()
        self.db.refresh(tenancy)
        return tenancy
