import { useState } from 'react'
import { ChartPie, CircleAlert } from 'lucide-react'
import { Card, EmptyState } from '../ui'
import { formatMoney } from '../../utils/format'

type SpendingCategory = {
  category: string
  personalTotal: number
}

type SpendingBreakdownProps = {
  items: SpendingCategory[]
  error: string | null
  selectedCategory: string | null
  onSelectCategory: (category: string) => void
}

export function SpendingBreakdown({
  items,
  error,
  selectedCategory,
  onSelectCategory,
}: SpendingBreakdownProps) {
  const [expanded, setExpanded] = useState(false)
  const categories = items.filter((item) => item.personalTotal > 0)
  const total = categories.reduce((sum, item) => sum + item.personalTotal, 0)
  const canExpand = categories.length > 4
  const visible = canExpand && !expanded ? categories.slice(0, 3) : categories
  const other = total - visible.reduce((sum, item) => sum + item.personalTotal, 0)

  function measure(amount: number) {
    const share = amount / total
    return (
      <>
        <span className="dashboard-spending-measure">
          <span className="dashboard-muted">{`${Math.round(share * 100)}%`}</span>
          <strong>{formatMoney(amount.toFixed(2))}</strong>
        </span>
        <span className="dashboard-spending-track" aria-hidden="true">
          <span style={{ width: `${share * 100}%` }} />
        </span>
      </>
    )
  }

  return (
    <Card as="section" padding="md" className="dashboard-spending-panel" aria-labelledby="dashboard-spending-heading">
      <div className="dashboard-panel-header">
        <h2 id="dashboard-spending-heading">Spending breakdown</h2>
        {total > 0 && <strong className="dashboard-spending-total">{formatMoney(total.toFixed(2))}</strong>}
      </div>
      {error ? (
        <EmptyState size="sm" icon={CircleAlert} title="Spending breakdown unavailable" description={error} />
      ) : total === 0 ? (
        <EmptyState size="sm" icon={ChartPie} title="No personal spending found for this month." />
      ) : (
        <>
          <div className="dashboard-spending-list">
            {visible.map(({ category, personalTotal }) => (
              <button
                key={category}
                type="button"
                className="dashboard-spending-row"
                aria-expanded={selectedCategory === category}
                onClick={() => onSelectCategory(category)}
              >
                <span>{category}</span>
                {measure(personalTotal)}
              </button>
            ))}
            {canExpand && !expanded && (
              <button type="button" className="dashboard-spending-row" onClick={() => setExpanded(true)}>
                <span>Other categories</span>
                {measure(other)}
              </button>
            )}
          </div>
          {expanded && (
            <button type="button" className="dashboard-text-action" onClick={() => setExpanded(false)}>
              Show fewer categories
            </button>
          )}
        </>
      )}
    </Card>
  )
}
