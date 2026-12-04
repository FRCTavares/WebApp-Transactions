import { useEffect, useState } from 'react'
import { getMonthlySummary } from '../../api/summary'
import { usePeriod } from '../../hooks/usePeriod'
import { formatMoney, formatMoneyCompact, formatMonthLabel } from '../../utils/format'
import { Card } from '../ui'
import '../../styles/monthly-trend.css'

type TrendMonth = {
  year: number
  month: number
  key: string
  available: number | null
}

const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short' })
function monthsEndingAt(year: number, month: number) {
  return Array.from({ length: 5 }, (_, index) => {
    const date = new Date(year, month - 1 - (5 - index), 1)
    const y = date.getFullYear()
    const m = date.getMonth() + 1
    return { year: y, month: m, key: `${y}-${String(m).padStart(2, '0')}` }
  })
}

export function MonthlyTrendPanel({
  year, month, available,
}: {
  year: number
  month: number
  available: string | null
}) {
  const { setPeriod } = usePeriod()
  const [history, setHistory] = useState<TrendMonth[] | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all(
      monthsEndingAt(year, month).map(async (entry) => {
        if (entry.year < 2000) return { ...entry, available: null }
        try {
          const summary = await getMonthlySummary(entry.year, entry.month)
          return { ...entry, available: summary.available_net === null ? null : Number(summary.available_net) }
        } catch {
          return { ...entry, available: null }
        }
      }),
    ).then((loaded) => {
      if (!cancelled) setHistory(loaded)
    })
    return () => { cancelled = true }
  }, [year, month])

  const selectedKey = `${year}-${String(month).padStart(2, '0')}`
  const months = history && [
    ...history,
    { year, month, key: selectedKey, available: available === null ? null : Number(available) },
  ]
  const amounts = months?.map((entry) => entry.available ?? 0) ?? []
  const max = Math.max(0, ...amounts)
  const min = Math.min(0, ...amounts)
  const scale = Math.max(max, -min, 1)
  const plotHeight = (value: number) => `${Math.abs(value) / scale * 5.75}rem`
  const aboveHeight = `calc(1.5rem + ${plotHeight(max)})`
  const belowHeight = min < 0 ? `calc(1.5rem + ${plotHeight(min)})` : undefined

  return (
    <Card as="section" padding="md" className="monthly-trend" aria-labelledby="dashboard-trend-heading">
      <div className="dashboard-panel-header">
        <h2 id="dashboard-trend-heading">Left each month</h2>
        {history && (
          <span className="dashboard-muted">{formatMonthLabel(history[0].key)} – {formatMonthLabel(selectedKey)}</span>
        )}
      </div>
      {!months ? <p className="dashboard-muted" role="status">Loading monthly trend…</p> : (
        <>
          <div className="monthly-trend-plot">
            <span className="monthly-trend-zero" style={{ height: aboveHeight }} aria-hidden="true">€0</span>
            {months.map((entry) => {
              const selected = entry.key === selectedKey
              const value = entry.available
              const below = value !== null && value < 0
              const exact = value === null ? 'Amount unavailable' : formatMoney(value.toFixed(2))
              const label = value === null
                ? '—'
                : Math.abs(value) < 1000 && !Number.isInteger(value) ? exact : formatMoneyCompact(value)
              const caption = <span className="monthly-trend-value">{label}</span>
              const bar = value !== null && value !== 0 && (
                <span className="monthly-trend-bar" style={{ height: plotHeight(value) }} />
              )

              return (
                <button
                  key={entry.key}
                  type="button"
                  className={`monthly-trend-month${below ? ' is-deficit' : ''}`}
                  aria-pressed={selected}
                  aria-label={`${formatMonthLabel(entry.key, 'long')}, ${exact}`}
                  title={exact}
                  onClick={() => setPeriod(entry.year, entry.month)}
                  disabled={entry.year < 2000}
                >
                  <span className="monthly-trend-above" style={{ height: aboveHeight }}>
                    {!below && <>{caption}{bar}</>}
                  </span>
                  {belowHeight && (
                    <span className="monthly-trend-below" style={{ height: belowHeight }}>
                      {below && <>{bar}{caption}</>}
                    </span>
                  )}
                  <span className="monthly-trend-label">{shortMonth.format(new Date(entry.year, entry.month - 1, 1))}</span>
                </button>
              )
            })}
          </div>
          {months.some((entry) => entry.available === null) && (
            <p className="dashboard-muted">A dash means the amount is unavailable.</p>
          )}
        </>
      )}
    </Card>
  )
}
