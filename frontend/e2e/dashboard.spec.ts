import { expect, test } from '@playwright/test'

test('authenticated user lands on the dashboard', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Left this month' })).toBeVisible()
})

test('trip savings exposes the selected-month allocation controls', async ({ page }) => {
  await page.goto('/dashboard')

  await expect(page.getByText('Trip savings', { exact: true })).toBeVisible()

  const editButton = page.getByRole('button', { name: 'Edit trip savings' })
  await expect(editButton).toBeVisible()
  await editButton.click()

  await expect(
    page.getByRole('spinbutton', { name: /Trip savings for/i }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Save month' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Use normal default' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      /Zero explicitly records no trip savings for this month/i,
    ),
  ).toBeVisible()
})

test('desktop sidebar navigation reaches the main screens', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop-only sidebar; see mobile bottom nav test below')
  await page.goto('/')

  await page.getByRole('button', { name: 'Transactions' }).first().click()
  await expect(page).toHaveURL(/\/transactions$/)

  await page.getByRole('button', { name: 'Owed' }).first().click()
  await expect(page).toHaveURL(/\/owed$/)
})

test('mobile bottom navigation reaches the main screens', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile-only bottom nav; see desktop sidebar test above')
  await page.goto('/')

  const bottomNav = page.getByRole('navigation', { name: 'Mobile navigation' })

  await bottomNav.getByRole('button', { name: 'Activity' }).click()
  await expect(page).toHaveURL(/\/transactions$/)

  await bottomNav.getByRole('button', { name: 'Owed' }).click()
  await expect(page).toHaveURL(/\/owed$/)
})

test('dashboard follow-ups open the monthly review and Owed pages', async ({ page, isMobile }) => {
  const name = `Uncategorised dashboard expense ${test.info().project.name}`
  await page.goto('/transactions')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Amount').fill('12.50')
  await page.getByLabel('Description').fill(name)
  await page.getByRole('button', { name: /^Save Money Out$/ }).click()
  await expect(page.getByText('Transaction created.')).toBeVisible()

  await page.goto('/dashboard')
  await page.getByRole('link', { name: /Categorise \d+ transactions?/ }).click()
  await expect(page.getByRole('heading', { name: 'Categorise transactions' })).toBeVisible()
  await expect(page.getByText(name, { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText(/E2E seed groceries/)).toHaveCount(0)

  if (isMobile) await page.locator('.transaction-mobile-card summary').filter({ hasText: name }).click()
  const editButton = isMobile
    ? page.locator('.transaction-mobile-card').filter({ hasText: name }).getByRole('button', { name: 'Edit', exact: true })
    : page.getByRole('button', { name: `Edit ${name}`, exact: true })
  await editButton.click()
  const edit = page.getByRole('dialog', { name: `Edit transaction ${name}` })
  await edit.getByPlaceholder('Category').fill('E2E Seed Groceries')
  await edit.getByRole('option', { name: /^E2E Seed Groceries \d+$/ }).click()
  await edit.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Transaction updated.')).toBeVisible()
  await expect(page.getByText(name)).toHaveCount(0)

  await page.getByRole('link', { name: 'Back to dashboard' }).click()
  await page.getByRole('link', { name: /owed to you/i }).click()
  await expect(page).toHaveURL(/\/owed$/)
})

test('updates a missing monthly balance from the Dashboard follow-up', async ({ page, isMobile }) => {
  const accountName = `Dashboard balance ${test.info().project.name} ${Date.now()}`
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' })
  await page.goto('/wealth')
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill(accountName)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Wealth account created.')).toBeVisible()

  await page.goto('/dashboard')
  const followup = page.getByRole('link', { name: `Update balance for ${accountName} No balance recorded this month` })
  await expect(followup).toBeVisible()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(followup).toHaveCount(0)
  await page.getByRole('button', { name: 'Today' }).click()
  await followup.click()
  await expect(page).toHaveURL(/\/wealth\?updateBalance=\d+$/)
  const balanceUpdateUrl = page.url()
  const form = page.getByRole('region', { name: 'Add wealth snapshot' })
  await expect(form.getByLabel('Account', { exact: true }).locator('option:checked')).toHaveText(`${accountName} (EUR)`)
  await form.getByLabel('Balance', { exact: true }).fill('275')
  await form.getByRole('button', { name: 'Create snapshot' }).click()
  await expect(page.getByText('Wealth snapshot created.')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('region', { name: 'Follow-ups' })).toBeVisible()
  await expect(followup).toHaveCount(0)

  await page.goto(balanceUpdateUrl)
  await expect(page.getByRole('region', { name: 'Edit wealth snapshot' })
    .getByLabel('Balance', { exact: true })).toHaveValue('275.00')
})
