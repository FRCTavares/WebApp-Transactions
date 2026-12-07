import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { getInvestmentMonthlyChange } from '../api/investmentEvents'
import { listTransactions } from '../api/transactions'
import {
  getCategorySummary,
  getDashboardFollowups,
  getMonthlySummary,
  updateTripSavingsAllocation,
} from '../api/summary'
import type {
  CategorySummaryItem,
  CategorySummaryResponse,
  DashboardFollowups as FollowupTotals,
  InvestmentMonthlyChange,
  MonthlySummary,
  Transaction,
} from '../types/api'
import { formatMonthLabel } from '../utils/format'
import { isFullyOwedTransaction } from '../utils/dashboardTransactions'
import { getMonthDateRange, getTodayDate } from '../utils/transactionPageHelpers'
import { StatusMessage } from '../components/StatusMessage'
import { SpendingBreakdown } from '../components/dashboard/SpendingBreakdown'
import { DashboardFollowups } from '../components/dashboard/DashboardFollowups'
import { MonthlyCashflowPanel } from '../components/dashboard/MonthlyCashflowPanel'
import { RecentTransactionsList } from '../components/dashboard/RecentTransactionsList'
import { CategoryDetailPanel } from '../components/dashboard/CategoryDetailPanel'
import { Card, PageHeader, Skeleton } from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { MonthlyTrendPanel } from '../components/dashboard/MonthlyTrendPanel'
import { GlobalPeriodSelector } from '../components/GlobalPeriodSelector'
import { usePeriod } from '../hooks/usePeriod'

type CategoryRollup = {
  category: string
  count: number
  personalTotal: number
}

function toNumber(value: string) {
  return Number(value)
}

function buildCategoryRollups(items: CategorySummaryItem[]): CategoryRollup[] {
  const rollups = new Map<string, CategoryRollup>()

  for (const item of items) {
    const current = rollups.get(item.category) ?? {
      category: item.category,
      count: 0,
      personalTotal: 0,
    }

    current.count += item.count
    current.personalTotal += toNumber(item.personal_total)

    rollups.set(item.category, current)
  }

  return Array.from(rollups.values()).sort((first, second) => {
    const difference = second.personalTotal - first.personalTotal

    return difference !== 0
      ? difference
      : first.category.localeCompare(second.category)
  })
}

const stackedDashboard = '(max-width: 1000px)'

function subscribeToLayout(callback: () => void) {
  const media = window.matchMedia?.(stackedDashboard)
  media?.addEventListener('change', callback)
  return () => media?.removeEventListener('change', callback)
}

function isStackedDashboard() {
  return window.matchMedia?.(stackedDashboard)?.matches ?? false
}

