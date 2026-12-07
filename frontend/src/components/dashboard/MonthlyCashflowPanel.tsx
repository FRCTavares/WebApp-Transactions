import {
  useState,
  type FormEvent,
} from 'react'
import { ArrowRight } from 'lucide-react'
import { Button, Card } from '../ui'
import { formatMoney } from '../../utils/format'
import type { InvestmentMonthlyChange, MonthlySummary } from '../../types/api'
import '../../styles/monthly-cashflow.css'

type MonthlyCashflowPanelProps = {
  summary: MonthlySummary
  monthLabel: string
  investmentChange: InvestmentMonthlyChange | null
  onSaveTripSavings: (amountEur: string | null) => Promise<void>
}

function toneClass(amount: number) {
  if (amount > 0.005) return 'is-positive'
  if (amount < -0.005) return 'is-negative'
  return 'is-neutral'
}

function goalMessage(summary: MonthlySummary) {
  switch (summary.investment_goal_status) {
    case 'unavailable':
      return 'Cash flow unavailable'
    case 'reached':
      return 'Goal reached'
    case 'exceeded':
      return `Over by ${formatMoney(summary.investment_goal_over ?? '0.00')}`
    default:
      return `${formatMoney(summary.investment_goal_remaining ?? '0.00')} to go`
  }
}

function tripSavingsDetail(summary: MonthlySummary) {
  const goal = Number(summary.trip_savings_goal_eur)
  const actual = Number(summary.trip_savings_allocated_eur)
  const source =
    summary.trip_savings_allocation_source === 'default'
      ? 'normal default'
      : 'month override'

  if (summary.trip_savings_goal_status === 'exceeded') {
    return `Target ${formatMoney(goal.toFixed(2))} • ${source} • ${formatMoney(
      (actual - goal).toFixed(2),
    )} above target`
  }

  if (summary.trip_savings_goal_status === 'reached') {
    return `Target ${formatMoney(goal.toFixed(2))} • ${source} • target reached`
  }

  return `Target ${formatMoney(goal.toFixed(2))} • ${source} • ${formatMoney(
    Math.max(0, goal - actual).toFixed(2),
  )} below target`
}

