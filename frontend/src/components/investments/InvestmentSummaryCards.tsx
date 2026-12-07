import { formatDate, formatMoney } from '../../utils/format'
import type { getValuationCoverage } from '../../utils/investmentsPageUtils'

export type InvestmentCurrencyTotal = {
  currency: string
  amount: number
}

type InvestmentSummaryCardsProps = {
  eventCount: number
  depositCount: number
  marketBuyCount: number
  unmatchedDepositCount: number
  openPositionCount: number
  coverage: ReturnType<typeof getValuationCoverage>
  coverageUnavailable: boolean
  costTotals: InvestmentCurrencyTotal[]
  marketValueTotals: InvestmentCurrencyTotal[]
  unrealisedGainTotals: InvestmentCurrencyTotal[]
  realisedGainTotals: InvestmentCurrencyTotal[]
}

function formatCurrencyTotals(totals: InvestmentCurrencyTotal[]) {
  if (totals.length === 0) {
    return '-'
  }

  // A currency with nothing in it (US$0.00 beside a euro gain) is noise; show it only when everything is zero.
  const nonZero = totals.filter((total) => Number(total.amount) !== 0)
  const shown = nonZero.length > 0 ? nonZero : totals.slice(0, 1)

  return shown
    .map((total) => formatMoney(total.amount, total.currency))
    .join(' / ')
}

function getFirstMoneyValue(totals: InvestmentCurrencyTotal[]) {
  return totals[0] ?? null
}

function getGainClassName(value: number | null) {
  if (value === null) {
    return 'investment-gain-neutral'
  }

  if (value > 0) {
    return 'investment-gain-positive'
  }

  if (value < 0) {
    return 'investment-gain-negative'
  }

  return 'investment-gain-neutral'
}

export function InvestmentSummaryCards({
  eventCount,
  depositCount,
  marketBuyCount,
  unmatchedDepositCount,
  openPositionCount,
  coverage,
  coverageUnavailable,
  costTotals,
  marketValueTotals,
  unrealisedGainTotals,
  realisedGainTotals,
}: InvestmentSummaryCardsProps) {
  const primaryCostBasis = getFirstMoneyValue(costTotals)
  const primaryGain = getFirstMoneyValue(unrealisedGainTotals)
  const gainClassName = getGainClassName(primaryGain?.amount ?? null)
  const valueLabel = coverage.valued > 0 && coverage.valued < openPositionCount
    ? 'Partial market value' : 'Market value'
  const gainLabel = valueLabel === 'Partial market value' ? 'Partial unrealised gain' : 'Unrealised gain'
  const coverageNotes = [
    coverage.missingPrice > 0 ? `${coverage.missingPrice} missing a price` : null,
    coverage.missingFx > 0 ? `${coverage.missingFx} missing a conversion rate` : null,
    coverage.stale > 0 ? `${coverage.stale} price ${coverage.stale === 1 ? 'check' : 'checks'} at least 7 days old` : null,
    coverage.oldestCheck ? `Oldest price check ${formatDate(coverage.oldestCheck.slice(0, 10))}` : null,
  ].filter(Boolean)

  return (
    <section className="portfolio-snapshot investment-summary-card">
      <div className="portfolio-snapshot-header">
        <div>
          <h2>Portfolio</h2>
          {/* The open-position count lives here rather than in its own metric
              tile. The grid is four columns, so a fifth tile wrapped onto a
              row of its own and left most of that row empty - and the count
              is a scale figure like the others on this line, not a monetary
              measure like the four tiles below. */}
          <p className="muted small investment-summary-meta">
            {eventCount} events · {marketBuyCount} buys · {depositCount} deposits ·{' '}
            {unmatchedDepositCount} unmatched · {openPositionCount}{' '}
            {openPositionCount === 1 ? 'position' : 'positions'}
          </p>
        </div>
      </div>

      <p className="muted small investment-coverage" role="status">
        {coverageUnavailable ? 'Valuation coverage unavailable.'
          : openPositionCount === 0 ? 'No open holdings to value.'
            : [`${coverage.valued} of ${openPositionCount} positions valued`, ...coverageNotes].join(' · ')}
      </p>

      <div className="investment-summary-mobile-hero">
        <p className="muted small">{valueLabel}</p>
        <strong>
          {formatCurrencyTotals(marketValueTotals)}
        </strong>
        <span className={gainClassName}>
          {gainLabel} {formatCurrencyTotals(unrealisedGainTotals)}
        </span>
      </div>

      <div className="portfolio-metrics investment-summary-grid">
        <article className="investment-summary-market-value">
          <span>{valueLabel}</span>
          <strong>{formatCurrencyTotals(marketValueTotals)}</strong>
        </article>

        <article className="investment-summary-gain">
          <span>{gainLabel}</span>
          <strong className={gainClassName}>{formatCurrencyTotals(unrealisedGainTotals)}</strong>
        </article>

        <article>
          <span>Realised gain</span>
          <strong>{formatCurrencyTotals(realisedGainTotals)}</strong>
        </article>

        <article>
          <span>Cost basis</span>
          <strong>
            {primaryCostBasis
              ? formatMoney(String(primaryCostBasis.amount), primaryCostBasis.currency)
              : formatCurrencyTotals(costTotals)}
          </strong>
        </article>
      </div>
    </section>
  )
}
