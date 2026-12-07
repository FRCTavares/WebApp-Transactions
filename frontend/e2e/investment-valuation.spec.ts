import { expect, test, type Page } from '@playwright/test'
import type { InvestmentPosition } from '../src/types/api'

test.use({ serviceWorkers: 'block' })

const pricedPosition: InvestmentPosition = {
  source: 'trading212',
  account: 'Invest',
  instrument_name: 'Sample Equity',
  ticker: 'SAMPLE',
  isin: null,
  quantity: '2',
  costs: [{ currency: 'EUR', total_cost: '100', average_price: '50' }],
  market_price: '75',
  market_price_currency: 'EUR',
  market_price_source: 'sample',
  market_price_fetched_at: '2025-01-01T10:00:00Z',
  market_value: '150',
  market_value_currency: 'EUR',
  market_fx_rate_to_eur: '1',
  market_fx_rate_source: 'identity',
  unrealised_gain: '50',
  unrealised_gain_percent: '50',
}

const unvaluedPosition = {
  ...pricedPosition,
  market_value: null,
  market_value_currency: null,
  market_fx_rate_to_eur: null,
  market_fx_rate_source: null,
  unrealised_gain: null,
  unrealised_gain_percent: null,
}

async function mockInvestments(page: Page, positions: InvestmentPosition[], pendingFx: boolean) {
  await page.route(url => url.pathname === '/api/investment-events', route => route.fulfill({
    json: pendingFx ? [{ event_type: 'market_buy', currency: 'USD', fx_rate_source: 'pending', fx_rate_to_eur: null }] : [],
  }))
  await page.route('**/api/investment-events/positions', route => route.fulfill({ json: positions }))
  await page.route('**/api/investment-events/realised-gains', route => route.fulfill({ json: [] }))
  await page.route('**/api/investment-events/monthly-series?*', route => route.fulfill({
    json: positions.length ? [
      { month: '2025-01', allocated_eur: '100', market_value_eur: '130', gain_eur: '30', is_estimated: true },
      { month: '2025-02', allocated_eur: '100', market_value_eur: null, gain_eur: null, is_estimated: false },
    ] : [],
  }))
}

for (const theme of ['light', 'dark']) {
  test(`explains partial investment valuation and refresh failure in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(preference => {
      localStorage.setItem('finance-theme-preference', preference)
    }, theme)
    await mockInvestments(page, [
      pricedPosition,
      { ...unvaluedPosition, ticker: 'FOREIGN', market_price_currency: 'USD' },
      { ...unvaluedPosition, ticker: 'NOQUOTE', market_price: null, market_price_fetched_at: null },
    ], true)
    await page.route('**/api/market-prices/fetch/latest', route => (
      route.request().postDataJSON().ticker === 'SAMPLE'
        ? route.fulfill({ json: {} })
        : route.fulfill({ status: 502, json: { detail: 'Sample quote failure' } })
    ))

    await page.goto('/investments')
    await expect(page.getByText('Partial market value', { exact: true }).filter({ visible: true })).toBeVisible()
    await expect(page.getByText(/1 of 3 positions valued/)).toContainText(
      '1 missing a price · 1 missing a conversion rate · 2 price checks at least 7 days old',
    )
    const foreignHolding = page.getByRole('article').filter({ hasText: 'FOREIGN' })
    await expect(foreignHolding.getByText('Missing conversion rate', { exact: true })).toBeVisible()
    await expect(foreignHolding.getByText('Unavailable', { exact: true })).toBeVisible()
    await expect(page.getByText('Latest recorded estimate')).toBeVisible()
    await expect(page.getByText('January 2025', { exact: true }).filter({ visible: true }).first()).toBeVisible()

    await page.getByText('Data maintenance', { exact: true }).click()
    await expect(page.getByText('1 investment event needs a conversion rate.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resolve FX' })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Backfill prices' })).toBeEnabled()
    const refresh = page.getByRole('button', { name: 'Refresh prices' })
    await refresh.click()
    await expect(refresh).toBeEnabled()
    await expect(page.getByRole('alert')).toContainText('Updated 1 of 3 market prices.')
  })
}

test('explains unavailable investment actions for an empty portfolio', async ({ page }) => {
  await mockInvestments(page, [], false)
  await page.goto('/investments')

  await expect(page.getByText('No open holdings to value.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh prices' })).toBeDisabled()
  await page.getByText('Data maintenance', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Resolve FX' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Backfill prices' })).toBeDisabled()
  await expect(page.getByText('No pending FX rates.')).toBeVisible()
})
