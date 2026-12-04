"""Extract booked movements from the supported text-based statement layouts."""

import re
from datetime import date
from decimal import Decimal
from io import BytesIO

from pypdf import PdfReader
from pypdf.errors import PyPdfError

from app.importers.base import (
    ImportParseInvalidRow,
    ImportParseResult,
    NormalisedTransaction,
)

MAX_PDF_PAGES = 60
MAX_PAGE_CONTENT = 2_000_000
MAX_PDF_ROWS = 5_000
DATE = r"[A-Za-z]{3} +\d{1,2}, +\d{4}"
REVOLUT_ROW = re.compile(rf"^\s*({DATE})\s+({DATE})\s+")
ACTIVOBANK_ROW = re.compile(r"^\s*(\d{2})\.(\d{2})\s*(\d{2})\.(\d{2})\s+")
REVOLUT_HEADER = re.compile(r"description.*?(money out).*?(money in)", re.I)
ACTIVOBANK_HEADER = re.compile(r"descritivo.*d[eé]bito.*cr[eé]dito.*saldo", re.I)
ACTIVOBANK_CURRENCY = re.compile(r"\bmoeda\s*:\s*([A-Z]{3})\s*$", re.I)
ACTIVOBANK_PERIOD = re.compile(r"extrato\s+de\s+(\d{4}/\d{2}/\d{2})\s+a\s+(\d{4}/\d{2}/\d{2})", re.I)
CURRENCIES = {"EUR": "€", "JPY": "¥", "USD": "$", "GBP": "£", "CHF": "CHF"}
MONTHS = {name: index for index, name in enumerate(
    ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1
)}


def read_bank_pdf(file_content: bytes, source: str) -> ImportParseResult:
    if not file_content.startswith(b"%PDF-"):
        raise ValueError("Choose a valid PDF statement.")
    try:
        reader = PdfReader(BytesIO(file_content))
        if reader.is_encrypted and not reader.decrypt(""):
            raise ValueError("Export the statement without a PDF password.")
        if len(reader.pages) > MAX_PDF_PAGES:
            raise ValueError(f"PDF statements can contain at most {MAX_PDF_PAGES} pages.")
        pages = []
        for number, page in enumerate(reader.pages, 1):
            contents = page.get_contents()
            if contents is not None and len(contents.get_data()) > MAX_PAGE_CONTENT:
                raise ValueError("A statement page is too large to read. Export a shorter statement.")
            text = page.extract_text(extraction_mode="layout")
            if not text.strip():
                raise ValueError(f"Page {number} has no readable text. Export a text-based statement from your bank.")
            pages.append(text)
    except (PyPdfError, RecursionError, NotImplementedError, KeyError) as error:
        raise ValueError("This PDF could not be read. Export a fresh bank statement.") from error
    identity = "revolut" if source == "revolut" else "extrato combinado"
    if not any(identity in " ".join(page.lower().split()) for page in pages):
        raise ValueError("This PDF does not match the selected bank's supported statement layout.")
    if source == "revolut":
        return _parse_revolut(pages)
    return _parse_activobank(pages)


def _parsed_date(value: str) -> date:
    month, day, year = value.replace(",", "").split()
    if month.lower() not in MONTHS:
        raise ValueError("Unrecognised statement date.")
    return date(int(year), MONTHS[month.lower()], int(day))


def _amount(value: str) -> Decimal:
    return Decimal(value.replace(" ", "").replace(",", ""))


def _result(
    transactions: list[NormalisedTransaction], invalid: list[ImportParseInvalidRow],
) -> ImportParseResult:
    if len(transactions) + len(invalid) > MAX_PDF_ROWS:
        raise ValueError(f"PDF statements can contain at most {MAX_PDF_ROWS} rows.")
    if not transactions and not invalid:
        raise ValueError("No transaction table was found. Use a text-based account statement.")
    return ImportParseResult(transactions=transactions, invalid_rows=invalid)


