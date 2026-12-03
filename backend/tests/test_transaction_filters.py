from datetime import date
from decimal import Decimal

from app.auth.current_user import LOCAL_DEFAULT_USER_ID
from app.models.import_batch import ImportBatch
from app.models.transaction import Transaction


def create_transaction(
    db_session,
    *,
    transaction_date,
    description,
    raw_description,
    amount,
    direction="out",
    source="manual",
    category=None,
):
    transaction = Transaction(
        user_id=LOCAL_DEFAULT_USER_ID,
        date=transaction_date,
        description=description,
        raw_description=raw_description,
        amount=Decimal(amount),
        direction=direction,
        source=source,
        account="Test account",
        category=category,
        currency="EUR",
    )

    db_session.add(transaction)
    db_session.commit()
    db_session.refresh(transaction)

    return transaction


def test_list_transactions_filters_by_date_range(client, db_session):
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 1),
        description="Inside start",
        raw_description="Inside start",
        amount="10.00",
    )
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 15),
        description="Inside middle",
        raw_description="Inside middle",
        amount="20.00",
    )
    create_transaction(
        db_session,
        transaction_date=date(2026, 6, 1),
        description="Outside",
        raw_description="Outside",
        amount="30.00",
    )

    response = client.get(
        "/api/transactions?date_from=2026-05-01&date_to=2026-05-31"
    )

    assert response.status_code == 200

    data = response.json()

    assert len(data) == 2
    assert {transaction["description"] for transaction in data} == {
        "Inside start",
        "Inside middle",
    }


def test_list_transactions_filters_by_search_text(client, db_session):
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 1),
        description="Coffee shop",
        raw_description="CARD PAYMENT COFFEE SHOP",
        amount="3.50",
    )
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 2),
        description="Groceries",
        raw_description="SUPERMARKET PAYMENT",
        amount="25.00",
    )

    response = client.get("/api/transactions?search=coffee")

    assert response.status_code == 200

    data = response.json()

    assert len(data) == 1
    assert data[0]["description"] == "Coffee shop"


def test_list_transactions_combines_filters(client, db_session):
    matching_transaction = create_transaction(
        db_session,
        transaction_date=date(2026, 5, 10),
        description="Matched transaction",
        raw_description="SPECIAL MATCH",
        amount="12.00",
        direction="out",
        source="revolut",
        category="Food",
    )
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 10),
        description="Wrong source",
        raw_description="SPECIAL MATCH",
        amount="12.00",
        direction="out",
        source="manual",
        category="Food",
    )
    create_transaction(
        db_session,
        transaction_date=date(2026, 5, 10),
        description="Wrong direction",
        raw_description="SPECIAL MATCH",
        amount="12.00",
        direction="in",
        source="revolut",
        category="Food",
    )

    response = client.get(
        "/api/transactions?"
        "direction=out&"
        "source=revolut&"
        "category=Food&"
        "date_from=2026-05-01&"
        "date_to=2026-05-31&"
        "search=special"
    )

    assert response.status_code == 200

    data = response.json()

    assert len(data) == 1
    assert data[0]["id"] == matching_transaction.id


def test_import_batch_scope_spans_months_and_applies_to_exports(client, db_session):
    batch = ImportBatch(
        user_id=LOCAL_DEFAULT_USER_ID, source="revolut", filename="statement.csv",
        rows_total=3, rows_inserted=3, rows_skipped=0, status="success",
    )
    db_session.add(batch)
    db_session.commit()

    for day, description, direction in (
        (date(2026, 5, 28), "Batch coffee", "out"),
        (date(2026, 6, 2), "Batch groceries", "out"),
        (date(2026, 6, 2), "Batch salary", "in"),
        (date(2026, 6, 2), "Unrelated transaction", "out"),
    ):
        row = create_transaction(
            db_session, transaction_date=day, description=description,
            raw_description=description, amount="10.00", direction=direction,
        )
        if description.startswith("Batch"):
            row.import_batch_id = batch.id
            db_session.commit()

    params = {"import_batch_id": batch.id, "direction": "out"}
    response = client.get("/api/transactions", params=params)
    assert response.status_code == 200
    assert [row["description"] for row in response.json()] == [
        "Batch groceries", "Batch coffee",
    ]
    export = client.get("/api/transactions/export", params=params)
    assert export.status_code == 200
    assert "Batch coffee" in export.text
    assert "Unrelated transaction" not in export.text
    assert "Batch salary" not in export.text

    missing_id = batch.id + 1
    assert client.get("/api/transactions", params={"import_batch_id": missing_id}).status_code == 404
    assert client.get("/api/transactions/export", params={"import_batch_id": missing_id}).status_code == 404

    private_batch = ImportBatch(
        user_id="another-user", source="revolut", filename="private.csv",
        rows_total=0, rows_inserted=0, rows_skipped=0, status="success",
    )
    db_session.add(private_batch)
    db_session.commit()
    assert client.get(
        "/api/transactions", params={"import_batch_id": private_batch.id},
    ).status_code == 404
    assert client.get(
        "/api/transactions/export", params={"import_batch_id": private_batch.id},
    ).status_code == 404