export function DashboardPage() {
  const { year, month } = usePeriod()
  const stacked = useSyncExternalStore(subscribeToLayout, isStackedDashboard)
  const monthKey = `${year}-${String(month).padStart(2, '0')}`
  const periodRequest = useRef(0)
  const categoryRequest = useRef<AbortController | null>(null)
  const { accessToken, isAuthEnabled, isLoading: isAuthLoading } = useAuth()
  const [summary, setSummary] = useState<MonthlySummary | null>(null)
  const [investmentMonthlyChange, setInvestmentMonthlyChange] =
    useState<InvestmentMonthlyChange | null>(null)
  const [categories, setCategories] = useState<CategorySummaryResponse | null>(null)
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([])
  const [recentError, setRecentError] = useState<string | null>(null)
  const [followups, setFollowups] = useState<FollowupTotals | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [categoryTransactions, setCategoryTransactions] = useState<Transaction[]>([])
  const [categoryDetailsError, setCategoryDetailsError] = useState<string | null>(null)
  const [categoryDetailsLoading, setCategoryDetailsLoading] = useState(false)
  const [isDashboardLoading, setIsDashboardLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dataWarning, setDataWarning] = useState<string | null>(null)

  const sortedCategoryRollups = useMemo(
    () => buildCategoryRollups(categories?.items ?? []),
    [categories],
  )

  useEffect(() => {
    if (isAuthLoading || (isAuthEnabled && !accessToken)) {
      return
    }

    const request = ++periodRequest.current
    const timeoutId = window.setTimeout(() => {
      const { dateFrom, dateTo } = getMonthDateRange(monthKey)

      setError(null)
      setDataWarning(null)
      setSelectedCategory(null)
      setCategoryTransactions([])
      setSummary(null)
      setInvestmentMonthlyChange(null)
      setCategories(null)
      setCategoryError(null)
      setRecentTransactions([])
      setRecentError(null)
      setFollowups(null)
      setCategoryDetailsLoading(false)
      setCategoryDetailsError(null)
      setIsDashboardLoading(true)

      void Promise.allSettled([
        getMonthlySummary(year, month),
        getInvestmentMonthlyChange(year, month),
        getCategorySummary('out', year, month),
        listTransactions({
          direction: 'out',
          date_from: dateFrom,
          date_to: dateTo,
          limit: 500,
        }),
        getDashboardFollowups(year, month),
      ]).then(([
        summaryResult,
        investmentMonthlyChangeResult,
        categoryResult,
        recentTransactionsResult,
        followupsResult,
      ]) => {
        if (request !== periodRequest.current) return
        const requiredErrors: string[] = []

        if (summaryResult.status === 'fulfilled') {
          setSummary(summaryResult.value)
        } else {
          requiredErrors.push(
            summaryResult.reason instanceof Error
              ? summaryResult.reason.message
              : 'Failed to load monthly summary',
          )
        }

        if (investmentMonthlyChangeResult.status === 'fulfilled') {
          setInvestmentMonthlyChange(investmentMonthlyChangeResult.value)
        } else {
          setDataWarning(
            'Investment monthly change could not be loaded. Other dashboard data remains available.',
          )
        }

        if (categoryResult.status === 'fulfilled') {
          setCategories(categoryResult.value)
          setCategoryError(null)
        } else {
          const categoryMessage =
            categoryResult.reason instanceof Error
              ? categoryResult.reason.message
              : 'Failed to load category summary'

          setCategoryError(categoryMessage)
          requiredErrors.push(categoryMessage)
        }

        if (recentTransactionsResult.status === 'fulfilled') {
          setRecentTransactions(
            recentTransactionsResult.value
              .filter((transaction) => !isFullyOwedTransaction(transaction))
              .slice(0, 3),
          )
        } else {
          setRecentError('Recent spending couldn’t be loaded.')
        }

        if (followupsResult.status === 'fulfilled') setFollowups(followupsResult.value)

        if (requiredErrors.length > 0) {
          setError(requiredErrors.join(' '))
        }

        setIsDashboardLoading(false)
      })
    }, 0)

    return () => {
      window.clearTimeout(timeoutId)
      periodRequest.current += 1
      categoryRequest.current?.abort()
    }
  }, [accessToken, isAuthEnabled, isAuthLoading, year, month, monthKey])

  function handleCategoryClick(category: string) {
    categoryRequest.current?.abort()
    setCategoryDetailsError(null)
    if (selectedCategory === category) {
      setSelectedCategory(null)
      setCategoryTransactions([])
      setCategoryDetailsLoading(false)
      return
    }

    const { dateFrom, dateTo } = getMonthDateRange(monthKey)

    setSelectedCategory(category)
    setCategoryTransactions([])
    setCategoryDetailsLoading(true)
    const request = new AbortController()
    categoryRequest.current = request

    listTransactions({
      direction: 'out',
      cashflow_type: 'expense',
      ...(category === 'Uncategorised' ? { uncategorised_only: true } : { category }),
      date_from: dateFrom,
      date_to: dateTo,
      limit: 500,
    }, { signal: request.signal })
      .then((transactions: Transaction[]) => {
        if (!request.signal.aborted) setCategoryTransactions(transactions)
      })
      .catch((caughtError: unknown) => {
        if (request.signal.aborted) return
        setCategoryDetailsError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Failed to load category details',
        )
      })
      .finally(() => {
        if (!request.signal.aborted) setCategoryDetailsLoading(false)
      })
  }

  async function handleSaveTripSavings(amountEur: string | null) {
    const request = periodRequest.current
    await updateTripSavingsAllocation(year, month, amountEur)
    const refreshedSummary = await getMonthlySummary(year, month)
    if (request === periodRequest.current) setSummary(refreshedSummary)
  }

  const monthLabel = formatMonthLabel(monthKey, 'long')

  const detail = selectedCategory && (
    <CategoryDetailPanel
      key="category-detail"
      category={selectedCategory}
      transactions={categoryTransactions}
      isLoading={categoryDetailsLoading}
      error={categoryDetailsError}
      onClose={() => handleCategoryClick(selectedCategory)}
    />
  )
  const recent = <RecentTransactionsList key="recent" transactions={recentTransactions} error={recentError} />
  const trend = summary && (
    <MonthlyTrendPanel key={`trend-${monthKey}`} year={year} month={month} available={summary.available_net} />
  )

  return (
    <section className="app-page dashboard-page">
      <PageHeader
        title="Dashboard"
        actions={<GlobalPeriodSelector />}
      />

      <StatusMessage error={error} />

      {dataWarning && (
        <p className="status status-info" role="status">
          {dataWarning}
        </p>
      )}

      {isDashboardLoading && summary === null && (
        <>
          <p className="dashboard-loading-note" role="status" aria-live="polite">
            <strong>Preparing dashboard</strong>
            <span>The hosted backend may need a few seconds to wake up.</span>
          </p>

          {/* Skeletons stand at the real height of what replaces them, so
              nothing reflows when the data lands. */}
          <Card padding="md" aria-hidden="true">
            <Skeleton variant="text" width="30%" />
            <Skeleton variant="block" height="8rem" />
          </Card>

          <div className="dashboard-main-grid" aria-hidden="true">
            <Card padding="md">
              <Skeleton variant="text" width="40%" height="1.25rem" />
              <Skeleton variant="block" height="12rem" />
            </Card>
            <Card padding="md">
              <Skeleton variant="text" width="40%" height="1.25rem" />
              <Skeleton variant="block" height="12rem" />
            </Card>
          </div>
        </>
      )}

      {summary?.month === monthKey && (
        <div className="dashboard-layout">
          <div className="dashboard-top">
            <MonthlyCashflowPanel
              key={monthKey}
              summary={summary}
              monthLabel={monthLabel}
              investmentChange={investmentMonthlyChange}
              onSaveTripSavings={handleSaveTripSavings}
            />
            <DashboardFollowups totals={followups} showBalanceReminders={monthKey === getTodayDate().slice(0, 7)} />
          </div>

          <SpendingBreakdown
            key={`spending-${monthKey}`}
            items={sortedCategoryRollups}
            error={categoryError}
            selectedCategory={selectedCategory}
            onSelectCategory={handleCategoryClick}
          />

          {stacked ? [detail, recent, trend] : [trend, detail, recent]}
        </div>
      )}
    </section>
  )
}
