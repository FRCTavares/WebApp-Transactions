import { Receipt } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '../ui'
import { formatDate, formatMoney } from '../../utils/format'
import {
  getCategoryLabel,
  getRecentTransactionAmount,
  getSecondaryReasonText,
} from '../../utils/dashboardTransactions'
import type { Transaction } from '../../types/api'

type RecentTransactionsListProps = {
  transactions: Transaction[]
  error: string | null
}

export function RecentTransactionsList({ transactions, error }: RecentTransactionsListProps) {
  return (
    <section className="dashboard-recent-panel" aria-labelledby="dashboard-recent-heading">
      <div className="dashboard-panel-header">
        <h2 id="dashboard-recent-heading">Recently recorded</h2>
        <Link className="dashboard-text-action" to="/transactions" aria-label="View all transactions">
          View all <span aria-hidden="true">→</span>
        </Link>
      </div>
      {error ? (
        <p className="dashboard-muted" role="status">Recent spending couldn’t be loaded.</p>
      ) : transactions.length === 0 ? (
        <EmptyState
          size="sm"
          icon={Receipt}
          title="No recent spending found for this month."
          description="Spending you record this month will appear here."
        />
      ) : (
        <div className="dashboard-recent-list">
          {transactions.map((transaction) => {
            const amount = getRecentTransactionAmount(transaction)
            const reason = getSecondaryReasonText(transaction)
            return (
              <article key={transaction.id} className="dashboard-recent-row">
                <div className="dashboard-recent-main">
                  <strong>{transaction.description}</strong>
                  <span className="dashboard-recent-meta">
                    {getCategoryLabel(transaction)} · {formatDate(transaction.date)}
                    {reason && ` · ${reason}`}
                  </span>
                </div>
                <strong className="dashboard-recent-amount">{formatMoney(amount.toFixed(2))}</strong>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
