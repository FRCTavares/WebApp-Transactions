import { expect, test } from '@playwright/test'

test('reviews a Trading 212 import, shared expense and repayment across two months', async ({ page, isMobile }, testInfo) => {
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' })
  // Isolate dates across browser projects sharing the seeded backend.
  const year = 2000 + 5 * ['chromium', 'mobile-chromium', 'firefox', 'webkit', 'mobile-webkit'].indexOf(testInfo.project.name) + testInfo.retry
  const june = `${year}-06`
  const july = `${year}-07`
  const marker = `${testInfo.project.name}-${Date.now()}`
  const statement = `monthly-review-${marker}.csv`
  const description = `Shared lunch ${marker}`
  const person = `Review payer ${marker}`

  await page.goto('/import')
  await page.getByRole('radio', { name: /Trading 212/ }).check()
  await page.getByLabel('File').setInputFiles({
    name: statement,
    mimeType: 'text/csv',
    buffer: Buffer.from([
      'Action,Time (UTC),Notes,ID,Total,Currency (Total),Name,Ticker,ISIN,No. of shares,Price / share',
      `Market buy,${june}-10 12:00:00,,buy1-${marker},80,EUR,Sample ETF,TEST,IE00B5BMR087,2,40`,
      `Market buy,${july}-10 12:00:00,,buy2-${marker},45,EUR,Sample ETF,TEST,IE00B5BMR087,1,45`,
      `Unsupported broker action,${july}-11 12:00:00,,invalid-${marker},5,EUR,,,,,`,
    ].join('\n')),
  })
  await page.getByRole('button', { name: 'Preview file' }).click()
  await expect(page.getByRole('heading', { name: 'Review Trading 212' })).toBeVisible()
  await expect(page.getByText('Invalid rows (1)', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Confirm reviewed rows').check()
  await page.getByRole('button', { name: 'Import 2 rows' }).click()
  await expect(page.getByText('Import complete')).toBeVisible()

  await page.goto(`/transactions?month=${june}`)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const form = page.locator('.manual-form')
  await form.getByLabel('Amount', { exact: true }).fill('60')
  await form.getByLabel('Description').fill(description)
  await form.getByLabel('Date', { exact: true }).fill(`${june}-12`)
  await form.getByRole('checkbox', { name: /Someone owes me/ }).check()
  await form.getByLabel('Person', { exact: true }).fill(person)
  await form.locator('.transaction-create-owed-row').getByLabel('Amount').fill('40')
  await form.getByRole('button', { name: 'Save Money Out' }).click()
  await expect(page.getByText('Transaction created with 1 owed split.')).toBeVisible()
  if (isMobile) await page.locator('.transaction-mobile-card summary').filter({ hasText: description }).click()
  const edit = isMobile
    ? page.locator('.transaction-mobile-card').filter({ hasText: description }).getByRole('button', { name: 'Edit', exact: true })
    : page.getByRole('button', { name: `Edit ${description}`, exact: true })
  await edit.click()
  const editor = page.getByRole('dialog', { name: `Edit transaction ${description}` })
  await editor.getByPlaceholder('Category').fill('E2E Seed Groceries')
  await editor.getByRole('option', { name: /^E2E Seed Groceries \d+$/ }).click()
  await editor.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Transaction updated.')).toBeVisible()

  await page.goto('/owed')
  const personCard = page.locator('.owed-person-card').filter({ hasText: person })
  await expect(page.getByText(person, { exact: true }).filter({ visible: true }).first()).toBeVisible()
  const recordPayment = page.getByRole('button', {
    name: isMobile ? `Record payment from ${person}` : 'Record Payment',
    exact: true,
  })
  await recordPayment.click()
  const payment = page.getByRole('dialog', { name: 'Record payment' })
  if (!isMobile) await payment.getByLabel('Who paid you?').selectOption({ label: person })
  await payment.getByLabel('Amount received').fill('15')
  await payment.getByLabel('Payment date').fill(`${july}-12`)
  await expect(payment.getByText('Balance after payment €25.00')).toBeVisible()
  await payment.getByRole('button', { name: 'Record payment', exact: true }).click()
  await expect(page.getByText('Payment recorded.')).toBeVisible()
  await expect(personCard.locator('.owed-person-card-header > strong')).toHaveText('€25.00')

  await page.goto('/dashboard')
  const cashflow = page.getByRole('region', { name: 'Left this month' })
  const invested = cashflow.locator('.cashflow-stat.is-invested dd')
  const spent = cashflow.locator('.cashflow-stat.is-spent dd')
  const income = cashflow.locator('.cashflow-stat.is-income dd')
  await page.getByLabel('Selected app period').fill(june)
  await expect(invested).toHaveText('-€80.00')
  await expect(spent).toHaveText('-€20.00')
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByLabel('Selected app period')).toHaveValue(july)
  await expect(invested).toHaveText('-€45.00')
  await expect(income).toHaveText('€0.00')

  await page.goto('/import')
  await page.getByRole('link', { name: 'History' }).click()
  await page.getByRole('row').filter({ hasText: statement }).getByRole('button', { name: 'Rollback' }).click()
  const rollback = page.getByRole('dialog', { name: 'Roll back this import?' })
  await expect(rollback.locator('dl div').filter({ hasText: 'Investment events' }).locator('dd')).toHaveText('2')
  await rollback.getByRole('button', { name: 'Roll back import' }).click()
  await expect(page.getByText(/Import batch \d+ rolled back/)).toBeVisible()
  await page.goto('/dashboard')
  await expect(invested).toHaveText('€0.00')
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(invested).toHaveText('€0.00')
  await expect(spent).toHaveText('-€20.00')
})
