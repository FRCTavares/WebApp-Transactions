from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import delete as sqlalchemy_delete, extract, func, or_, select
from sqlalchemy.orm import Session

from app.models.investment_event import InvestmentEvent
from app.models.owed_item import OwedItem
from app.models.owed_payment import OwedPayment, OwedPaymentAllocation
from app.models.transaction import Transaction
from app.schemas.transaction import TransactionCreate, TransactionUpdate


def uncategorised_condition():
    return or_(Transaction.category.is_(None), func.trim(Transaction.category) == "")


class TransactionRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def create(
        self,
        transaction_data: TransactionCreate,
        *,
        user_id: str,
        commit: bool = True,
    ) -> Transaction:
        transaction = Transaction(
            user_id=user_id,
            **transaction_data.model_dump(),
        )
        self.db.add(transaction)

        if commit:
            self.db.commit()
            self.db.refresh(transaction)
        else:
            self.db.flush()

        return transaction

    def list(
        self,
        direction: str | None = None,
        category: str | None = None,
        source: str | None = None,
        cashflow_type: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        search: str | None = None,
        limit: int = 100,
        offset: int = 0,
        uncategorised_only: bool = False,
        *,
        user_id: str,
        import_batch_id: int | None = None,
    ) -> list[Transaction]:
        statement = (
            select(Transaction)
            .where(Transaction.user_id == user_id)
            .order_by(Transaction.date.desc(), Transaction.id.desc())
        )

        if import_batch_id is not None:
            statement = statement.where(Transaction.import_batch_id == import_batch_id)

        if direction is not None:
            statement = statement.where(Transaction.direction == direction)

        if uncategorised_only:
            statement = statement.where(uncategorised_condition())
        elif category is not None:
            statement = statement.where(Transaction.category == category)

        if source is not None:
            statement = statement.where(Transaction.source == source)

        if cashflow_type is not None:
            statement = statement.where(Transaction.cashflow_type == cashflow_type)

        if date_from is not None:
            statement = statement.where(Transaction.date >= date_from)

        if date_to is not None:
            statement = statement.where(Transaction.date <= date_to)

        if search is not None:
            search_pattern = f"%{search.strip()}%"
            statement = statement.where(
                or_(
                    Transaction.description.ilike(search_pattern),
                    Transaction.raw_description.ilike(search_pattern),
                )
            )

        statement = statement.offset(offset).limit(limit)

        return list(self.db.scalars(statement).all())

    def list_by_import_batch(
        self,
        import_batch_id: int,
        limit: int = 100,
        offset: int = 0,
        *,
        user_id: str,
    ) -> list[Transaction]:
        statement = (
            select(Transaction)
            .where(Transaction.user_id == user_id)
            .where(Transaction.import_batch_id == import_batch_id)
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .offset(offset)
            .limit(limit)
        )

        return list(self.db.scalars(statement).all())

    def list_uncategorised(
        self,
        limit: int = 1000,
        *,
        user_id: str,
    ) -> list[Transaction]:
        statement = (
            select(Transaction)
            .where(Transaction.user_id == user_id)
            .where(Transaction.category.is_(None))
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .limit(limit)
        )

        return list(self.db.scalars(statement).all())

    def list_for_description_rule_application(
        self,
        limit: int = 1000,
        *,
        user_id: str,
    ) -> list[Transaction]:
        statement = (
            select(Transaction)
            .where(Transaction.user_id == user_id)
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .limit(limit)
        )

        return list(self.db.scalars(statement).all())

    def get_by_id(
        self,
        transaction_id: int,
        *,
        user_id: str,
    ) -> Transaction | None:
        statement = (
            select(Transaction)
            .where(Transaction.id == transaction_id)
            .where(Transaction.user_id == user_id)
        )
        return self.db.scalar(statement)

    def list_all_owed_items_for_transaction(
        self,
        transaction_id: int,
    ) -> list[OwedItem]:
        statement = (
            select(OwedItem)
            .where(OwedItem.linked_transaction_id == transaction_id)
            .order_by(OwedItem.id.asc())
        )
        return list(self.db.scalars(statement).all())

    def list_all_owed_payments_for_transaction(
        self,
        transaction_id: int,
    ) -> list[OwedPayment]:
        statement = (
            select(OwedPayment)
            .where(OwedPayment.linked_transaction_id == transaction_id)
            .order_by(OwedPayment.id.asc())
        )
        return list(self.db.scalars(statement).all())

    def list_owed_items_by_transaction_ids(
        self,
        transaction_ids: list[int],
        *,
        user_id: str,
    ) -> dict[int, list[OwedItem]]:
        if not transaction_ids:
            return {}

        statement = (
            select(OwedItem)
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.linked_transaction_id.in_(transaction_ids))
        )

        owed_items = list(self.db.scalars(statement).all())
        owed_items_by_transaction_id: dict[int, list[OwedItem]] = {}

        for owed_item in owed_items:
            if owed_item.linked_transaction_id is None:
                continue

            owed_items_by_transaction_id.setdefault(
                owed_item.linked_transaction_id,
                [],
            ).append(owed_item)

        return owed_items_by_transaction_id

    def list_owed_payments_by_transaction_ids(
        self,
        transaction_ids: list[int],
        *,
        user_id: str,
    ) -> dict[int, list[tuple[OwedPayment, Decimal]]]:
        if not transaction_ids:
            return {}

        allocated_by_payment = (
            select(
                OwedPaymentAllocation.owed_payment_id.label("owed_payment_id"),
                func.coalesce(func.sum(OwedPaymentAllocation.amount), 0).label("allocated_amount"),
            )
            .where(OwedPaymentAllocation.user_id == user_id)
            .group_by(OwedPaymentAllocation.owed_payment_id)
            .subquery()
        )

        statement = (
            select(
                OwedPayment,
                func.coalesce(allocated_by_payment.c.allocated_amount, 0),
            )
            .outerjoin(
                allocated_by_payment,
                allocated_by_payment.c.owed_payment_id == OwedPayment.id,
            )
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.linked_transaction_id.in_(transaction_ids))
        )

        payments_by_transaction_id: dict[int, list[tuple[OwedPayment, Decimal]]] = {}

        for payment, allocated_amount in self.db.execute(statement).all():
            if payment.linked_transaction_id is None:
                continue

            payments_by_transaction_id.setdefault(
                payment.linked_transaction_id,
                [],
            ).append((payment, Decimal(str(allocated_amount))))

        return payments_by_transaction_id

    def update(
        self,
        transaction: Transaction,
        transaction_data: TransactionUpdate,
    ) -> Transaction:
        update_data = transaction_data.model_dump(exclude_unset=True)

        for field, value in update_data.items():
            setattr(transaction, field, value)

        self.db.add(transaction)
        self.db.commit()
        self.db.refresh(transaction)
        return transaction

    def update_category(
        self,
        transaction: Transaction,
        category: str,
    ) -> Transaction:
        transaction.category = category

        self.db.add(transaction)
        self.db.commit()
        self.db.refresh(transaction)
        return transaction

    def update_description(
        self,
        transaction: Transaction,
        description: str,
    ) -> Transaction:
        transaction.description = description
        self.db.add(transaction)
        return transaction

    def update_cashflow_type(
        self,
        transaction: Transaction,
        cashflow_type: str,
    ) -> Transaction:
        transaction.cashflow_type = cashflow_type
        self.db.add(transaction)
        return transaction

    def delete(
        self,
        transaction: Transaction,
        *,
        commit: bool = True,
    ) -> None:
        self.db.delete(transaction)

        if commit:
            self.db.commit()
        else:
            self.db.flush()

    def delete_by_import_batch(
        self,
        import_batch_id: int,
        *,
        user_id: str,
        commit: bool = True,
    ) -> int:
        statement = (
            sqlalchemy_delete(Transaction)
            .where(Transaction.user_id == user_id)
            .where(Transaction.import_batch_id == import_batch_id)
        )
        result = self.db.execute(statement)
        if commit:
            self.db.commit()

        return result.rowcount or 0

    def exists_by_dedupe_hash(
        self,
        dedupe_hash: str,
        *,
        user_id: str,
    ) -> bool:
        statement = (
            select(Transaction.id)
            .where(Transaction.user_id == user_id)
            .where(Transaction.dedupe_hash == dedupe_hash)
        )
        return self.db.scalar(statement) is not None

    def bulk_insert(
        self,
        transactions: list[Transaction],
        *,
        user_id: str,
        commit: bool = True,
    ) -> list[Transaction]:
        for transaction in transactions:
            transaction.user_id = user_id

        self.db.add_all(transactions)

        if commit:
            self.db.commit()

            for transaction in transactions:
                self.db.refresh(transaction)
        else:
            self.db.flush()

        return transactions

    def list_fx_match_candidates(
        self,
        target_date: date,
        source: str = "activobank",
        days_window: int = 3,
        limit: int = 20,
        *,
        user_id: str,
    ) -> list[Transaction]:
        date_from = target_date - timedelta(days=days_window)
        date_to = target_date + timedelta(days=days_window)

        statement = (
            select(Transaction)
            .where(Transaction.user_id == user_id)
            .where(Transaction.source == source)
            .where(Transaction.direction == "out")
            .where(Transaction.currency == "EUR")
            .where(Transaction.date >= date_from)
            .where(Transaction.date <= date_to)
            .order_by(Transaction.date.desc(), Transaction.id.desc())
            .limit(limit)
        )

        return list(self.db.scalars(statement).all())

    def get_category_summary(
        self,
        year: int | None = None,
        month: int | None = None,
        direction: str | None = None,
        cashflow_type: str | None = None,
        *,
        user_id: str,
    ) -> list[tuple[str, str | None, Decimal, Decimal, Decimal, int]]:
        category_label = func.coalesce(Transaction.category, "Uncategorised")
        owed_by_transaction = (
            select(
                OwedItem.linked_transaction_id.label("transaction_id"),
                func.coalesce(func.sum(OwedItem.amount_total), 0).label("owed_total"),
            )
            .where(OwedItem.user_id == user_id)
            .where(OwedItem.status != "cancelled")
            .where(OwedItem.linked_transaction_id.is_not(None))
            .group_by(OwedItem.linked_transaction_id)
            .subquery()
        )
        gross_total = func.coalesce(func.sum(Transaction.amount), 0)
        owed_total = func.coalesce(func.sum(func.coalesce(owed_by_transaction.c.owed_total, 0)), 0)
        personal_total = func.coalesce(
            func.sum(Transaction.amount - func.coalesce(owed_by_transaction.c.owed_total, 0)),
            0,
        )

        statement = (
            select(
                category_label.label("category"),
                gross_total.label("gross_total"),
                owed_total.label("owed_total"),
                personal_total.label("personal_total"),
                func.count(Transaction.id).label("count"),
            )
            .outerjoin(
                owed_by_transaction,
                owed_by_transaction.c.transaction_id == Transaction.id,
            )
            .where(Transaction.user_id == user_id)
            .group_by(category_label)
            .order_by(personal_total.desc(), gross_total.desc())
        )

        if year is not None:
            statement = statement.where(extract("year", Transaction.date) == year)

        if month is not None:
            statement = statement.where(extract("month", Transaction.date) == month)

        if direction is not None:
            statement = statement.where(Transaction.direction == direction)

        if cashflow_type is not None:
            statement = statement.where(
                Transaction.cashflow_type == cashflow_type
            )

        if cashflow_type in {"income", "expense"}:
            statement = statement.where(
                ~self._linked_investment_cashflow_exists(
                    user_id=user_id,
                )
            )

        return [
            (
                str(category),
                None,
                Decimal(str(gross)),
                Decimal(str(owed)),
                Decimal(str(personal)),
                count,
            )
            for category, gross, owed, personal, count in self.db.execute(statement).all()
        ]

    def get_uncategorised_suggestions(
        self,
        direction: str | None = None,
        limit: int = 20,
        *,
        user_id: str,
    ) -> list[tuple[str, str, str, int, Decimal]]:
        total_amount = func.sum(Transaction.amount)
        transaction_count = func.count(Transaction.id)

        statement = (
            select(
                Transaction.description,
                Transaction.source,
                Transaction.direction,
                transaction_count.label("count"),
                total_amount.label("total"),
            )
            .where(Transaction.user_id == user_id)
            .where(Transaction.category.is_(None))
            .group_by(
                Transaction.description,
                Transaction.source,
                Transaction.direction,
            )
            .order_by(total_amount.desc())
            .limit(limit)
        )

        if direction is not None:
            statement = statement.where(Transaction.direction == direction)

        return list(self.db.execute(statement).all())

    def get_description_rule_suggestions(
        self,
        direction: str | None = None,
        limit: int = 50,
        *,
        user_id: str,
    ) -> list[tuple[str, str, str, str, int, Decimal]]:
        total_amount = func.sum(Transaction.amount)
        transaction_count = func.count(Transaction.id)

        statement = (
            select(
                Transaction.raw_description,
                Transaction.description,
                Transaction.source,
                Transaction.direction,
                transaction_count.label("count"),
                total_amount.label("total"),
            )
            .where(Transaction.user_id == user_id)
            .group_by(
                Transaction.raw_description,
                Transaction.description,
                Transaction.source,
                Transaction.direction,
            )
            .order_by(transaction_count.desc(), total_amount.desc())
            .limit(limit)
        )

        if direction is not None:
            statement = statement.where(Transaction.direction == direction)

        return list(self.db.execute(statement).all())

    def _linked_investment_cashflow_exists(
        self,
        *,
        user_id: str,
    ):
        return (
            select(InvestmentEvent.id)
            .where(InvestmentEvent.user_id == user_id)
            .where(
                InvestmentEvent.event_type.in_(
                    ("deposit", "withdrawal")
                )
            )
            .where(
                or_(
                    InvestmentEvent.transaction_id == Transaction.id,
                    InvestmentEvent.matched_transaction_id
                    == Transaction.id,
                )
            )
        ).exists()
