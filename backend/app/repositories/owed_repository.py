from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import delete as sqlalchemy_delete, func, select, update
from sqlalchemy.orm import Session

from app.models.owed_item import OwedItem
from app.models.owed_item_event import OwedItemEvent
from app.models.owed_payment import OwedPayment, OwedPaymentAllocation
from app.schemas.owed_item import OwedItemCreate, OwedItemUpdate


class OwedRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def create(
        self,
        owed_data: OwedItemCreate,
        amount_remaining,
        user_id: str,
        *,
        commit: bool = True,
    ) -> OwedItem:
        owed_item = OwedItem(
            **owed_data.model_dump(),
            amount_remaining=amount_remaining,
            user_id=user_id,
        )
        self.db.add(owed_item)

        if commit:
            self.db.commit()
            self.db.refresh(owed_item)
        else:
            self.db.flush()

        return owed_item

    def list(
        self,
        user_id: str,
        status: str | None = None,
        person: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[OwedItem]:
        statement = (
            select(OwedItem)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.deleted_at.is_(None))
            .order_by(OwedItem.created_at.desc(), OwedItem.id.desc())
        )

        if status == "active":
            statement = statement.where(
                OwedItem.status.in_(["open", "partially_paid"])
            )
        elif status is not None:
            statement = statement.where(OwedItem.status == status)

        if person is not None:
            statement = statement.where(OwedItem.person == person)

        statement = statement.offset(offset).limit(limit)

        return list(self.db.scalars(statement).all())

    def get_by_id(
        self,
        owed_item_id: int,
        user_id: str,
    ) -> OwedItem | None:
        statement = (
            select(OwedItem)
            .where(OwedItem.id == owed_item_id)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.deleted_at.is_(None))
            .limit(1)
        )
        return self.db.scalar(statement)

    def get_linked_transaction_owed_total(
        self,
        linked_transaction_id: int,
        user_id: str,
        exclude_owed_item_id: int | None = None,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedItem.amount_total), 0))
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.linked_transaction_id == linked_transaction_id)
            .where(OwedItem.deleted_at.is_(None))
            .where(OwedItem.status != "cancelled")
        )

        if exclude_owed_item_id is not None:
            statement = statement.where(OwedItem.id != exclude_owed_item_id)

        return Decimal(str(self.db.scalar(statement) or 0))

    def update(
        self,
        owed_item: OwedItem,
        owed_data: OwedItemUpdate,
        amount_remaining,
        *,
        commit: bool = True,
    ) -> OwedItem:
        update_data = owed_data.model_dump(exclude_unset=True)

        for field, value in update_data.items():
            setattr(owed_item, field, value)

        owed_item.amount_remaining = amount_remaining
        self.db.add(owed_item)

        if commit:
            self.db.commit()
            self.db.refresh(owed_item)
        else:
            self.db.flush()

        return owed_item

    def soft_delete(
        self,
        owed_item: OwedItem,
        deleted_at: datetime,
    ) -> OwedItem:
        owed_item.deleted_at = deleted_at
        self.db.add(owed_item)
        self.db.flush()
        return owed_item

    def exists_by_dedupe_hash(
        self,
        dedupe_hash: str,
        user_id: str,
    ) -> bool:
        statement = (
            select(OwedItem.id)
            .where(OwedItem.dedupe_hash == dedupe_hash)
            .where(OwedItem.user_id == user_id)
        )
        return self.db.scalar(statement) is not None

    def bulk_insert(
        self,
        owed_items: list[OwedItem],
        user_id: str,
        commit: bool = True,
    ) -> list[OwedItem]:
        for owed_item in owed_items:
            owed_item.user_id = user_id

        self.db.add_all(owed_items)

        if commit:
            self.db.commit()

            for owed_item in owed_items:
                self.db.refresh(owed_item)
        else:
            self.db.flush()

        return owed_items


    def list_open_by_person(
        self,
        person: str,
        user_id: str,
    ) -> list[OwedItem]:
        statement = (
            select(OwedItem)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.person == person)
            .where(OwedItem.deleted_at.is_(None))
            .where(OwedItem.status.in_(["open", "partially_paid"]))
            .order_by(OwedItem.created_at.asc(), OwedItem.id.asc())
        )

        return list(self.db.scalars(statement).all())

    def list_person_name_variants(
        self,
        normalized_person: str,
        user_id: str,
    ) -> list[str]:
        """Return stored labels that only differ by case or surrounding space.

        A person is deliberately a label rather than a separate database entity.
        Keeping this lookup here lets the service consistently reuse an existing
        label instead of accidentally creating a second card for ``Mother`` vs
        `` mother ``.
        """
        normalized_value = normalized_person.casefold()
        item_statement = (
            select(OwedItem.person)
            .where(OwedItem.user_id == user_id)
            .where(func.lower(func.trim(OwedItem.person)) == normalized_value)
        )
        payment_statement = (
            select(OwedPayment.person)
            .where(OwedPayment.user_id == user_id)
            .where(func.lower(func.trim(OwedPayment.person)) == normalized_value)
        )

        names = set(self.db.scalars(item_statement).all())
        names.update(self.db.scalars(payment_statement).all())
        return sorted(names, key=lambda name: (name.casefold(), name))

    def normalize_person_name_variants(
        self,
        normalized_person: str,
        user_id: str,
    ) -> None:
        """Merge case/whitespace variants into one stored label for a payment."""
        normalized_value = normalized_person.casefold()
        item_condition = (
            (OwedItem.user_id == user_id)
            & (func.lower(func.trim(OwedItem.person)) == normalized_value)
        )
        payment_condition = (
            (OwedPayment.user_id == user_id)
            & (func.lower(func.trim(OwedPayment.person)) == normalized_value)
        )

        self.db.execute(
            update(OwedItem)
            .where(item_condition)
            .values(person=normalized_person)
        )
        self.db.execute(
            update(OwedPayment)
            .where(payment_condition)
            .values(person=normalized_person)
        )

    def create_event(
        self,
        event: OwedItemEvent,
    ) -> OwedItemEvent:
        self.db.add(event)
        self.db.flush()
        return event

    def list_events_for_item(
        self,
        owed_item_id: int,
        user_id: str,
    ) -> list[OwedItemEvent]:
        statement = (
            select(OwedItemEvent)
            .where(OwedItemEvent.user_id == user_id)
            .where(OwedItemEvent.owed_item_id == owed_item_id)
            .order_by(
                OwedItemEvent.effective_date.asc(),
                OwedItemEvent.id.asc(),
            )
        )
        return list(self.db.scalars(statement).all())

    def list_all_events_ascending(
        self,
        user_id: str,
    ) -> list[OwedItemEvent]:
        statement = (
            select(OwedItemEvent)
            .where(OwedItemEvent.user_id == user_id)
            .order_by(
                OwedItemEvent.effective_date.asc(),
                OwedItemEvent.id.asc(),
            )
        )
        return list(self.db.scalars(statement).all())

    def create_payment(
        self,
        payment: OwedPayment,
        user_id: str,
    ) -> OwedPayment:
        payment.user_id = user_id
        self.db.add(payment)
        self.db.flush()
        return payment

    def create_allocation(
        self,
        allocation: OwedPaymentAllocation,
        user_id: str,
    ) -> OwedPaymentAllocation:
        allocation.user_id = user_id
        self.db.add(allocation)
        self.db.flush()
        return allocation

    def list_payments(
        self,
        user_id: str,
        person: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[OwedPayment]:
        statement = (
            select(OwedPayment)
            .where(OwedPayment.user_id == user_id)
            .order_by(
                OwedPayment.payment_date.desc(),
                OwedPayment.id.desc(),
            )
        )

        if person is not None:
            statement = statement.where(OwedPayment.person == person)

        statement = statement.offset(offset).limit(limit)

        return list(self.db.scalars(statement).all())

    def get_payment_by_id(
        self,
        payment_id: int,
        user_id: str,
    ) -> OwedPayment | None:
        statement = (
            select(OwedPayment)
            .where(OwedPayment.id == payment_id)
            .where(OwedPayment.user_id == user_id)
            .limit(1)
        )
        return self.db.scalar(statement)

    def list_allocations_for_payment(
        self,
        payment_id: int,
        user_id: str,
    ) -> list[OwedPaymentAllocation]:
        statement = (
            select(OwedPaymentAllocation)
            .where(OwedPaymentAllocation.user_id == user_id)
            .where(OwedPaymentAllocation.owed_payment_id == payment_id)
            .order_by(OwedPaymentAllocation.id.asc())
        )

        return list(self.db.scalars(statement).all())

    def delete_allocation(self, allocation: OwedPaymentAllocation) -> None:
        self.db.delete(allocation)
        self.db.flush()

    def delete_payment(self, payment: OwedPayment) -> None:
        self.db.delete(payment)
        self.db.flush()

    def get_active_remaining_total(
        self,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedItem.amount_remaining), 0))
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.deleted_at.is_(None))
            .where(OwedItem.status.in_(["open", "partially_paid"]))
        )

        return Decimal(str(self.db.scalar(statement)))

    def rename_owed_items_person(
        self,
        from_person: str,
        to_person: str,
        user_id: str,
    ) -> int:
        statement = (
            update(OwedItem)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.person == from_person)
            .values(person=to_person)
        )
        result = self.db.execute(statement)
        return result.rowcount or 0

    def rename_payments_person(
        self,
        from_person: str,
        to_person: str,
        user_id: str,
    ) -> int:
        statement = (
            update(OwedPayment)
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.person == from_person)
            .values(person=to_person)
        )
        result = self.db.execute(statement)
        return result.rowcount or 0

    def get_allocated_total_for_payment(
        self,
        payment_id: int,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedPaymentAllocation.amount), 0))
            .where(OwedPaymentAllocation.user_id == user_id)
            .where(OwedPaymentAllocation.owed_payment_id == payment_id)
        )

        return Decimal(str(self.db.scalar(statement) or 0))

    def get_linked_transaction_payment_total(
        self,
        linked_transaction_id: int,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedPayment.amount), 0))
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.linked_transaction_id == linked_transaction_id)
        )

        return Decimal(str(self.db.scalar(statement) or 0))

    def list_allocation_relationships_for_owed_item_ids(
        self,
        owed_item_ids: list[int],
    ) -> list[
        tuple[OwedPaymentAllocation, OwedPayment | None]
    ]:
        if not owed_item_ids:
            return []

        statement = (
            select(OwedPaymentAllocation, OwedPayment)
            .outerjoin(
                OwedPayment,
                OwedPayment.id
                == OwedPaymentAllocation.owed_payment_id,
            )
            .where(
                OwedPaymentAllocation.owed_item_id.in_(
                    owed_item_ids
                )
            )
            .order_by(OwedPaymentAllocation.id.asc())
        )

        return list(self.db.execute(statement).all())

    def list_known_people(
        self,
        user_id: str,
    ) -> list[str]:
        owed_item_people = self.db.scalars(
            select(OwedItem.person)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.deleted_at.is_(None))
        ).all()
        payment_people = self.db.scalars(
            select(OwedPayment.person)
            .where(OwedPayment.user_id == user_id)
        ).all()

        return sorted(
            {
                person.strip()
                for person in [
                    *owed_item_people,
                    *payment_people,
                ]
                if person.strip()
            },
            key=str.casefold,
        )

    def get_allocated_total_for_owed_item(
        self,
        owed_item_id: int,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedPaymentAllocation.amount), 0))
            .where(OwedPaymentAllocation.user_id == user_id)
            .where(OwedPaymentAllocation.owed_item_id == owed_item_id)
        )

        return Decimal(str(self.db.scalar(statement) or 0))

    def save_owed_item(self, owed_item: OwedItem) -> OwedItem:
        self.db.add(owed_item)
        self.db.flush()
        return owed_item

    def commit(self) -> None:
        self.db.commit()

    def rollback(self) -> None:
        self.db.rollback()

    def refresh(self, item) -> None:
        self.db.refresh(item)

    def delete_by_import_batch(
        self,
        import_batch_id: int,
        user_id: str,
        commit: bool = True,
    ) -> int:
        statement = (
            sqlalchemy_delete(OwedItem)
            .where(OwedItem.import_batch_id == import_batch_id)
            .where(OwedItem.user_id == user_id)
        )
        result = self.db.execute(statement)
        if commit:
            self.db.commit()

        return result.rowcount or 0
