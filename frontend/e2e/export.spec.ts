import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('explains export and recovery, and retries a failed JSON download', async ({ page, isMobile }) => {
  const theme = isMobile ? 'dark' : 'light'
  await page.emulateMedia({ colorScheme: theme })
  await page.route('**/api/export/json', route => route.fulfill({
    status: 503,
    json: { detail: 'Synthetic export failure' },
  }), { times: 1 })

  await page.goto(isMobile ? '/more' : '/settings')
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  const categories = page.getByRole('button', { name: /^Categories/ })
  await expect(categories).not.toContainText('/ Rules')
  await categories.click()
  await expect(page.getByRole('heading', { name: 'Categories', exact: true })).toBeVisible()

  await page.goBack()
  await page.getByRole('button', { name: /^Export/ }).click()
  await expect(page.getByRole('heading', { name: 'Export', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Personal data export' })).toContainText('owed items and repayments')
  await expect(page.getByRole('region', { name: 'Server recovery' })).toContainText('HomeServer database backups')

  const button = page.getByRole('button', { name: 'Download JSON export' })
  await button.click()
  await expect(page.getByRole('alert')).toHaveText('Could not prepare your JSON export. Try again in a moment.')
  await expect(button).toBeEnabled()

  const downloadPromise = page.waitForEvent('download')
  await button.click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^f-transactions-export-.*\.json$/)

  const payload = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(payload.tables).toMatchObject({
    transaction_categories: expect.any(Array),
    owed_payments: expect.any(Array),
    investment_events: expect.any(Array),
    user_preferences: expect.any(Array),
  })
  expect(payload.tables).not.toHaveProperty('market_prices')
  expect(payload.tables).not.toHaveProperty('import_previews')
  await expect(page.getByText(/Download started\. \d+ rows included\./)).toBeVisible()
})
