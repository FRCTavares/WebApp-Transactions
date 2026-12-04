import { expect, test } from '@playwright/test'

for (const theme of ['light', 'dark'] as const) {
  test(`records a partial repayment from a mobile Owed card in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/owed')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    const person = `Sample payer ${Date.now()}`
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByLabel('Person owing').fill(person)
    await page.getByLabel('Description', { exact: true }).fill('Sample shared lunch')
    await page.getByLabel('Total amount').fill('40')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Owed item created.')).toBeVisible()

    await page.getByRole('button', { name: `Record payment from ${person}` }).click()
    const dialog = page.getByRole('dialog', { name: 'Record payment' })
    await expect(dialog.getByLabel('Who paid you?')).toHaveValue(person)
    await dialog.getByLabel('Amount received').fill('15')
    await expect(dialog.getByText('Balance after payment €25.00')).toBeVisible()

    const fits = await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)
    expect(fits).toBe(true)

    await dialog.getByRole('button', { name: 'Record payment', exact: true }).click()
    await expect(page.getByText('Payment recorded.')).toBeVisible()

    const card = page.locator('.owed-person-card').filter({ has: page.getByRole('heading', { name: person }) })
    await expect(card.locator('.owed-person-card-header > strong')).toHaveText('€25.00')
  })
}
