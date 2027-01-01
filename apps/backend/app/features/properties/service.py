from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import AuditLogService
from app.core.property_payments import get_configured_upi_for_property
from app.core.security import utc_now
from app.features.auth.models import User
from app.features.properties.models import Bed, Property, Unit
from app.features.properties.repository import PropertyRepository
from app.features.properties.schemas import (
    BedAssign,
    BedVacate,
    PropertyCreate,
    PropertyUpdate,
    UnitCreate,
    UnitUpdate,
)


class PropertyService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.repository = PropertyRepository(db)
        self.audit = AuditLogService(db)

    def list_properties(self, current_user: User) -> list[Property]:
        props = self.repository.list_properties(current_user.id, current_user.role.name)
        for prop in props:
            explicit_upi = get_configured_upi_for_property(
                property_name=prop.name,
                property_id=prop.id,
                allow_default=False,
            )
            if explicit_upi and prop.payment_upi_id != explicit_upi:
                prop.payment_upi_id = explicit_upi
            elif not prop.payment_upi_id:
                prop.payment_upi_id = get_configured_upi_for_property()
        return props

    def create_property(self, payload: PropertyCreate, current_user: User) -> Property:
        # Authoritative in-code registry takes precedence for explicitly configured properties.
        # If not explicitly in the registry, respect payload.payment_upi_id, falling back to default.
        explicit_upi = get_configured_upi_for_property(
            property_name=payload.name,
            allow_default=False,
        )
        payment_upi_id = explicit_upi or payload.payment_upi_id or get_configured_upi_for_property()
        bank_account_key = payload.bank_account_key or "hdfc_1"
        property = Property(
            owner_id=current_user.id,
            name=payload.name,
            address=payload.address,
            property_type=payload.property_type,
            city=payload.city,
            state=payload.state,
            pincode=payload.pincode,
            payment_upi_id=payment_upi_id,
            bank_account_key=bank_account_key,
            bank_provider=bank_account_key,
            created_by_id=current_user.id,
            updated_by_id=current_user.id,
        )
        self.repository.add_property(property)
        try:
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Could not create property due to conflicting details.",
            ) from exc
        # Ensure ID-specific in-code mapping if registered by numeric ID
        id_configured = get_configured_upi_for_property(
            property_name=property.name,
            property_id=property.id,
            allow_default=False,
        )
        if id_configured and property.payment_upi_id != id_configured:
            property.payment_upi_id = id_configured
        self.audit.record(
            user_id=current_user.id,
            action="property.create",
            entity_type="property",
            entity_id=property.id,
        )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Could not create property due to conflicting details.",
            ) from exc
        self.db.refresh(property)
        return property

    def get_property_for_user(self, property_id: int, current_user: User) -> Property:
        property = self.repository.get_property(property_id)
        if property is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Property not found")
        if current_user.role.name == "manager" and not self.repository.manager_has_property(
            current_user.id,
            property_id,
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Property access denied")
        explicit_upi = get_configured_upi_for_property(
            property_name=property.name,
            property_id=property.id,
            allow_default=False,
        )
        if explicit_upi and property.payment_upi_id != explicit_upi:
            property.payment_upi_id = explicit_upi
        elif not property.payment_upi_id:
            property.payment_upi_id = get_configured_upi_for_property()
        return property

    def update_property(
        self,
        property_id: int,
        payload: PropertyUpdate,
        current_user: User,
    ) -> Property:
        property = self.get_property_for_user(property_id, current_user)
        update_data = payload.model_dump(exclude_unset=True)
        # Disallow in-app tampering of payment UPI ID — must be changed via in-code registry
        update_data.pop("payment_upi_id", None)
        for field, value in update_data.items():
            setattr(property, field, value)
        if "bank_account_key" in update_data:
            property.bank_provider = update_data["bank_account_key"]
        # Re-sync authoritative in-code UPI ID if explicitly configured; otherwise retain existing
        explicit_upi = get_configured_upi_for_property(
            property_name=property.name,
            property_id=property.id,
            allow_default=False,
        )
        if explicit_upi:
            property.payment_upi_id = explicit_upi
        elif not property.payment_upi_id:
            property.payment_upi_id = get_configured_upi_for_property()
        property.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="property.update",
            entity_type="property",
            entity_id=property.id,
            metadata=update_data,
        )
        self.db.commit()
        self.db.refresh(property)
        return property

    def delete_property(self, property_id: int, current_user: User) -> None:
        property = self.get_property_for_user(property_id, current_user)
        property.deleted_at = utc_now()
        property.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="property.delete",
            entity_type="property",
            entity_id=property.id,
        )
        self.db.commit()

    def list_units(self, property_id: int, current_user: User) -> list[Unit]:
        self.get_property_for_user(property_id, current_user)
        return self.repository.list_units(property_id)

    def create_unit(self, property_id: int, payload: UnitCreate, current_user: User) -> Unit:
        self.get_property_for_user(property_id, current_user)
        location_filters = [
            Unit.property_id == property_id,
            Unit.building.is_(None) if payload.building is None else Unit.building == payload.building,
            Unit.floor.is_(None) if payload.floor is None else Unit.floor == payload.floor,
            Unit.unit_no == payload.unit_no,
        ]
        existing_unit = self.db.scalar(select(Unit).where(*location_filters))
        if existing_unit is not None and existing_unit.deleted_at is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Unit '{payload.unit_no}' already exists in this property on this building/floor.",
            )

        bed_blocks = [
            (payload.master_bed_capacity, "MB", "MASTER_BED"),
            (payload.common_bed_capacity, "CB", "COMMON_BED"),
            (payload.hall_capacity,       "H",  "HALL"),
        ]
        desired_beds = [
            (f"Bed {code} {i}", room_type)
            for block_capacity, code, room_type in bed_blocks
            for i in range(1, block_capacity + 1)
        ]

        if existing_unit is not None:
            unit = existing_unit
            unit.deleted_at = None
            unit.unit_type = payload.unit_type
            unit.rent = payload.rent
            unit.deposit = payload.deposit
            unit.status = "vacant"
            unit.capacity = payload.capacity
            unit.notes = payload.notes
            unit.latitude = payload.latitude
            unit.longitude = payload.longitude
            unit.updated_by_id = current_user.id

            existing_beds = {
                b.bed_no: b
                for b in self.db.scalars(select(Bed).where(Bed.unit_id == unit.id)).all()
            }
            desired_names = {name for name, _ in desired_beds}
            for bed_no, room_type in desired_beds:
                if bed_no in existing_beds:
                    b = existing_beds[bed_no]
                    b.deleted_at = None
                    b.status = "vacant"
                    b.room_type = room_type
                    b.updated_by_id = current_user.id
                else:
                    self.db.add(
                        Bed(
                            unit_id=unit.id,
                            bed_no=bed_no,
                            status="vacant",
                            room_type=room_type,
                            created_by_id=current_user.id,
                            updated_by_id=current_user.id,
                        )
                    )
            for bed_no, old_bed in existing_beds.items():
                if bed_no not in desired_names and old_bed.deleted_at is None:
                    old_bed.deleted_at = utc_now()
                    old_bed.updated_by_id = current_user.id
        else:
            unit = Unit(
                property_id=property_id,
                building=payload.building,
                floor=payload.floor,
                unit_no=payload.unit_no,
                unit_type=payload.unit_type,
                rent=payload.rent,
                deposit=payload.deposit,
                capacity=payload.capacity,  # derived = MB + CB + H by schema validator
                notes=payload.notes,
                latitude=payload.latitude,
                longitude=payload.longitude,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
            self.repository.add_unit(unit)
            try:
                self.db.flush()  # unit.id is now available
            except IntegrityError as exc:
                self.db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A unit with this building, floor, and unit number already exists in this property.",
                ) from exc

            beds_to_add = [
                Bed(
                    unit_id=unit.id,
                    bed_no=bed_no,
                    status="vacant",
                    room_type=room_type,
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                )
                for bed_no, room_type in desired_beds
            ]
            self.db.add_all(beds_to_add)

        self.audit.record(
            user_id=current_user.id,
            action="unit.create",
            entity_type="unit",
            entity_id=unit.id,
        )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A unit with this building, floor, and unit number already exists in this property.",
            ) from exc
        return self.get_unit_for_user(unit.id, current_user)


    def get_unit_for_user(self, unit_id: int, current_user: User) -> Unit:
        unit = self.repository.get_unit(unit_id)
        if unit is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unit not found")
        self.get_property_for_user(unit.property_id, current_user)
        return unit

    def update_unit(self, unit_id: int, payload: UnitUpdate, current_user: User) -> Unit:
        unit = self.get_unit_for_user(unit_id, current_user)
        update_data = payload.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(unit, field, value)
        unit.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="unit.update",
            entity_type="unit",
            entity_id=unit.id,
            metadata=update_data,
        )
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A unit with this building, floor, and unit number already exists in this property.",
            ) from exc
        self.db.refresh(unit)
        return unit

    def delete_unit(self, unit_id: int, current_user: User) -> None:
        unit = self.get_unit_for_user(unit_id, current_user)
        unit.deleted_at = utc_now()
        unit.updated_by_id = current_user.id
        self.audit.record(
            user_id=current_user.id,
            action="unit.delete",
            entity_type="unit",
            entity_id=unit.id,
        )
        self.db.commit()

    def list_beds(self, unit_id: int, current_user: User) -> list[Bed]:
        self.get_unit_for_user(unit_id, current_user)
        return self.repository.list_beds(unit_id)

    def assign_beds(
        self,
        unit_id: int,
        payload: BedAssign,
        current_user: User,
    ) -> list[Bed]:
        """Atomically assign one or more beds to a tenant.

        Raises:
            HTTP 404 – any bed_id not found in this unit.
            HTTP 409 – any bed is already OCCUPIED (double-booking guard).
        Uses SELECT … WITH FOR UPDATE (row-level lock) to prevent race conditions
        when two concurrent requests try to book the same bed.
        """
        from sqlalchemy import select

        from app.features.properties.models import Bed  # avoid circular at module level

        self.get_unit_for_user(unit_id, current_user)

        beds: list[Bed] = []
        try:
            for bed_id in payload.bed_ids:
                # Row-level lock: blocks concurrent transactions from reading stale status
                stmt = (
                    select(Bed)
                    .where(Bed.id == bed_id, Bed.unit_id == unit_id, Bed.deleted_at.is_(None))
                    .with_for_update()
                )
                bed = self.db.scalar(stmt)
                if bed is None:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail=f"Bed {bed_id} not found in unit {unit_id}",
                    )
                if bed.status == "occupied":
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Bed {bed.bed_no} is already occupied — cannot double-book",
                    )
                bed.status = "occupied"
                bed.updated_by_id = current_user.id
                beds.append(bed)

            # Update parent unit status
            unit = self.repository.get_unit(unit_id)
            if unit:
                all_unit_beds = self.repository.list_beds(unit_id)
                occupied_count = sum(1 for b in all_unit_beds if b.status == "occupied")
                unit.status = "occupied" if occupied_count > 0 else "vacant"
                unit.updated_by_id = current_user.id

            # Synchronize active Tenancy for the tenant
            if payload.tenant_id:
                from app.features.tenants.models import Tenancy, Tenant

                tenant = self.db.scalar(
                    select(Tenant).where(Tenant.id == payload.tenant_id, Tenant.deleted_at.is_(None))
                )
                if tenant:
                    tenant.status = "active"
                    tenant.updated_by_id = current_user.id
                    active_tenancy = self.db.scalar(
                        select(Tenancy).where(
                            Tenancy.tenant_id == payload.tenant_id,
                            Tenancy.unit_id == unit_id,
                            Tenancy.status == "active",
                            Tenancy.deleted_at.is_(None),
                        )
                    )
                    if active_tenancy:
                        existing_bids = active_tenancy.bed_ids or []
                        active_tenancy.bed_ids = list(dict.fromkeys(existing_bids + payload.bed_ids))
                        active_tenancy.updated_by_id = current_user.id
                    else:
                        new_tenancy = Tenancy(
                            tenant_id=tenant.id,
                            unit_id=unit_id,
                            start_date=utc_now().date(),
                            monthly_rent=unit.rent if unit else 0,
                            security_deposit=unit.deposit if unit else 0,
                            billing_day=1,
                            status="active",
                            bed_ids=payload.bed_ids,
                            created_by_id=current_user.id,
                            updated_by_id=current_user.id,
                        )
                        self.db.add(new_tenancy)

            self.audit.record(
                user_id=current_user.id,
                action="beds.assign",
                entity_type="unit",
                entity_id=unit_id,
                metadata={"bed_ids": payload.bed_ids, "tenant_id": payload.tenant_id},
            )
            self.db.commit()
            for b in beds:
                self.db.refresh(b)
        except HTTPException:
            self.db.rollback()
            raise
        except Exception as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Bed assignment failed: {exc}",
            ) from exc
        return beds

    def vacate_beds(
        self,
        unit_id: int,
        payload: BedVacate,
        current_user: User,
    ) -> list[Bed]:
        """Atomically vacate (unassign) one or more beds.

        Resets each bed to VACANT. If all beds in the unit are now vacant,
        sets the parent unit status back to 'vacant'.
        """
        from sqlalchemy import select

        from app.features.properties.models import Bed

        self.get_unit_for_user(unit_id, current_user)

        beds: list[Bed] = []
        try:
            for bed_id in payload.bed_ids:
                stmt = (
                    select(Bed)
                    .where(Bed.id == bed_id, Bed.unit_id == unit_id, Bed.deleted_at.is_(None))
                    .with_for_update()
                )
                bed = self.db.scalar(stmt)
                if bed is None:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail=f"Bed {bed_id} not found in unit {unit_id}",
                    )
                bed.status = "vacant"
                bed.updated_by_id = current_user.id
                beds.append(bed)

            # Sync parent unit status
            unit = self.repository.get_unit(unit_id)
            if unit:
                all_unit_beds = self.repository.list_beds(unit_id)
                occupied_count = sum(1 for b in all_unit_beds if b.status == "occupied")
                unit.status = "occupied" if occupied_count > 0 else "vacant"
                unit.updated_by_id = current_user.id

            # Sync active tenancies by removing vacated bed IDs
            from app.features.tenants.models import Tenancy
            active_tenancies = list(self.db.scalars(
                select(Tenancy).where(
                    Tenancy.unit_id == unit_id,
                    Tenancy.status == "active",
                    Tenancy.deleted_at.is_(None),
                )
            ))
            vacated_set = set(payload.bed_ids)
            for t in active_tenancies:
                if t.bed_ids:
                    remaining = [bid for bid in t.bed_ids if bid not in vacated_set]
                    if len(remaining) != len(t.bed_ids):
                        t.bed_ids = remaining
                        t.updated_by_id = current_user.id
                        if not remaining:
                            t.status = "completed"
                            t.move_out_date = utc_now().date()

            self.audit.record(
                user_id=current_user.id,
                action="beds.vacate",
                entity_type="unit",
                entity_id=unit_id,
                metadata={"bed_ids": payload.bed_ids},
            )
            self.db.commit()
            for b in beds:
                self.db.refresh(b)
        except HTTPException:
            self.db.rollback()
            raise
        except Exception as exc:
            self.db.rollback()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Bed vacate failed: {exc}",
            ) from exc
        return beds
