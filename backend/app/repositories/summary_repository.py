from datetime import date
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.investment_event import InvestmentEvent
from app.models.owed_item import OwedItem
from app.models.owed_payment import OwedPayment, OwedPaymentAllocation
from app.models.transaction import Transaction
from app.models.user_preferences import UserPreferences
from app.models.wealth_account import WealthAccount
from app.models.wealth_snapshot import WealthSnapshot
from app.repositories.transaction_repository import uncategorised_condition


class SummaryRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_manual_accounts_without_snapshot(
        self, start_date: date, end_date: date, *, user_id: str,
    ) -> list[WealthAccount]:
        has_snapshot = (
            select(WealthSnapshot.id)
            .where(
                WealthSnapshot.account_id == WealthAccount.id,
                WealthSnapshot.user_id == user_id,
                WealthSnapshot.snapshot_date >= start_date,
                WealthSnapshot.snapshot_date < end_date,
            )
            .exists()
        )
        statement = (
            select(WealthAccount)
            .where(
                WealthAccount.user_id == user_id,
                WealthAccount.is_active.is_(True),
                WealthAccount.value_source == "manual",
                ~has_snapshot,
            )
            .order_by(WealthAccount.name, WealthAccount.id)
        )
        return list(self.db.scalars(statement))

    def get_total_by_cashflow_type(
        self,
        cashflow_type: str,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(Transaction.amount), 0))
            .where(Transaction.user_id == user_id)
            .where(Transaction.cashflow_type == cashflow_type)
            .where(Transaction.date >= start_date)
            .where(Transaction.date < end_date)
        )

        if cashflow_type in {"income", "expense"}:
            statement = statement.where(
                ~self._linked_investment_cashflow_exists(
                    user_id=user_id,
                )
            )

        return Decimal(str(self.db.scalar(statement)))

    def get_transaction_income_excluding_linked_owed_payments(
        self,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        linked_owed_payment_transaction_ids = (
            select(OwedPayment.linked_transaction_id)
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.linked_transaction_id.is_not(None))
        )

        statement = (
            select(func.coalesce(func.sum(Transaction.amount), 0))
            .where(Transaction.user_id == user_id)
            .where(Transaction.cashflow_type == "income")
            .where(Transaction.date >= start_date)
            .where(Transaction.date < end_date)
            .where(
                ~self._linked_investment_cashflow_exists(
                    user_id=user_id,
                )
            )
            .where(Transaction.id.not_in(linked_owed_payment_transaction_ids))
        )

        return Decimal(str(self.db.scalar(statement)))

    def get_gross_money_in(
        self,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(Transaction.amount), 0))
            .where(Transaction.user_id == user_id)
            .where(Transaction.direction == "in")
            .where(Transaction.date >= start_date)
            .where(Transaction.date < end_date)
        )

        return Decimal(str(self.db.scalar(statement)))

    def get_reimbursement_received_amount(
        self,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedPaymentAllocation.amount), 0))
            .join(OwedPayment, OwedPayment.id == OwedPaymentAllocation.owed_payment_id)
            .where(OwedPaymentAllocation.user_id == user_id)
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.payment_date >= start_date)
            .where(OwedPayment.payment_date < end_date)
        )

        return Decimal(str(self.db.scalar(statement)))

    def get_owed_payment_extra_income(
        self,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        income_like_categories = ("gift", "allowance", "income")
        allocated_by_payment = (
            select(
                OwedPaymentAllocation.owed_payment_id.label("owed_payment_id"),
                func.coalesce(func.sum(OwedPaymentAllocation.amount), 0).label("allocated_amount"),
            )
            .where(OwedPaymentAllocation.user_id == user_id)
            .group_by(OwedPaymentAllocation.owed_payment_id)
            .subquery()
        )

        unallocated_amount = OwedPayment.amount - func.coalesce(
            allocated_by_payment.c.allocated_amount,
            0,
        )

        statement = (
            select(func.coalesce(func.sum(unallocated_amount), 0))
            .outerjoin(
                allocated_by_payment,
                allocated_by_payment.c.owed_payment_id == OwedPayment.id,
            )
            .where(OwedPayment.user_id == user_id)
            .where(OwedPayment.payment_date >= start_date)
            .where(OwedPayment.payment_date < end_date)
            .where(func.lower(func.coalesce(OwedPayment.unallocated_category, "")).in_(income_like_categories))
        )

        return Decimal(str(self.db.scalar(statement)))

    def get_top_expense_categories(
        self,
        start_date: date,
        end_date: date,
        limit: int = 5,
        *,
        user_id: str,
    ) -> list[tuple[str, Decimal]]:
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
        personal_total = func.coalesce(
            func.sum(Transaction.amount - func.coalesce(owed_by_transaction.c.owed_total, 0)),
            0,
        )

        statement = (
            select(
                category_label,
                personal_total,
            )
            .outerjoin(
                owed_by_transaction,
                owed_by_transaction.c.transaction_id == Transaction.id,
            )
            .where(Transaction.user_id == user_id)
            .where(Transaction.cashflow_type == "expense")
            .where(Transaction.date >= start_date)
            .where(Transaction.date < end_date)
            .where(
                ~self._linked_investment_cashflow_exists(
                    user_id=user_id,
                )
            )
            .group_by(category_label)
            .having(personal_total > 0)
            .order_by(personal_total.desc())
            .limit(limit)
        )

        rows = self.db.execute(statement).all()

        return [(str(category), Decimal(str(total))) for category, total in rows]

    def get_owed_expense_amount(
        self,
        start_date: date,
        end_date: date,
        *,
        user_id: str,
    ) -> Decimal:
        statement = (
            select(func.coalesce(func.sum(OwedItem.amount_total), 0))
            .join(Transaction, Transaction.id == OwedItem.linked_transaction_id)
            .where(OwedItem.user_id == user_id)
            .where(Transaction.user_id == user_id)
            .where(Transaction.cashflow_type == "expense")
            .where(Transaction.date >= start_date)
            .where(Transaction.date < end_date)
            .where(
                ~self._linked_investment_cashflow_exists(
                    user_id=user_id,
                )
            )
            .where(OwedItem.status != "cancelled")
        )

        return Decimal(str(self.db.scalar(statement)))

    def get_monthly_investment_goal_eur(
        self,
        *,
        user_id: str,
    ) -> Decimal:
        preferences = self.db.get(UserPreferences, user_id)

        if preferences is None:
            return Decimal("100.00")

        return Decimal(
            str(preferences.monthly_investment_goal_eur)
        )

    def count_uncategorised_by_direction(
        self, start_date: date, end_date: date, *, user_id: str,
    ) -> dict[str, int]:
        statement = (
            select(Transaction.direction, func.count(Transaction.id))
            .where(
                Transaction.user_id == user_id,
                Transaction.date >= start_date,
                Transaction.date < end_date,
                uncategorised_condition(),
            )
            .group_by(Transaction.direction)
        )
        return {direction: count for direction, count in self.db.execute(statement)}

    def _open_owed_items(self, statement, *, user_id: str):
        return statement.where(
            OwedItem.user_id == user_id,
            OwedItem.status.in_(("open", "partially_paid")),
            OwedItem.deleted_at.is_(None),
        )

    def get_open_owed_amount(self, *, user_id: str) -> Decimal:
        statement = self._open_owed_items(
            select(func.coalesce(func.sum(OwedItem.amount_remaining), 0)),
            user_id=user_id,
        )
        return Decimal(str(self.db.scalar(statement)))

    def get_open_owed_balances(self, *, user_id: str) -> list[tuple[str, Decimal]]:
        statement = self._open_owed_items(
            select(OwedItem.person, func.sum(OwedItem.amount_remaining)),
            user_id=user_id,
        ).group_by(OwedItem.person)
        return [(person, amount) for person, amount in self.db.execute(statement)]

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
