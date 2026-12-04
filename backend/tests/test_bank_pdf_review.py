import json
from decimal import Decimal
from io import BytesIO

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.models.import_batch import ImportBatch
from app.models.owed_item import OwedItem
from app.models.transaction import Transaction


def sample_pdf(*lines: str) -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=700, height=800)
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({
            NameObject("/F1"): DictionaryObject({
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Courier"),
                NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
            }),
        }),
    })
    content = DecodedStreamObject()
    drawing = ["BT /F1 8 Tf"]
    for index, line in enumerate(lines):
        drawing.append(f"1 0 0 1 30 {760 - index * 14} Tm ({line}) Tj")
    content.set_data(" ".join([*drawing, "ET"]).encode("cp1252"))
    page[NameObject("/Contents")] = writer._add_object(content)
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


@pytest.mark.parametrize("source,date,description,pdf", [
    ("revolut", "2026-11-18", "SHOP ABC", sample_pdf(
        "EUR Statement",
        "Revolut",
        "Booking Date    Value date      Description                  Money out     Money in      Balance",
        "Nov 17, 2026    Nov 18, 2026    SHOP ABC                     €60.00                      €140.00",
    )),
    ("activobank", "2026-11-18", "COMPRA ABC", sample_pdf(
        "EXTRATO COMBINADO",
        "EXTRATO DE 2026/11/01 A 2026/11/30",
        "MOV. VALOR DESCRITIVO                              DEBITO        CREDITO            SALDO",
        "           SALDO INICIAL                                                           200.00",
        "11.18 11.19 COMPRA ABC                             60.00                            140.00",
        "11.20 11.20 UNKNOWN MOVEMENT                       30.00                            100.00",
        "           SALDO FINAL                                                             100.00",
    )),
])
def test_pdf_preview_edit_commit_and_rollback(client, db_session, source, date, description, pdf):
    upload = {"file": ("sample.pdf", pdf, "application/pdf")}
    preview = client.post("/api/import/preview", data={"source": source}, files=upload)
    assert preview.status_code == 200, preview.json()
    data = preview.json()
    assert data["rows_invalid"] == (1 if source == "activobank" else 0)
    row, = data["transactions"]
    assert row["source_page"] == 1
    assert row["date"] == date
    assert row["raw_description"] == description

    commit = {
        "source": source,
        "preview_id": data["preview_id"],
        "edits": json.dumps([{
            "row_number": row["row_number"],
            "description": "Dinner",
            "owed": [{"person": "Ana", "amount": "30.00"}],
        }]),
    }
    response = client.post("/api/import/commit", data=commit, files=upload)
    assert response.status_code == 200, response.json()
    result = response.json()
    assert result["owed_items_inserted"] == 1
    batch_id = result["import_batch_id"]

    transaction = db_session.query(Transaction).one()
    owed = db_session.query(OwedItem).one()
    assert (transaction.description, transaction.raw_description) == ("Dinner", description)
    assert transaction.dedupe_hash == row["dedupe_hash"]
    assert owed.import_batch_id == batch_id
    assert owed.linked_transaction_id == transaction.id
    assert owed.amount_remaining == Decimal("30")

    duplicate = client.post("/api/import/preview", data={"source": source}, files=upload)
    assert duplicate.json()["rows_duplicates"] == 1
    impact = client.get(f"/api/import/batches/{batch_id}/rollback-preview").json()
    assert impact["transactions"] == impact["owed_items"] == 1
    assert impact["blockers"] == []
    removed = client.delete(f"/api/import/batches/{batch_id}?expected_total=2")
    assert removed.status_code == 200, removed.json()
    assert db_session.query(OwedItem).count() == 0
    assert db_session.query(Transaction).count() == 0


def test_bad_import_edit_leaves_no_batch_and_preview_can_be_retried(client, db_session):
    csv = b"Completed Date,Description,Amount,Currency\n2026-11-18,Shop,-10.00,EUR\n"
    upload = {"file": ("sample.csv", csv, "text/csv")}
    data = {"source": "revolut"}
    preview = client.post("/api/import/preview", data=data, files=upload).json()
    data["preview_id"] = preview["preview_id"]
    edit = {"row_number": 1, "description": "Dinner", "owed": [{"person": "Ana", "amount": "11"}]}
    bad = client.post("/api/import/commit", data={**data, "edits": json.dumps([edit])}, files=upload)
    assert bad.status_code == 422
    assert db_session.query(ImportBatch).count() == 0
    assert db_session.query(Transaction).count() == 0
    edit["owed"][0]["amount"] = "5"
    good = client.post("/api/import/commit", data={**data, "edits": json.dumps([edit])}, files=upload)
    assert good.status_code == 200, good.json()
    assert db_session.query(OwedItem).one().amount_remaining == Decimal("5")


def test_repeated_bank_purchases_are_kept_and_reimport_is_idempotent(client, db_session):
    header = "Completed Date,Description,Amount,Currency\n"
    purchase = "2026-11-18,Shop,-10.00,EUR\n"

    def preview(csv, name):
        upload = {"file": (name, csv.encode(), "text/csv")}
        response = client.post("/api/import/preview", data={"source": "revolut"}, files=upload)
        assert response.status_code == 200
        return upload, response.json()

    def commit(upload, review):
        return client.post("/api/import/commit", data={
            "source": "revolut", "preview_id": review["preview_id"],
        }, files=upload)

    first_file, first_review = preview(header + purchase, "earlier.csv")
    assert commit(first_file, first_review).json()["transactions_inserted"] == 1

    expanded_file, expanded_review = preview(header + purchase * 2, "month.csv")
    rows = expanded_review["transactions"]
    assert [row["is_duplicate"] for row in rows] == [True, False]
    assert rows[0]["dedupe_hash"] != rows[1]["dedupe_hash"]
    assert commit(expanded_file, expanded_review).json()["transactions_inserted"] == 1

    _, repeat = preview(header + purchase * 2, "renamed.csv")
    assert repeat["rows_duplicates"] == 2
    assert db_session.query(Transaction).count() == 2


def test_revolut_pdf_reports_rows_when_the_table_header_has_changed(client):
    pdf = sample_pdf(
        "EUR Statement",
        "Revolut",
        "Booking Date    Value date      Description                  Debit         Credit        Balance",
        "Nov 17, 2026    Nov 18, 2026    SHOP ABC                     €60.00                      €140.00",
    )
    response = client.post("/api/import/preview", data={"source": "revolut"}, files={
        "file": ("sample.pdf", pdf, "application/pdf"),
    })
    assert response.status_code == 200
    assert response.json()["transactions"] == []
    assert response.json()["invalid_rows"] == [
        {"row_number": 1, "error": "Page 1: unrecognised transaction columns."},
    ]


def test_pdf_preview_rejects_a_page_without_readable_text(client):
    response = client.post("/api/import/preview", data={"source": "revolut"}, files={
        "file": ("sample.pdf", sample_pdf(), "application/pdf"),
    })
    assert response.status_code == 400
    assert "Page 1 has no readable text" in response.json()["detail"]