export function MonthlyCashflowPanel({
  summary,
  monthLabel,
  investmentChange,
  onSaveTripSavings,
}: MonthlyCashflowPanelProps) {
  const moneyIn = Number(summary.money_in)
  const spent = Number(summary.personal_money_out)
  const invested =
    summary.net_invested_cash === null ? null : Number(summary.net_invested_cash)
  const tripSavings = Number(summary.trip_savings_allocated_eur)
  const availableNet =
    summary.available_net === null ? null : Number(summary.available_net)

  const [isEditingTripSavings, setIsEditingTripSavings] = useState(false)
  const [tripSavingsDraft, setTripSavingsDraft] = useState(
    summary.trip_savings_allocated_eur,
  )
  const [tripSavingsError, setTripSavingsError] = useState<string | null>(null)
  const [isSavingTripSavings, setIsSavingTripSavings] = useState(false)

  const stats = [
    { key: 'income', label: 'Income', amount: moneyIn },
    { key: 'spent', label: 'Spent', amount: -spent },
    { key: 'invested', label: 'Invested', amount: invested === null ? null : -invested },
    { key: 'trip', label: 'Trip savings', amount: -tripSavings },
  ]
  const isDeficit = availableNet !== null && availableNet < 0

  const goalTarget = Number(summary.investment_goal_eur)
  const goalProgress =
    invested === null || goalTarget <= 0
      ? 0
      : Math.max(0, Math.min(100, (invested / goalTarget) * 100))

  const perf =
    investmentChange?.unrealised_monthly_change == null
      ? null
      : Number(investmentChange.unrealised_monthly_change)

  async function handleTripSavingsSubmit(event: FormEvent) {
    event.preventDefault()

    const draftValue = Number(tripSavingsDraft)

    if (
      tripSavingsDraft.trim() === ''
      || !Number.isFinite(draftValue)
      || draftValue < 0
    ) {
      setTripSavingsError('Enter an amount of zero or more.')
      return
    }

    setIsSavingTripSavings(true)
    setTripSavingsError(null)

    try {
      await onSaveTripSavings(tripSavingsDraft)
      setIsEditingTripSavings(false)
    } catch (error) {
      setTripSavingsError(
        error instanceof Error ? error.message : 'Could not save trip savings.',
      )
    } finally {
      setIsSavingTripSavings(false)
    }
  }

  async function handleUseNormalDefault() {
    setIsSavingTripSavings(true)
    setTripSavingsError(null)

    try {
      await onSaveTripSavings(null)
      setIsEditingTripSavings(false)
    } catch (error) {
      setTripSavingsError(
        error instanceof Error ? error.message : 'Could not reset trip savings.',
      )
    } finally {
      setIsSavingTripSavings(false)
    }
  }

  return (
    <Card as="section" padding="md" className={`cashflow-panel${isDeficit ? ' is-deficit' : ''}`} aria-labelledby="dashboard-cashflow-heading">
      <div className="cashflow-headline">
        <h2 id="dashboard-cashflow-heading">Left this month</h2>
        <strong>{availableNet === null ? '—' : formatMoney(availableNet.toFixed(2))}</strong>
        <small>
          {availableNet === null ? 'Unavailable until investment cash flow is known.'
            : isDeficit ? 'Recorded outflows exceeded income'
            : 'Based on recorded income and outflows'}
        </small>
      </div>

      <dl className="cashflow-legend">
        {stats.map((stat) => (
          <div key={stat.key} className={`cashflow-stat is-${stat.key}`}>
            <dt><i className="cashflow-marker" aria-hidden="true" />{stat.label}</dt>
            <dd className={stat.amount ? 'has-amount' : undefined}>
              {stat.amount === null ? '—' : formatMoney((stat.amount || 0).toFixed(2))}
            </dd>
          </div>
        ))}
      </dl>

      <div className="cashflow-actions">
        <button
          type="button"
          className="dashboard-text-action"
          onClick={() => {
            if (!isEditingTripSavings) {
              setTripSavingsDraft(summary.trip_savings_allocated_eur)
              setTripSavingsError(null)
            }
            setIsEditingTripSavings(!isEditingTripSavings)
          }}
          aria-expanded={isEditingTripSavings}
          aria-controls={isEditingTripSavings ? 'dashboard-trip-form' : undefined}
        >
          {isEditingTripSavings ? 'Close trip savings' : 'Edit trip savings'}
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>

      {isEditingTripSavings && (
        <form id="dashboard-trip-form" className="cashflow-trip-form" onSubmit={handleTripSavingsSubmit}>
          <label>
            <span>Trip savings for {monthLabel}</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={tripSavingsDraft}
              onChange={(event) => {
                setTripSavingsDraft(event.target.value)
                setTripSavingsError(null)
              }}
              disabled={isSavingTripSavings}
            />
          </label>

          <div className="cashflow-trip-form-actions">
            <Button
              requiresOnline
              type="submit"
              size="sm"
              variant="primary"
              loading={isSavingTripSavings}
            >
              Save month
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSavingTripSavings}
              requiresOnline
              onClick={() => void handleUseNormalDefault()}
            >
              Use normal default
            </Button>
          </div>

          <p className="muted small">{tripSavingsDetail(summary)}</p>
          <p className="muted small">
            Zero explicitly records no trip savings for this month. “Use normal
            default” returns this month to its configured target.
          </p>

          {tripSavingsError && (
            <p className="status status-error" role="alert">
              {tripSavingsError}
            </p>
          )}
        </form>
      )}

      {summary.investment_reconciliation_status === 'partial' && (
        <small className="cashflow-warn" role="status">
          Some investment funding is not fully reconciled.
        </small>
      )}

      <details className="cashflow-details">
        <summary>Investment details</summary>
        <div className="cashflow-foot">
          <div className="cashflow-goal">
            <div className="cashflow-goal-head">
              <span>Investment goal</span>
              <strong>{goalMessage(summary)}</strong>
            </div>
            <div
              className="cashflow-goal-track"
              role="progressbar"
              aria-label="Monthly investment goal progress"
              aria-valuemin={0}
              aria-valuemax={goalTarget > 0 ? goalTarget : undefined}
              aria-valuenow={invested === null || goalTarget <= 0 ? undefined : Math.min(Math.max(0, invested), goalTarget)}
            >
              <span style={{ width: `${goalProgress}%` }} />
            </div>
            <small className="muted">
              {invested === null
                ? 'Invested amount is temporarily unavailable.'
                : `${formatMoney(invested.toFixed(2))} of ${formatMoney(summary.investment_goal_eur)}`}
            </small>
          </div>

          <div className={`cashflow-perf ${perf === null ? 'is-neutral' : toneClass(perf)}`}>
            <span>Investment performance</span>
            <strong>
              {perf === null
                ? '—'
                : `${perf >= 0 ? '+' : ''}${formatMoney(perf.toFixed(2))}`}
            </strong>
            <small>
              {investmentChange?.is_estimated ? 'Estimated ' : ''}
              unrealised market/FX — not part of cash flow
            </small>
          </div>
        </div>
      </details>
    </Card>
  )
}
