import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from './ui'
import { getTransactionCategoryOptions } from '../constants/categories'
import type {
  CashflowType,
  TransactionCategory,
} from '../types/api'
import { CategorySelect } from './CategorySelect'

export type TransactionFilterState = {
  search: string
  category: string
  source: string
  cashflowType: CashflowType | ''
  month: string
  dateFrom: string
  dateTo: string
  showFullyOwed: boolean
}

const sourceOptions = [
  { value: '', label: 'All sources' },
  { value: 'manual', label: 'Manual' },
  { value: 'revolut', label: 'Revolut' },
  { value: 'activobank', label: 'ActivoBank' },
  { value: 'trading212', label: 'Trading 212' },
]

const cashflowTypeOptions = [
  { value: '', label: 'All types' },
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expense' },
  { value: 'transfer', label: 'Transfer' },
]

type TransactionFiltersProps = {
  direction: 'in' | 'out'
  isBatchReview?: boolean
  onlyUncategorised?: boolean
  filters: TransactionFilterState
  categoryOptions: TransactionCategory[]
  onChange: (field: keyof TransactionFilterState, value: string | boolean) => void
  onClear: () => void
  onExitScope?: () => void
}

export function TransactionFilters({
  direction,
  isBatchReview = false,
  onlyUncategorised = false,
  filters,
  categoryOptions,
  onChange,
  onClear,
  onExitScope,
}: TransactionFiltersProps) {
  const [isMobileOpen, setIsMobileOpen] = useState(false)
  const chips: { field: keyof TransactionFilterState; label: string }[] = []
  if (filters.search) chips.push({ field: 'search', label: `Search: ${filters.search}` })
  if (filters.category && !onlyUncategorised) chips.push({ field: 'category', label: filters.category })
  if (filters.source) chips.push({ field: 'source', label: sourceOptions.find(option => option.value === filters.source)?.label ?? filters.source })
  if (filters.cashflowType) chips.push({ field: 'cashflowType', label: cashflowTypeOptions.find(option => option.value === filters.cashflowType)?.label ?? filters.cashflowType })
  if (filters.month) chips.push({ field: 'month', label: filters.month })
  if (filters.dateFrom) chips.push({ field: 'dateFrom', label: `From ${filters.dateFrom}` })
  if (filters.dateTo) chips.push({ field: 'dateTo', label: `To ${filters.dateTo}` })
  if (filters.showFullyOwed && !isBatchReview) chips.push({ field: 'showFullyOwed', label: direction === 'in' ? 'Fully allocated repayments' : 'Fully owed' })
  const scope = isBatchReview ? 'Import batch' : onlyUncategorised ? 'Uncategorised this month' : null
  const activeFilterCount = chips.length

  return (
    <section
      className={`transaction-filter-card ${isMobileOpen ? 'transaction-filter-card-open' : ''}`}
      aria-label="Transaction filters"
    >
      <div className="transaction-filter-mobile-header">
        <div>
          <strong>Filters</strong>
          <span>
            {activeFilterCount > 0 ? `${activeFilterCount} active` : isBatchReview ? 'All batch dates' : 'Current month'}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={isMobileOpen}
          onClick={() => setIsMobileOpen((isOpen) => !isOpen)}
        >
          {isMobileOpen ? 'Hide' : 'Show'}
        </Button>
      </div>

      {(scope || chips.length > 0) && (
        <div className="transaction-filter-chips" aria-label="Active filters">
          {scope && (
            <Button type="button" size="sm" iconRight={X} aria-label={`Remove filter: ${scope}`} onClick={onExitScope}>
              {scope}
            </Button>
          )}
          {chips.map(({ field, label }) => (
            <Button key={field} type="button" size="sm" iconRight={X} aria-label={`Remove filter: ${label}`}
              onClick={() => onChange(field, field === 'showFullyOwed' ? false : '')}>
              {label}
            </Button>
          ))}
        </div>
      )}

      <div className="transaction-filter-body">
        <div className="transaction-filter-main">
        <label className="transaction-search-field">
          <span>Search</span>
          <input
            value={filters.search}
            onChange={(event) => onChange('search', event.target.value)}
            placeholder={direction === "in" ? "Search income..." : "Search expenses..."}
          />
        </label>

        {!onlyUncategorised && <CategorySelect
          label="Category"
          value={filters.category}
          onChange={(value) => onChange('category', value)}
          options={getTransactionCategoryOptions(
            direction,
            filters.cashflowType || (direction === 'in' ? 'income' : 'expense'),
            categoryOptions,
            filters.category,
          )}
          placeholder="All categories"
          allowCreate={false}
        />}

        <label>
          Source
          <select
            value={filters.source}
            onChange={(event) => onChange('source', event.target.value)}
          >
            {sourceOptions.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label>
          Type
          <select
            value={filters.cashflowType}
            onChange={(event) => onChange('cashflowType', event.target.value)}
          >
            {cashflowTypeOptions.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="transaction-filter-footer">
        <details className="transaction-advanced-filters">
          <summary>More filters</summary>

          <div className="transaction-filter-dates">
            <label>
              Date from
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(event) => onChange('dateFrom', event.target.value)}
              />
            </label>

            <label>
              Date to
              <input
                type="date"
                value={filters.dateTo}
                onChange={(event) => onChange('dateTo', event.target.value)}
              />
            </label>
          </div>
        </details>

        <div className="transaction-filter-actions">
          {!isBatchReview && <label className="transaction-filter-checkbox">
            <input
              type="checkbox"
              checked={filters.showFullyOwed}
              onChange={(event) => onChange('showFullyOwed', event.target.checked)}
            />
            <span>{direction === "in" ? "Show fully allocated repayments" : "Show fully owed"}</span>
          </label>}

          {activeFilterCount > 0 && (
            <span className="transaction-filter-count">
              {activeFilterCount} active
            </span>
          )}

          {activeFilterCount > 0 && (
            <Button type="button" size="sm" onClick={onClear}>
              Clear
            </Button>
          )}
        </div>
      </div>
      </div>
    </section>
  )
}
