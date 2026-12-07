import { usePeriod } from '../hooks/usePeriod'
import './GlobalPeriodSelector.css'

/**
 * Month switcher for the pages that are about one month (Dashboard, Transactions).
 * It sits in the page header's actions; "Today" only shows once you have moved away from the current month.
 */
type GlobalPeriodSelectorProps = {
  selectedMonth?: string
  onSelectMonth?: (monthKey: string) => void
}

export function GlobalPeriodSelector({ selectedMonth, onSelectMonth }: GlobalPeriodSelectorProps = {}) {
  const period = usePeriod()
  const monthKey = selectedMonth || period.monthKey
  const toMonthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  const currentMonth = toMonthKey(new Date())

  function selectMonth(next: string) {
    period.setMonthKey(next)
    onSelectMonth?.(next)
  }

  function shiftMonth(offset: number) {
    if (!onSelectMonth) {
      period.shiftMonth(offset)
      return
    }
    const [year, month] = monthKey.split('-').map(Number)
    selectMonth(toMonthKey(new Date(year, month - 1 + offset, 1)))
  }

  return (
    <div className="period-switcher" role="group" aria-label="Month">
      <button type="button" className="period-switcher-step" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
        ‹
      </button>
      <input
        className="period-switcher-month"
        type="month"
        value={monthKey}
        onChange={(event) => event.target.value && selectMonth(event.target.value)}
        aria-label="Selected app period"
      />
      <button type="button" className="period-switcher-step" aria-label="Next month" onClick={() => shiftMonth(1)}>
        ›
      </button>
      {monthKey !== currentMonth && (
        <button type="button" className="period-switcher-today" onClick={() => onSelectMonth ? selectMonth(currentMonth) : period.resetToCurrentMonth()}>
          Today
        </button>
      )}
    </div>
  )
}
