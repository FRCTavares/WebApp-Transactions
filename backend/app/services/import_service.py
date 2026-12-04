import hashlib
import json
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from zipfile import BadZipFile

from fastapi import HTTPException, status
from openpyxl.utils.exceptions import InvalidFileException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from app.auth.current_user import CurrentUser
from app.importers.activobank import ActivoBankImporter
from app.importers.bank_pdf import read_bank_pdf
from app.importers.base import (
    ImportParseResult,
    NormalisedInvestmentEvent,
    NormalisedTransaction,
)
from app.importers.revolut import RevolutImporter
from app.importers.trading212 import Trading212Importer
from app.models.import_batch import ImportBatch
from app.models.investment_event import InvestmentEvent
from app.models.owed_item import OwedItem
from app.models.owed_payment import OwedPayment, OwedPaymentAllocation
from app.models.transaction import Transaction
from app.models.wealth_snapshot import WealthSnapshot
from app.schemas.import_batch import ImportBatchRollbackPreview
from app.repositories.import_batch_repository import ImportBatchRepository
from app.repositories.investment_event_repository import InvestmentEventRepository
from app.repositories.owed_repository import OwedRepository
from app.repositories.transaction_repository import TransactionRepository
from app.repositories.wealth_repository import WealthRepository
from app.schemas.import_preview import (
    ImportInvalidRow,
    ImportPreviewInvestmentEvent,
    ImportPreviewResponse,
    ImportPreviewTransaction,
    ImportTransactionEdit,
)
from app.schemas.owed_item import OwedItemCreate
from app.services.dedupe_service import DedupeService
from app.services.owed_service import OwedService
from app.services.transaction_service import TransactionService
from app.services.import_fx_resolution_service import (
    ImportFxResolutionService,
)
from app.services.import_preview_binding_service import (
    STANDARD_IMPORT_MODE,
    ImportPreviewBindingService,
    ImportPreviewCounts,
)


