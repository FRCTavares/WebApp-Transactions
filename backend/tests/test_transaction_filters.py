from datetime import date
from decimal import Decimal

from app.auth.current_user import LOCAL_DEFAULT_USER_ID
from app.models.import_batch import ImportBatch
from app.models.owed_item import OwedItem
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


def test_bulk_category_updates_only_compatible_rows_in_the_batch(client, db_session):
    batch = ImportBatch(
        user_id=LOCAL_DEFAULT_USER_ID, source="revolut", filename="bulk.csv",
        rows_total=2, rows_inserted=2, rows_skipped=0, status="success",
    )
    db_session.add(batch)
    db_session.commit()
    outgoing, incoming, unrelated = [
        create_transaction(
            db_session, transaction_date=date(2026, 6, 5), description=name,
            raw_description=name, amount="10.00", direction=direction,
        )
        for name, direction in [("Coffee", "out"), ("Refund", "in"), ("Unrelated", "out")]
    ]
    outgoing.import_batch_id = incoming.import_batch_id = batch.id
    private_batch = ImportBatch(
        user_id="another-user", source="revolut", filename="private-bulk.csv",
        rows_total=1, rows_inserted=1, rows_skipped=0, status="success",
    )
    db_session.add(private_batch)
    db_session.flush()
    unrelated.import_batch_id = private_batch.id
    db_session.commit()
    category = client.post("/api/transaction-categories", json={
        "name": "Dining", "direction": "out", "cashflow_type": "expense",
    })
    assert category.status_code == 201
    url = "/api/transactions/commands/bulk-category"
    base = {"import_batch_id": batch.id, "category": "Dining"}
    assert client.post(url, json={**base, "transaction_ids": [outgoing.id, unrelated.id]}).status_code == 404
    assert client.post(url, json={**base, "transaction_ids": [outgoing.id, incoming.id]}).status_code == 400
    assert client.post(url, json={
        **base, "import_batch_id": private_batch.id, "transaction_ids": [unrelated.id],
    }).status_code == 404
    assert client.get(f"/api/transactions/{outgoing.id}").json()["category"] is None
    assert client.get(f"/api/transactions/{unrelated.id}").json()["category"] is None
    response = client.post(url, json={**base, "transaction_ids": [outgoing.id]})
    assert response.status_code == 200 and response.json() == {"updated": 1}
    item = client.get(f"/api/transactions/{outgoing.id}").json()
    assert item["category"] == "Dining"
    assert Decimal(item["amount"]) == Decimal("10")
    assert item["date"] == "2026-06-05"
    assert item["import_batch_id"] == batch.id
    summary = client.get("/api/summary/categories?year=2026&month=6&direction=out")
    assert summary.status_code == 200
    dining = next(row for row in summary.json()["items"] if row["category"] == "Dining")
    assert dining["count"] == 1
    assert Decimal(dining["total"]) == Decimal("10")
    remaining = client.get("/api/transactions", params={
        "import_batch_id": batch.id, "uncategorised_only": True,
    })
    assert [row["id"] for row in remaining.json()] == [incoming.id]


def test_import_rollback_previews_counts_and_rejects_stale_confirmation(client, db_session):
    batch = ImportBatch(
        user_id=LOCAL_DEFAULT_USER_ID, source="revolut", filename="rollback.csv",
        rows_total=2, rows_inserted=2, rows_skipped=0, status="success",
    )
    db_session.add(batch)
    db_session.commit()
    row = create_transaction(
        db_session, transaction_date=date(2026, 6, 5), description="Coffee",
        raw_description="Coffee", amount="10.00",
    )
    row.import_batch_id = batch.id
    db_session.commit()
    url = f"/api/import/batches/{batch.id}"
    assert client.get(f"{url}/rollback-preview").json() == {
        "transactions": 1, "investment_events": 0, "owed_items": 0,
        "wealth_snapshots": 0, "blockers": [],
    }
    linked_item = OwedItem(
        user_id=LOCAL_DEFAULT_USER_ID, person="Sam", reason="Shared coffee",
        amount_total=Decimal("3"), amount_remaining=Decimal("3"),
        linked_transaction_id=row.id,
    )
    db_session.add(linked_item)
    db_session.commit()
    assert client.get(f"{url}/rollback-preview").json()["blockers"]
    assert client.delete(url, params={"expected_total": 1}).status_code == 409
    assert client.get(f"/api/transactions/{row.id}").status_code == 200
    db_session.delete(linked_item)
    db_session.commit()

    assert client.delete(url, params={"expected_total": 2}).status_code == 409
    assert client.get(f"/api/transactions/{row.id}").status_code == 200
    assert client.delete(url, params={"expected_total": 1}).json()["deleted_transactions"] == 1
    assert client.get(url).status_code == 404
