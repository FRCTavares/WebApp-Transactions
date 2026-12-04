from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.current_user import CurrentUser, get_current_user
from app.database import get_db
from app.repositories.investment_event_repository import (
    InvestmentEventRepository,
)
from app.repositories.summary_repository import SummaryRepository
from app.repositories.transaction_repository import TransactionRepository
from app.repositories.trip_savings_repository import TripSavingsRepository
from app.schemas.summary import CategorySummaryResponse, DashboardFollowups, MonthlySummary
from app.schemas.trip_savings import (
    TripSavingsAllocationRead,
    TripSavingsAllocationUpdate,
)
from app.services.investment_cashflow_service import (
    InvestmentCashflowService,
)
from app.services.summary_service import SummaryService
from app.services.trip_savings_service import TripSavingsService


router = APIRouter(prefix="/api/summary", tags=["summary"])


def get_summary_service(db: Session = Depends(get_db)) -> SummaryService:
    summary_repository = SummaryRepository(db)
    transaction_repository = TransactionRepository(db)
    investment_cashflow_service = InvestmentCashflowService(
        InvestmentEventRepository(db),
        transaction_repository,
    )

    return SummaryService(
        repository=summary_repository,
        transaction_repository=transaction_repository,
        investment_cashflow_service=investment_cashflow_service,
        trip_savings_service=TripSavingsService(
            db,
            TripSavingsRepository(db),
        ),
    )


def get_trip_savings_service(
    db: Session = Depends(get_db),
) -> TripSavingsService:
    return TripSavingsService(
        db,
        TripSavingsRepository(db),
    )


@router.get("", response_model=MonthlySummary)
def get_monthly_summary(
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    service: SummaryService = Depends(get_summary_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.get_monthly_summary(
        year=year,
        month=month,
        current_user=current_user,
    )


@router.put(
    "/trip-savings",
    response_model=TripSavingsAllocationRead,
)
def update_trip_savings(
    payload: TripSavingsAllocationUpdate,
    year: int = Query(ge=2000, le=2100),
    month: int = Query(ge=1, le=12),
    service: TripSavingsService = Depends(get_trip_savings_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.set_month(
        user_id=current_user.id,
        month=f"{year:04d}-{month:02d}",
        amount_eur=payload.amount_eur,
    )


@router.get("/categories", response_model=CategorySummaryResponse)
def get_category_summary(
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    direction: str | None = Query(default=None, pattern="^(in|out)$"),
    cashflow_type: str | None = Query(
        default=None,
        pattern="^(income|expense|transfer)$",
    ),
    service: SummaryService = Depends(get_summary_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.get_category_summary(
        year=year,
        month=month,
        direction=direction,
        cashflow_type=cashflow_type,
        current_user=current_user,
    )


@router.get("/followups", response_model=DashboardFollowups)
def get_dashboard_followups(
    year: int = Query(ge=2000, le=2100),
    month: int = Query(ge=1, le=12),
    service: SummaryService = Depends(get_summary_service),
    current_user: CurrentUser = Depends(get_current_user),
):
    return service.get_dashboard_followups(year, month, current_user=current_user)
