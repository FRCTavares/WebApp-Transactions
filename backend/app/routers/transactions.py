import csv
from datetime import date
from io import StringIO

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.auth.current_user import CurrentUser, get_current_user
from app.database import get_db
from app.repositories.owed_repository import OwedRepository
from app.repositories.transaction_repository import TransactionRepository
from app.security.rate_limit import enforce_export_rate_limit
from app.schemas.financial_command import (
    ExistingTransactionOwedSplitCommand,
    ExistingTransactionOwedSplitRead,
    TransactionCreateWithOwedCommand,
    TransactionDeletionPreviewRead,
    TransactionLinkedOwedDeletionCommand,
    TransactionLinkedOwedDeletionRead,
)
from app.schemas.transaction import BulkTransactionCategoryUpdate, TransactionCreate, TransactionRead, TransactionUpdate
from app.services.financial_command_service import FinancialCommandService
from app.services.owed_service import OwedService
from app.services.transaction_service import TransactionService


router = APIRouter(prefix="/api/transactions", tags=["transactions"])


TRANSACTION_EXPORT_COLUMNS = [
    "id",
    "date",
    "description",
    "raw_description",
    "amount",
    "direction",
    "cashflow_type",
    "source",
    "account",
    "category",
    "currency",
    "merchant",
    "notes",
    "import_batch_id",
    "external_id",
    "dedupe_hash",
    "created_at",
    "updated_at",
]


def get_csv_value(value: object) -> str:
    if value is None:
        return ""

    return str(value)


def build_transactions_csv(transactions: list[TransactionRead]) -> str:
    output = StringIO()
    writer = csv.DictWriter(output, fieldnames=TRANSACTION_EXPORT_COLUMNS)
    writer.writeheader()

    for transaction in transactions:
        row = {
            column: get_csv_value(getattr(transaction, column))
            for column in TRANSACTION_EXPORT_COLUMNS
        }
        writer.writerow(row)

    return output.getvalue()


def get_transaction_service(db: Session = Depends(get_db)) -> TransactionService:
    repository = TransactionRepository(db)
    return TransactionService(repository)


def get_financial_command_service(
    db: Session = Depends(get_db),
) -> FinancialCommandService:
    transaction_repository = TransactionRepository(db)
    owed_repository = OwedRepository(db)
    owed_service = OwedService(owed_repository, transaction_repository)
    return FinancialCommandService(
        db=db,
        transaction_repository=transaction_repository,
        owed_service=owed_service,
    )


@router.post(
    "",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction(
    transaction_data: TransactionCreate,
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.create_transaction(transaction_data, current_user=current_user)


@router.get("", response_model=list[TransactionRead])
def list_transactions(
    direction: str | None = Query(default=None, pattern="^(in|out)$"),
    category: str | None = Query(default=None),
    source: str | None = Query(default=None),
    cashflow_type: str | None = Query(
        default=None,
        pattern="^(income|expense|transfer)$",
    ),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    search: str | None = Query(default=None, min_length=1),
    import_batch_id: int | None = Query(default=None, ge=1),
    uncategorised_only: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.list_transactions(
        current_user=current_user,
        direction=direction,
        category=category,
        source=source,
        cashflow_type=cashflow_type,
        date_from=date_from,
        date_to=date_to,
        search=search,
        import_batch_id=import_batch_id,
        uncategorised_only=uncategorised_only,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/export",
    dependencies=[Depends(enforce_export_rate_limit)],
)
def export_transactions(
    direction: str | None = Query(default=None, pattern="^(in|out)$"),
    category: str | None = Query(default=None),
    source: str | None = Query(default=None),
    cashflow_type: str | None = Query(
        default=None,
        pattern="^(income|expense|transfer)$",
    ),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    search: str | None = Query(default=None, min_length=1),
    import_batch_id: int | None = Query(default=None, ge=1),
    uncategorised_only: bool = Query(default=False),
    limit: int = Query(default=10000, ge=1, le=50000),
    offset: int = Query(default=0, ge=0),
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    transactions = service.list_transactions(
        current_user=current_user,
        direction=direction,
        category=category,
        source=source,
        cashflow_type=cashflow_type,
        date_from=date_from,
        date_to=date_to,
        search=search,
        import_batch_id=import_batch_id,
        uncategorised_only=uncategorised_only,
        limit=limit,
        offset=offset,
    )

    csv_content = build_transactions_csv(transactions)

    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={
            "Content-Disposition": 'attachment; filename="transactions-export.csv"',
        },
    )



@router.post("/commands/bulk-category")
def bulk_update_transaction_category(
    payload: BulkTransactionCategoryUpdate,
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return {"updated": service.bulk_update_category(payload, current_user=current_user)}


@router.get("/uncategorised", response_model=list[TransactionRead])
def list_uncategorised_transactions(
    direction: str | None = Query(default=None, pattern="^(in|out)$"),
    source: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.list_uncategorised_transactions(
        current_user=current_user,
        direction=direction,
        source=source,
        limit=limit,
    )


@router.post(
    "/commands/create-with-owed",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction_with_owed(
    command: TransactionCreateWithOwedCommand,
    service: FinancialCommandService = Depends(get_financial_command_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.create_transaction_with_owed(
        command,
        current_user=current_user,
    )


@router.post(
    "/{transaction_id}/commands/create-owed-split",
    response_model=ExistingTransactionOwedSplitRead,
    status_code=status.HTTP_201_CREATED,
)
def create_owed_split_for_transaction(
    transaction_id: int,
    command: ExistingTransactionOwedSplitCommand,
    service: FinancialCommandService = Depends(get_financial_command_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.create_owed_split_for_transaction(
        transaction_id,
        command,
        current_user=current_user,
    )


@router.get(
    "/{transaction_id}/deletion-preview",
    response_model=TransactionDeletionPreviewRead,
)
def preview_transaction_deletion(
    transaction_id: int,
    service: FinancialCommandService = Depends(
        get_financial_command_service
    ),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.preview_transaction_deletion(
        transaction_id,
        current_user=current_user,
    )


@router.post(
    "/{transaction_id}/commands/delete-linked-owed",
    response_model=TransactionLinkedOwedDeletionRead,
)
def delete_transaction_with_linked_owed(
    transaction_id: int,
    command: TransactionLinkedOwedDeletionCommand,
    service: FinancialCommandService = Depends(
        get_financial_command_service
    ),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.delete_transaction_with_linked_owed(
        transaction_id,
        command,
        current_user=current_user,
    )


@router.get("/{transaction_id}", response_model=TransactionRead)
def get_transaction(
    transaction_id: int,
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.get_transaction(transaction_id, current_user=current_user)


@router.patch("/{transaction_id}", response_model=TransactionRead)
def update_transaction(
    transaction_id: int,
    transaction_data: TransactionUpdate,
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.update_transaction(transaction_id, transaction_data, current_user=current_user)


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(
    transaction_id: int,
    service: TransactionService = Depends(get_transaction_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    service.delete_transaction(transaction_id, current_user=current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
