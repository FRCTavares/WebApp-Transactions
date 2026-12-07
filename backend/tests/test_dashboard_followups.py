from datetime import UTC, date, datetime
from decimal import Decimal

from app.auth.current_user import LOCAL_DEFAULT_USER_ID
from app.models.owed_item import OwedItem
from app.models.wealth_account import WealthAccount
from app.models.wealth_snapshot import WealthSnapshot
from app.repositories.transaction_repository import TransactionRepository
from app.schemas.transaction import TransactionCreate


def test_followups_match_monthly_review_and_sum_only_open_balances(client, db_session):
    repository = TransactionRepository(db_session)
    for day, direction, category, user_id in [
        (date(2026, 11, 1), "out", None, LOCAL_DEFAULT_USER_ID),
        (date(2026, 11, 30), "in", None, LOCAL_DEFAULT_USER_ID),
        (date(2026, 11, 30), "out", "Groceries", LOCAL_DEFAULT_USER_ID),
        (date(2026, 12, 1), "out", None, LOCAL_DEFAULT_USER_ID),
        (date(2026, 11, 1), "out", None, "other-user"),
    ]:
        repository.create(
            TransactionCreate(
                date=day, description="Test transaction", raw_description="Test transaction",
                amount=Decimal("10.00"), direction=direction, category=category, source="manual",
            ),
            user_id=user_id,
        )

    for person, amount, item_status, user_id in [
        ("Alex Morgan", "20.00", "open", LOCAL_DEFAULT_USER_ID),
        ("alex  morgan", "7.00", "partially_paid", LOCAL_DEFAULT_USER_ID),
        ("Jamie Costa", "15.00", "open", LOCAL_DEFAULT_USER_ID),
        ("Paid contact", "0.00", "paid", LOCAL_DEFAULT_USER_ID),
        ("Cancelled contact", "30.00", "cancelled", LOCAL_DEFAULT_USER_ID),
        ("Other user's contact", "80.00", "open", "other-user"),
        ("Deleted contact", "90.00", "open", LOCAL_DEFAULT_USER_ID),
    ]:
        db_session.add(OwedItem(
            user_id=user_id, person=person, reason="Test balance", status=item_status,
            amount_total=Decimal("100.00"), amount_paid=Decimal("100.00") - Decimal(amount),
            amount_remaining=Decimal(amount),
            deleted_at=datetime(2026, 11, 5, tzinfo=UTC) if person == "Deleted contact" else None,
        ))
    db_session.commit()

    response = client.get("/api/summary/followups", params={"year": 2026, "month": 11})
    assert response.status_code == 200
    totals = response.json()
    assert totals["uncategorised_in"] == totals["uncategorised_out"] == 1
    assert Decimal(totals["outstanding_amount"]) == Decimal("42.00")
    assert totals["outstanding_people"] == 2

    review = client.get("/api/transactions", params={
        "direction": "out", "uncategorised_only": True, "date_from": "2026-11-01", "date_to": "2026-11-30",
    })
    assert review.status_code == 200
    assert [row["date"] for row in review.json()] == ["2026-11-01"]

def test_followups_list_only_active_manual_accounts_without_a_snapshot_in_the_month(client, db_session):
    no_snapshot, older, updated, archived, derived, other_user = [
        WealthAccount(
            user_id=owner, name=name, account_type="savings_account",
            value_source=source, is_active=active,
        )
        for name, owner, source, active in [
            ("No snapshot", LOCAL_DEFAULT_USER_ID, "manual", True),
            ("Older snapshot", LOCAL_DEFAULT_USER_ID, "manual", True),
            ("Updated", LOCAL_DEFAULT_USER_ID, "manual", True),
            ("Archived", LOCAL_DEFAULT_USER_ID, "manual", False),
            ("Derived", LOCAL_DEFAULT_USER_ID, "investment", True),
            ("Another user's account", "other-user", "manual", True),
        ]
    ]
    db_session.add_all([no_snapshot, older, updated, archived, derived, other_user])
    db_session.flush()
    for account, day, owner in [
        (older, date(2026, 10, 31), LOCAL_DEFAULT_USER_ID),
        (older, date(2026, 12, 1), LOCAL_DEFAULT_USER_ID),
        (updated, date(2026, 11, 30), LOCAL_DEFAULT_USER_ID),
        (no_snapshot, date(2026, 11, 1), "other-user"),
    ]:
        db_session.add(WealthSnapshot(
            user_id=owner, account_id=account.id, snapshot_date=day,
            balance=Decimal("100"), balance_eur=Decimal("100"),
        ))
    db_session.commit()

    response = client.get("/api/summary/followups", params={"year": 2026, "month": 11})
    assert response.status_code == 200
    assert response.json()["balances_to_update"] == [
        {"account_id": no_snapshot.id, "name": no_snapshot.name},
        {"account_id": older.id, "name": older.name},
    ]
