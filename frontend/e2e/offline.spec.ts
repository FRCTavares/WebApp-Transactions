import { expect, test } from '@playwright/test'

test.beforeEach(({ browserName }) => {
  // Playwright WebKit can fail to navigate with setOffline applied. See docs/browser-support.md.
  test.skip(browserName === 'webkit', 'Playwright WebKit offline driver limitation')
})

test('shows cached data with its original timestamp and identifies a screen with no cache', async ({ page, context, isMobile }) => {
  await page.goto('/dashboard')
  await page.evaluate(() => navigator.serviceWorker.ready)
  const summaryResponse = page.waitForResponse(response => response.url().includes('/api/summary?') && response.ok())
  await page.reload()
  await summaryResponse
  const cashflow = page.getByRole('region', { name: 'Left this month' })
  await expect(cashflow).toBeVisible()

  const disconnectedAt = Date.now()
  await context.setOffline(true)
  await page.reload()
  const notice = page.locator('.offline-notice')
  await expect(notice).toContainText(/offline|out of date|unreachable/i)
  await expect(notice).toContainText('Showing previously loaded data')
  await expect(notice.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/)
  const cachedAt = await notice.locator('time').getAttribute('datetime')
  expect(Date.parse(cachedAt ?? '')).toBeLessThanOrEqual(disconnectedAt)
  await expect(cashflow).toBeVisible()

  if (isMobile) {
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'More' }).click()
  }
  await page.getByRole('button', { name: /^Investments/ }).filter({ visible: true }).click()
  await expect(notice).toContainText('This screen needs a connection to load its data.')
  await expect(notice.locator('time')).toHaveCount(0)

  await context.setOffline(false)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Holdings' })).toBeVisible()
  await expect(notice).toBeHidden()
})

test('preserves transaction drafts and re-enables save and upload on reconnect', async ({ page, context }) => {
  await page.goto('/transactions?month=2031-04')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const form = page.locator('.manual-form')
  const description = form.getByLabel('Description')
  const save = form.getByRole('button', { name: /^Save Money Out$/ })
  await description.fill('Unsaved offline draft')
  await form.getByLabel('Amount', { exact: true }).fill('5')
  await form.getByLabel('Date', { exact: true }).fill('2031-04-04')
  await context.setOffline(true)
  await expect(save).toBeDisabled()
  await expect(description).toHaveValue('Unsaved offline draft')
  await context.setOffline(false)
  await expect(save).toBeEnabled()
  await expect(description).toHaveValue('Unsaved offline draft')

  await save.click()
  await expect(page.getByText('Transaction created.')).toBeVisible()

  await page.goto('/import')
  await page.getByLabel('File').setInputFiles({
    name: 'offline-statement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Completed Date,Description,Amount,Currency\n2031-04-04 10:00:00,Sample,-5.00,EUR'),
  })
  const preview = page.getByRole('button', { name: 'Preview file' })
  await expect(preview).toBeEnabled()
  await context.setOffline(true)
  await expect(preview).toBeDisabled()
  await expect(page.getByText('offline-statement.csv', { exact: true })).toBeVisible()
  await context.setOffline(false)
  await expect(preview).toBeEnabled()
  await preview.click()
  await expect(page.getByRole('heading', { name: 'Review statement' })).toBeVisible()
})

test.describe('Vault server availability', () => {
  test.use({ serviceWorkers: 'block' })

  test('re-enables draft save when the Vault server recovers', async ({ page }) => {
    // Mock the server outage deterministically. This case does not use a cached response.
    let serverReady = false
    await page.route('**/api/ready', route => route.fulfill({
      status: serverReady ? 200 : 503,
      json: { status: serverReady ? 'ok' : 'unavailable' },
    }))
    await page.route(url => url.pathname === '/api/transactions', async route => {
      if (serverReady || route.request().method() !== 'GET') await route.continue()
      else await route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    })

    await page.goto('/transactions?month=2031-04')
    await expect(page.getByText('Vault is unreachable', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    const form = page.locator('.manual-form')
    const description = form.getByLabel('Description')
    await description.fill('Draft during server outage')
    const save = form.getByRole('button', { name: /^Save Money Out$/ })
    await expect(save).toBeDisabled()
    serverReady = true
    await expect(save).toBeEnabled({ timeout: 10_000 })
    await expect(description).toHaveValue('Draft during server outage')
  })
})
