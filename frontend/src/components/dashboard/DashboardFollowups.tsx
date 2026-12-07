import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { Card } from '../ui'
import type { DashboardFollowups as FollowupTotals } from '../../types/api'
import { formatMoney } from '../../utils/format'

export function DashboardFollowups({ totals }: { totals: FollowupTotals | null }) {
  const count = totals ? totals.uncategorised_in + totals.uncategorised_out : 0
  const outstanding = totals && Number(totals.outstanding_amount) > 0
  const reviewPath = totals?.uncategorised_out
    ? '/transactions?uncategorised=true'
    : '/transactions?direction=in&uncategorised=true'

  return (
    <Card as="section" padding="md" className="dashboard-followups" aria-labelledby="dashboard-followups-heading">
      <h2 id="dashboard-followups-heading">Follow-ups</h2>
      {!totals && <p className="dashboard-muted" role="status">Follow-ups couldn’t be loaded.</p>}
      {totals && count === 0 && !outstanding && (
        <p className="dashboard-muted">All caught up. No uncategorised transactions this month or outstanding balances.</p>
      )}
      {count > 0 && (
        <Link className="dashboard-followup is-review" to={reviewPath}>
          <div>
            <strong>Categorise {count} {count === 1 ? 'transaction' : 'transactions'}</strong>
            <small>This month</small>
          </div>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
      {outstanding && (
        <Link className="dashboard-followup" to="/owed">
          <div>
            <strong>{formatMoney(totals.outstanding_amount)} owed to you</strong>
            <small>All outstanding · {totals.outstanding_people} {totals.outstanding_people === 1 ? 'person' : 'people'}</small>
          </div>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
    </Card>
  )
}