def _revolut_movement(
    line: str,
    dates: re.Match[str],
    money_columns: tuple[int, int],
    currency: str,
    page: int,
    row_number: int,
) -> NormalisedTransaction:
    symbol = CURRENCIES[currency]
    pattern = rf"(?<!\S)-?{re.escape(symbol)}\s*-?\d[\d,]*(?:\.\d{{2}})?(?=\s|$)"
    first, second = money_columns
    tolerance = (second - first) / 3
    movement = []
    for value in re.finditer(pattern, line[dates.end():]):
        offset = value.start() + dates.end()
        if abs(offset - first) <= tolerance:
            movement.append((offset, value.group(), "out"))
        elif abs(offset - second) <= tolerance:
            movement.append((offset, value.group(), "in"))

    if len(movement) != 1:
        raise ValueError("Could not verify the money in or money out column.")

    offset, raw_amount, direction = movement[0]
    amount = abs(_amount(raw_amount.replace(symbol, "")))
    description = line[dates.end():offset].strip()
    if amount <= 0 or not description:
        raise ValueError("Missing or invalid amount or description.")
    internal = description.casefold().startswith(("exchanged to ", "exchanged from "))
    return NormalisedTransaction(
        date=_parsed_date(dates[2]), raw_description=description,
        description=description[:255], amount=amount, direction=direction,
        source="revolut", account="Revolut", currency=currency,
        original_amount=amount, original_currency=currency,
        fx_rate_source="pending" if currency != "EUR" else "source_currency",
        cashflow_type="transfer" if internal else None, source_page=page, source_row=row_number,
    )


def _parse_revolut(pages: list[str]) -> ImportParseResult:
    transactions: list[NormalisedTransaction] = []
    invalid: list[ImportParseInvalidRow] = []
    row_number = 0

    for page, text in enumerate(pages, 1):
        currency = re.search(r"^\s*([A-Z]{3}) Statement\b", text, re.M)
        columns = None
        for line in text.splitlines():
            header = REVOLUT_HEADER.search(line)
            if header:
                columns = (header.start(1), header.start(2))
                continue
            dates = REVOLUT_ROW.match(line)
            if not dates:
                continue
            row_number += 1
            if columns is None:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: unrecognised transaction columns."))
                continue
            if currency is None or currency[1] not in CURRENCIES:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: unrecognised statement currency."))
                continue
            try:
                transactions.append(_revolut_movement(line, dates, columns, currency[1], page, row_number))
            except ValueError as error:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: {error}"))
    return _result(transactions, invalid)


def _activo_amounts(line: str) -> tuple[str, Decimal, Decimal] | None:
    match = re.search(
        r"\s{2,}(-?\d+(?:[ ,]\d{3})*\.\d{2})\s{2,}(-?\d+(?:[ ,]\d{3})*\.\d{2})\s*$",
        line,
    )
    if match is None:
        return None
    return line[:match.start()].strip(), abs(_amount(match[1])), _amount(match[2])


def _statement_booked_date(month: str, day: str, statement_end: date) -> date:
    booked = date(statement_end.year, int(month), int(day))
    return booked if booked <= statement_end else booked.replace(year=booked.year - 1)


def _parse_activobank(pages: list[str]) -> ImportParseResult:
    transactions: list[NormalisedTransaction] = []
    invalid: list[ImportParseInvalidRow] = []
    row_number = 0
    statement_end = None
    currency = "EUR"
    previous_balance = None
    in_table = False

    for page, text in enumerate(pages, 1):
        for line in text.splitlines():
            if matched_currency := ACTIVOBANK_CURRENCY.search(line):
                currency = matched_currency[1].upper()
            if period := ACTIVOBANK_PERIOD.search(line):
                statement_end = date.fromisoformat(period[2].replace("/", "-"))
                in_table = False
                previous_balance = None
            if ACTIVOBANK_HEADER.search(line):
                in_table = True
                continue
            stripped = line.strip()
            if in_table and stripped.upper().startswith("SALDO INICIAL"):
                opening = re.search(r"(-?\d+(?:[ ,]\d{3})*\.\d{2})\s*$", stripped)
                previous_balance = _amount(opening[1]) if opening else None
                continue
            if stripped.upper().startswith("SALDO FINAL"):
                in_table = False
                continue
            dates = ACTIVOBANK_ROW.match(line)
            if dates is None:
                continue
            row_number += 1
            if not in_table:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: unrecognised transaction columns."))
                continue
            extracted = _activo_amounts(line[dates.end():])
            if extracted is None:
                previous_balance = None
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: could not read amount and balance."))
                continue
            description, amount, balance = extracted
            delta = balance - previous_balance if previous_balance is not None else None
            previous_balance = balance
            if amount <= 0 or delta is None or abs(delta) != amount or statement_end is None or not description:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: could not verify the amount against the running balance."))
                continue
            try:
                booked = _statement_booked_date(dates[1], dates[2], statement_end)
            except ValueError:
                invalid.append(ImportParseInvalidRow(row_number, f"Page {page}: invalid booking date."))
                continue
            transactions.append(NormalisedTransaction(
                date=booked, raw_description=description, description=description[:255],
                amount=amount, direction="in" if delta > 0 else "out", source="activobank",
                account="ActivoBank", currency=currency,
                original_amount=amount, original_currency=currency,
                fx_rate_source="pending" if currency != "EUR" else "source_currency",
                source_page=page, source_row=row_number,
            ))
    return _result(transactions, invalid)