class ImportService:
    def __init__(
        self,
        transaction_repository: TransactionRepository,
        import_batch_repository: ImportBatchRepository,
        wealth_repository: WealthRepository | None = None,
        investment_event_repository: InvestmentEventRepository | None = None,
        owed_repository: OwedRepository | None = None,
        preview_binding_service: ImportPreviewBindingService | None = None,
        fx_resolution_service: ImportFxResolutionService | None = None,
    ) -> None:
        self.transaction_repository = transaction_repository
        self.import_batch_repository = import_batch_repository
        self.wealth_repository = wealth_repository
        self.investment_event_repository = investment_event_repository
        self.owed_repository = owed_repository
        self.preview_binding_service = preview_binding_service
        self.fx_resolution_service = fx_resolution_service
        self.dedupe_service = DedupeService(
            transaction_repository=transaction_repository,
            investment_event_repository=investment_event_repository,
        )

    def list_import_batches(
        self,
        limit: int = 100,
        offset: int = 0,
        *,
        current_user: CurrentUser,
    ) -> list[ImportBatch]:
        return self.import_batch_repository.list(
            limit=limit,
            offset=offset,
            user_id=current_user.id,
        )

    def get_import_batch(
        self,
        import_batch_id: int,
        *,
        current_user: CurrentUser,
    ) -> ImportBatch:
        import_batch = self.import_batch_repository.get_by_id(
            import_batch_id,
            user_id=current_user.id,
        )

        if import_batch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Import batch not found",
            )

        return import_batch

    def list_import_batch_transactions(
        self,
        import_batch_id: int,
        limit: int = 100,
        offset: int = 0,
        *,
        current_user: CurrentUser,
    ) -> list[Transaction]:
        self.get_import_batch(import_batch_id, current_user=current_user)

        return self.transaction_repository.list_by_import_batch(
            import_batch_id=import_batch_id,
            limit=limit,
            offset=offset,
            user_id=current_user.id,
        )

    def list_import_batch_investment_events(
        self,
        import_batch_id: int,
        limit: int = 100,
        offset: int = 0,
        *,
        current_user: CurrentUser,
    ) -> list[InvestmentEvent]:
        self.get_import_batch(import_batch_id, current_user=current_user)

        if self.investment_event_repository is None:
            return []

        return self.investment_event_repository.list_by_import_batch(
            import_batch_id=import_batch_id,
            limit=limit,
            offset=offset,
            user_id=current_user.id,
        )

    def preview_import_batch_rollback(
        self, import_batch_id: int, *, current_user: CurrentUser,
    ) -> ImportBatchRollbackPreview:
        self.get_import_batch(import_batch_id, current_user=current_user)
        db = self.transaction_repository.db

        def batch_rows(model):
            return select(model.id).where(
                model.import_batch_id == import_batch_id, model.user_id == current_user.id,
            )

        def count(model):
            return db.scalar(select(func.count()).select_from(batch_rows(model).subquery())) or 0

        transactions = batch_rows(Transaction)
        owed_items = batch_rows(OwedItem)
        blockers = []
        if db.scalar(select(OwedPayment.id).where(
            OwedPayment.linked_transaction_id.in_(transactions),
        ).limit(1)) is not None or db.scalar(select(OwedPaymentAllocation.id).where(
            OwedPaymentAllocation.owed_item_id.in_(owed_items),
        ).limit(1)) is not None:
            blockers.append("This import has linked repayments. Resolve those links before rolling it back.")

        if db.scalar(select(OwedItem.id).where(
            OwedItem.id.in_(owed_items),
            OwedItem.amount_paid > 0,
            OwedItem.source.in_(("revolut", "activobank", "trading212")),
        ).limit(1)) is not None:
            blockers.append("This import includes owed items recorded as paid.")

        if db.scalar(select(OwedItem.id).where(
            OwedItem.linked_transaction_id.in_(transactions),
            OwedItem.id.not_in(owed_items),
        ).limit(1)) is not None:
            blockers.append("Transactions in this import are linked to owed items outside the batch.")

        if db.scalar(select(InvestmentEvent.id).where(
            or_(InvestmentEvent.transaction_id.in_(transactions),
                InvestmentEvent.matched_transaction_id.in_(transactions)),
            InvestmentEvent.id.not_in(batch_rows(InvestmentEvent)),
        ).limit(1)) is not None:
            blockers.append("Transactions in this import are linked to investment events outside the batch.")

        return ImportBatchRollbackPreview(
            transactions=count(Transaction),
            investment_events=count(InvestmentEvent),
            owed_items=count(OwedItem),
            wealth_snapshots=count(WealthSnapshot),
            blockers=blockers,
        )

    def delete_import_batch(
        self,
        import_batch_id: int,
        *,
        current_user: CurrentUser,
        expected_total: int | None = None,
    ) -> dict[str, int | str]:
        db = self.transaction_repository.db
        user_id = current_user.id
        import_batch = db.scalar(
            select(ImportBatch).where(
                ImportBatch.id == import_batch_id, ImportBatch.user_id == user_id,
            ).with_for_update()
        )
        if import_batch is None:
            raise HTTPException(status_code=404, detail="Import batch not found")

        db.scalars(
            select(Transaction.id).where(
                Transaction.import_batch_id == import_batch_id, Transaction.user_id == user_id,
            ).order_by(Transaction.id).with_for_update()
        ).all()
        impact = self.preview_import_batch_rollback(import_batch_id, current_user=current_user)
        if impact.blockers:
            raise HTTPException(status_code=409, detail=" ".join(impact.blockers))
        if expected_total is not None and expected_total != (
            impact.transactions + impact.investment_events + impact.owed_items + impact.wealth_snapshots
        ):
            raise HTTPException(status_code=409, detail="The import changed. Review the rollback again.")

        source = import_batch.source
        filename = import_batch.filename
        try:
            deleted_investment_events = self.investment_event_repository.delete_by_import_batch(
                import_batch_id, user_id=user_id, commit=False,
            ) if self.investment_event_repository is not None else 0
            deleted_owed_items = self.owed_repository.delete_by_import_batch(
                import_batch_id, user_id=user_id, commit=False,
            ) if self.owed_repository is not None else 0
            deleted_wealth_snapshots = self.wealth_repository.delete_snapshots_by_import_batch(
                import_batch_id, user_id=user_id, commit=False,
            ) if self.wealth_repository is not None else 0
            deleted_transactions = self.transaction_repository.delete_by_import_batch(
                import_batch_id, user_id=user_id, commit=False,
            )
            if expected_total is not None and expected_total != (
                deleted_transactions + deleted_investment_events + deleted_owed_items + deleted_wealth_snapshots
            ):
                raise HTTPException(status_code=409, detail="The import changed. Review the rollback again.")
            self.import_batch_repository.delete(import_batch)
        except IntegrityError as error:
            db.rollback()
            raise HTTPException(
                status_code=409, detail="This import has linked records and could not be rolled back.",
            ) from error
        except Exception:
            db.rollback()
            raise

        deleted_total = (
            deleted_transactions
            + deleted_investment_events
            + deleted_owed_items
            + deleted_wealth_snapshots
        )

        return {
            "import_batch_id": import_batch_id,
            "source": source,
            "filename": filename,
            "deleted_transactions": deleted_transactions,
            "deleted_investment_events": deleted_investment_events,
            "deleted_owed_items": deleted_owed_items,
            "deleted_wealth_snapshots": deleted_wealth_snapshots,
            "deleted_total": deleted_total,
            "status": "deleted",
        }

    def preview_import_from_file(
        self,
        source: str,
        file_content: bytes,
        filename: str,
        *,
        current_user: CurrentUser,
    ) -> ImportPreviewResponse:
        parse_result = self._parse_file(
            source=source,
            file_content=file_content,
            filename=filename,
        )
        parse_result = self._resolve_pending_fx(parse_result)
        preview = self._build_preview_response(
            source=source,
            parse_result=parse_result,
            current_user=current_user,
        )

        if self.preview_binding_service is None:
            return preview

        binding = self.preview_binding_service.create_preview(
            mode=STANDARD_IMPORT_MODE,
            source=source,
            filename=filename,
            file_content=file_content,
            counts=self._get_preview_counts(preview),
            current_user=current_user,
            resolved_payload=self._serialize_resolved_preview(preview),
        )
        preview.preview_id = binding.id
        preview.expires_at = binding.expires_at
        return preview

    def preview_import(
        self,
        source: str,
        csv_content: str,
        *,
        current_user: CurrentUser,
    ) -> ImportPreviewResponse:
        parse_result = self._parse_csv(
            source=source,
            csv_content=csv_content,
        )
        parse_result = self._resolve_pending_fx(parse_result)

        return self._build_preview_response(
            source=source,
            parse_result=parse_result,
            current_user=current_user,
        )

    def commit_import_from_file(
        self,
        source: str,
        preview_id: str,
        file_content: bytes,
        filename: str,
        *,
        current_user: CurrentUser,
        edits: list[ImportTransactionEdit] | None = None,
    ) -> dict[str, int | str]:
        if self.preview_binding_service is None:
            raise RuntimeError(
                "Import preview binding is not configured"
            )

        parse_result = self._parse_file(
            source=source,
            file_content=file_content,
            filename=filename,
        )
        parse_result = self._resolve_pending_fx(parse_result)
        preview = self._build_preview_response(
            source=source,
            parse_result=parse_result,
            current_user=current_user,
        )

        self.preview_binding_service.validate_and_claim_commit(
            preview_id=preview_id,
            mode=STANDARD_IMPORT_MODE,
            source=source,
            file_content=file_content,
            counts=self._get_preview_counts(preview),
            current_user=current_user,
            commit=False,
            resolved_payload=self._serialize_resolved_preview(preview),
        )

        try:
            return self._commit_preview(
                source=source,
                filename=filename,
                preview=preview,
                current_user=current_user,
                edits=edits,
            )
        except Exception:
            self.import_batch_repository.db.rollback()
            raise

    def commit_import(
        self,
        source: str,
        csv_content: str,
        filename: str,
        *,
        current_user: CurrentUser,
    ) -> dict[str, int | str]:
        preview = self.preview_import(
            source=source,
            csv_content=csv_content,
            current_user=current_user,
        )

        return self._commit_preview(
            source=source,
            filename=filename,
            preview=preview,
            current_user=current_user,
        )

    def _parse_file(
        self,
        source: str,
        file_content: bytes,
        filename: str,
    ) -> ImportParseResult:
        source = source.strip().lower()

        if source in {"revolut", "activobank"} and filename.lower().endswith(".pdf"):
            try:
                return read_bank_pdf(file_content, source)
            except ValueError as error:
                raise HTTPException(400, str(error)) from error

        if source == "activobank":
            transactions = self._parse_activobank_file(
                file_content=file_content,
                filename=filename,
            )
            return ImportParseResult(transactions=transactions)

        try:
            csv_content = file_content.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded CSV is not valid UTF-8",
            ) from error

        return self._parse_csv(source=source, csv_content=csv_content)

    def _parse_activobank_file(
        self,
        file_content: bytes,
        filename: str,
    ) -> list[NormalisedTransaction]:
        if not filename.lower().endswith(".xlsx"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ActivoBank import requires an .xlsx file",
            )

        try:
            return ActivoBankImporter().parse_excel(file_content)
        except (
            BadZipFile,
            InvalidFileException,
            OSError,
            ValueError,
        ) as error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded ActivoBank workbook is invalid",
            ) from error

    def _parse_csv(
        self,
        source: str,
        csv_content: str,
    ) -> ImportParseResult:
        source = source.strip().lower()
        importer = self._get_csv_importer(source)

        try:
            if source == "trading212":
                return importer.parse_full(csv_content)

            return ImportParseResult(transactions=importer.parse(csv_content))
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(error),
            ) from error

    def _build_preview_response(
        self,
        source: str,
        parse_result: ImportParseResult,
        *,
        current_user: CurrentUser,
    ) -> ImportPreviewResponse:
        preview_transactions: list[ImportPreviewTransaction] = []
        preview_investment_events: list[ImportPreviewInvestmentEvent] = []
        invalid_rows = [
            ImportInvalidRow(
                row_number=invalid_row.row_number,
                error=invalid_row.error,
            )
            for invalid_row in parse_result.invalid_rows
        ]
        transaction_occurrences: Counter[str] = Counter()
        seen_transaction_hashes: set[str] = set()
        seen_event_hashes: set[str] = set()

        for index, transaction in enumerate(parse_result.transactions, start=1):
            try:
                fingerprint = self.dedupe_service.create_hash(transaction)
                transaction_occurrences[fingerprint] += 1
                occurrence = transaction_occurrences[fingerprint]
                dedupe_hash = fingerprint
                if occurrence > 1 and transaction.source in {"revolut", "activobank"}:
                    # Keep the first occurrence compatible with older imports. Subsequent
                    # rows get stable hashes independent of filename and absolute row position.
                    dedupe_hash = hashlib.sha256(
                        f"{fingerprint}:occurrence:{occurrence}".encode("ascii")
                    ).hexdigest()
                preview_row = self._build_preview_row(
                    row_number=transaction.source_row or index,
                    transaction=transaction,
                    dedupe_hash=dedupe_hash,
                    seen_hashes=seen_transaction_hashes,
                    current_user=current_user,
                )
                preview_transactions.append(preview_row)
                seen_transaction_hashes.add(preview_row.dedupe_hash)
            except ValueError as error:
                invalid_rows.append(
                    ImportInvalidRow(
                        row_number=transaction.source_row or index,
                        error=str(error),
                    )
                )

        event_start_index = len(parse_result.transactions) + 1

        for index, event in enumerate(parse_result.investment_events, start=event_start_index):
            try:
                preview_event = self._build_preview_investment_event(
                    row_number=index,
                    event=event,
                    seen_hashes=seen_event_hashes,
                    current_user=current_user,
                )
                preview_investment_events.append(preview_event)
                seen_event_hashes.add(preview_event.dedupe_hash)
            except ValueError as error:
                invalid_rows.append(
                    ImportInvalidRow(
                        row_number=index,
                        error=str(error),
                    )
                )

        rows_duplicates = sum(
            1 for transaction in preview_transactions if transaction.is_duplicate
        ) + sum(
            1 for event in preview_investment_events if event.is_duplicate
        )

        rows_total = (
            len(parse_result.transactions)
            + len(parse_result.investment_events)
            + len(parse_result.invalid_rows)
        )
        rows_valid = len(preview_transactions) + len(preview_investment_events)

        return ImportPreviewResponse(
            source=source,
            rows_total=rows_total,
            rows_valid=rows_valid,
            rows_duplicates=rows_duplicates,
            rows_invalid=len(invalid_rows),
            transactions=preview_transactions,
            investment_events=preview_investment_events,
            invalid_rows=invalid_rows,
        )

    @staticmethod
    def _serialize_resolved_preview(
        preview: ImportPreviewResponse,
    ) -> bytes:
        payload = preview.model_dump(
            mode="json",
            exclude={"preview_id", "expires_at"},
        )
        return json.dumps(
            payload,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        ).encode("utf-8")

    @staticmethod
    def _get_preview_counts(
        preview: ImportPreviewResponse,
    ) -> ImportPreviewCounts:
        return ImportPreviewCounts(
            rows_total=preview.rows_total,
            rows_valid=preview.rows_valid,
            rows_duplicates=preview.rows_duplicates,
            rows_invalid=preview.rows_invalid,
            transactions_pending=sum(
                1
                for transaction in preview.transactions
                if not transaction.is_duplicate
            ),
            investment_events_pending=sum(
                1
                for event in preview.investment_events
                if not event.is_duplicate
            ),
        )

    def _commit_preview(
        self,
        source: str,
        filename: str,
        preview: ImportPreviewResponse,
        *,
        current_user: CurrentUser,
        edits: list[ImportTransactionEdit] | None = None,
    ) -> dict[str, int | str]:
        self._raise_for_pending_fx(preview)

        row_edits = self._validate_transaction_edits(preview, edits or [], current_user)
        if row_edits:
            preview = preview.model_copy(update={
                "transactions": [
                    row.model_copy(update={
                        "description": row_edits[row.row_number].description,
                        "category": row_edits[row.row_number].category,
                    }) if row.row_number in row_edits else row
                    for row in preview.transactions
                ],
            })

        rows_skipped = preview.rows_duplicates + preview.rows_invalid
        rows_inserted = len(
            [
                preview_transaction
                for preview_transaction in preview.transactions
                if not preview_transaction.is_duplicate
            ]
        ) + len(
            [
                preview_event
                for preview_event in preview.investment_events
                if not preview_event.is_duplicate
            ]
        )

        user_id = current_user.id
        db = self.import_batch_repository.db

        try:
            import_batch = self.import_batch_repository.create(
                source=source,
                filename=filename,
                rows_total=preview.rows_total,
                rows_inserted=rows_inserted,
                rows_skipped=rows_skipped,
                status=self._get_import_status(
                    rows_total=preview.rows_total,
                    rows_inserted=rows_inserted,
                    rows_skipped=rows_skipped,
                ),
                user_id=user_id,
                commit=False,
            )

            transactions_to_insert = self._build_transactions_to_insert(
                import_batch_id=import_batch.id,
                preview=preview,
                current_user=current_user,
            )
            investment_events_to_insert = self._build_investment_events_to_insert(
                import_batch_id=import_batch.id,
                preview=preview,
                current_user=current_user,
            )

            if transactions_to_insert:
                self.transaction_repository.bulk_insert(
                    transactions_to_insert,
                    user_id=user_id,
                    commit=False,
                )

            owed_count = self._insert_imported_shares(
                preview, transactions_to_insert, row_edits, current_user,
            )

            if (
                investment_events_to_insert
                and self.investment_event_repository is not None
            ):
                self.investment_event_repository.bulk_insert(
                    investment_events_to_insert,
                    user_id=user_id,
                    commit=False,
                )

            db.commit()
        except IntegrityError as error:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Import conflicts with records committed by another request",
            ) from error
        except Exception:
            db.rollback()
            raise

        return {
            "import_batch_id": import_batch.id,
            "source": source,
            "rows_total": preview.rows_total,
            "rows_inserted": len(transactions_to_insert) + len(investment_events_to_insert),
            "rows_skipped": rows_skipped,
            "transactions_inserted": len(transactions_to_insert),
            "investment_events_inserted": len(investment_events_to_insert),
            **({"owed_items_inserted": owed_count} if owed_count else {}),
        }

    def _validate_transaction_edits(
        self,
        preview: ImportPreviewResponse,
        edits: list[ImportTransactionEdit],
        current_user: CurrentUser,
    ) -> dict[int, ImportTransactionEdit]:
        if not edits:
            return {}

        rows = {row.row_number: row for row in preview.transactions if not row.is_duplicate}
        transaction_service = TransactionService(self.transaction_repository)
        by_number: dict[int, ImportTransactionEdit] = {}
        for edit in edits:
            row = rows.get(edit.row_number)
            if row is None or edit.row_number in by_number:
                raise HTTPException(422, "Each edit must refer to one new transaction.")
            transaction_service.validate_category(
                edit.category,
                direction=row.direction,
                cashflow_type=row.cashflow_type,
                current_user=current_user,
                current_value=row.category,
            )
            if edit.owed:
                if row.direction != "out" or row.cashflow_type != "expense" or row.currency != "EUR":
                    raise HTTPException(422, "Only EUR expenses can be split.")
                if sum(share.amount for share in edit.owed) > row.amount:
                    raise HTTPException(422, "Owed shares exceed the expense amount.")
                if len({share.person.casefold() for share in edit.owed}) != len(edit.owed):
                    raise HTTPException(422, "Use each person only once per expense.")
            by_number[edit.row_number] = edit.model_copy(update={"category": edit.category or None})
        return by_number

    def _insert_imported_shares(
        self,
        preview: ImportPreviewResponse,
        transactions: list[Transaction],
        edits: dict[int, ImportTransactionEdit],
        current_user: CurrentUser,
    ) -> int:
        if not any(edit.owed for edit in edits.values()):
            return 0
        if self.owed_repository is None:
            raise RuntimeError("Import owed repository is not configured")

        owed_service = OwedService(self.owed_repository, self.transaction_repository)
        count = 0
        for row, transaction in zip(
            (row for row in preview.transactions if not row.is_duplicate),
            transactions,
            strict=True,
        ):
            edit = edits.get(row.row_number)
            if not edit:
                continue
            for share in edit.owed:
                owed_service.create_owed_item(
                    OwedItemCreate(
                        person=share.person,
                        reason=transaction.description,
                        amount_total=share.amount,
                        source=transaction.source,
                        linked_transaction_id=transaction.id,
                        import_batch_id=transaction.import_batch_id,
                    ),
                    current_user=current_user,
                    commit=False,
                )
                count += 1
        return count

    def _resolve_pending_fx(
        self,
        parse_result: ImportParseResult,
    ) -> ImportParseResult:
        if self.fx_resolution_service is None:
            return parse_result

        return self.fx_resolution_service.resolve(parse_result)

    def _raise_for_pending_fx(self, preview: ImportPreviewResponse) -> None:
        pending_transaction_rows = [
            preview_transaction.row_number
            for preview_transaction in preview.transactions
            if (
                not preview_transaction.is_duplicate
                and preview_transaction.fx_rate_source == "pending"
            )
        ]
        pending_investment_event_rows = [
            preview_event.row_number
            for preview_event in preview.investment_events
            if (
                not preview_event.is_duplicate
                and preview_event.fx_rate_source == "pending"
                and not self._can_remain_unresolved(preview_event)
            )
        ]

        if not pending_transaction_rows and not pending_investment_event_rows:
            return

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message": "Import contains rows with unresolved FX conversion. Preview is allowed, but commit is blocked until EUR conversion is resolved.",
                "pending_transaction_rows": pending_transaction_rows,
                "pending_investment_event_rows": pending_investment_event_rows,
            },
        )

    @staticmethod
    def _can_remain_unresolved(
        event: ImportPreviewInvestmentEvent,
    ) -> bool:
        return (
            event.event_type == "deposit"
            and event.funding_source == "activobank"
            and event.funding_match_status == "unmatched"
        )

    def _build_transactions_to_insert(
        self,
        import_batch_id: int,
        preview: ImportPreviewResponse,
        *,
        current_user: CurrentUser,
    ) -> list[Transaction]:
        transactions_to_insert: list[Transaction] = []

        for preview_transaction in preview.transactions:
            if preview_transaction.is_duplicate:
                continue

            transactions_to_insert.append(
                Transaction(
                    user_id=current_user.id,
                    date=preview_transaction.date,
                    description=preview_transaction.description,
                    raw_description=preview_transaction.raw_description,
                    amount=preview_transaction.amount,
                    original_amount=preview_transaction.original_amount,
                    original_currency=preview_transaction.original_currency,
                    fx_rate_to_eur=preview_transaction.fx_rate_to_eur,
                    fx_rate_source=preview_transaction.fx_rate_source,
                    direction=preview_transaction.direction,
                    cashflow_type=preview_transaction.cashflow_type,
                    source=preview_transaction.source,
                    account=preview_transaction.account,
                    category=preview_transaction.category,
                    currency=preview_transaction.currency,
                    external_id=preview_transaction.external_id,
                    dedupe_hash=preview_transaction.dedupe_hash,
                    import_batch_id=import_batch_id,
                    notes=preview_transaction.notes,
                )
            )

        return transactions_to_insert

    def _build_investment_events_to_insert(
        self,
        import_batch_id: int,
        preview: ImportPreviewResponse,
        *,
        current_user: CurrentUser,
    ) -> list[InvestmentEvent]:
        events_to_insert: list[InvestmentEvent] = []

        for preview_event in preview.investment_events:
            if preview_event.is_duplicate:
                continue

            events_to_insert.append(
                InvestmentEvent(
                    user_id=current_user.id,
                    date=preview_event.date,
                    source=preview_event.source,
                    account=preview_event.account,
                    event_type=preview_event.event_type,
                    description=preview_event.description,
                    raw_description=preview_event.raw_description,
                    instrument_name=preview_event.instrument_name,
                    ticker=preview_event.ticker,
                    isin=preview_event.isin,
                    quantity=preview_event.quantity,
                    price=preview_event.price,
                    fees=preview_event.fees,
                    taxes=preview_event.taxes,
                    amount=preview_event.amount,
                    currency=preview_event.currency,
                    original_amount=preview_event.original_amount,
                    original_currency=preview_event.original_currency,
                    fx_rate_to_eur=preview_event.fx_rate_to_eur,
                    fx_rate_source=preview_event.fx_rate_source,
                    transaction_id=preview_event.transaction_id,
                    funding_source=preview_event.funding_source,
                    funding_match_status=preview_event.funding_match_status,
                    matched_transaction_id=preview_event.matched_transaction_id,
                    external_id=preview_event.external_id,
                    dedupe_hash=preview_event.dedupe_hash,
                    import_batch_id=import_batch_id,
                    notes=preview_event.notes,
                )
            )

        return events_to_insert

    def _build_preview_row(
        self,
        row_number: int,
        transaction: NormalisedTransaction,
        dedupe_hash: str,
        seen_hashes: set[str],
        *,
        current_user: CurrentUser,
    ) -> ImportPreviewTransaction:
        is_duplicate = (
            self.dedupe_service.is_duplicate(
                dedupe_hash,
                user_id=current_user.id,
            )
            or dedupe_hash in seen_hashes
        )
        amount = transaction.amount
        currency = transaction.currency
        if transaction.source_page is not None and currency != "EUR" and transaction.fx_rate_to_eur:
            amount = (amount * transaction.fx_rate_to_eur).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if amount <= 0:
                raise ValueError(f"Page {transaction.source_page}: converted EUR amount rounds to zero.")
            currency = "EUR"

        return ImportPreviewTransaction(
            row_number=row_number,
            date=transaction.date,
            raw_description=transaction.raw_description,
            description=transaction.description,
            amount=amount,
            original_amount=transaction.original_amount,
            original_currency=transaction.original_currency,
            fx_rate_to_eur=transaction.fx_rate_to_eur,
            fx_rate_source=transaction.fx_rate_source,
            direction=transaction.direction,
            cashflow_type=self._get_cashflow_type(transaction),
            source=transaction.source,
            account=transaction.account,
            currency=currency,
            external_id=transaction.external_id,
            notes=transaction.notes,
            dedupe_hash=dedupe_hash,
            is_duplicate=is_duplicate,
            source_page=transaction.source_page,
        )

    def _build_preview_investment_event(
        self,
        row_number: int,
        event: NormalisedInvestmentEvent,
        seen_hashes: set[str],
        *,
        current_user: CurrentUser,
    ) -> ImportPreviewInvestmentEvent:
        dedupe_hash = self.dedupe_service.create_investment_event_hash(event)
        is_duplicate = (
            self.dedupe_service.is_duplicate_investment_event(
                dedupe_hash,
                user_id=current_user.id,
            )
            or dedupe_hash in seen_hashes
        )

        return ImportPreviewInvestmentEvent(
            row_number=row_number,
            date=event.date,
            source=event.source,
            account=event.account,
            event_type=event.event_type,
            description=event.description,
            raw_description=event.raw_description,
            instrument_name=event.instrument_name,
            ticker=event.ticker,
            isin=event.isin,
            quantity=event.quantity,
            price=event.price,
            fees=event.fees,
            taxes=event.taxes,
            amount=event.amount,
            currency=event.currency,
            original_amount=event.original_amount,
            original_currency=event.original_currency,
            fx_rate_to_eur=event.fx_rate_to_eur,
            fx_rate_source=event.fx_rate_source,
            transaction_id=event.transaction_id,
            funding_source=event.funding_source,
            funding_match_status=event.funding_match_status,
            matched_transaction_id=event.matched_transaction_id,
            external_id=event.external_id,
            notes=event.notes,
            dedupe_hash=dedupe_hash,
            is_duplicate=is_duplicate,
        )

    def _get_cashflow_type(self, transaction: NormalisedTransaction) -> str:
        if transaction.cashflow_type is not None:
            return self._normalise_cashflow_type(transaction.cashflow_type)

        if transaction.direction == "in":
            return "income"

        return "expense"

    def _normalise_cashflow_type(self, cashflow_type: str) -> str:
        legacy_mapping = {
            "internal_transfer": "transfer",
            "investment": "transfer",
            "reimbursement": "income",
            "reimbursed_expense": "expense",
        }

        return legacy_mapping.get(cashflow_type, cashflow_type)

    def _get_csv_importer(self, source: str):
        source = source.strip().lower()

        if source == "revolut":
            return RevolutImporter()

        if source == "trading212":
            return Trading212Importer()

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported import source: {source}",
        )

    def _get_import_status(
        self,
        rows_total: int,
        rows_inserted: int,
        rows_skipped: int,
    ) -> str:
        if rows_inserted == rows_total:
            return "success"

        if rows_inserted > 0 and rows_skipped > 0:
            return "partial"

        if rows_inserted == 0 and rows_skipped == rows_total:
            return "partial"

        return "failed"
