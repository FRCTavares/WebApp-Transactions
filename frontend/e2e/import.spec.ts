import { expect, test } from '@playwright/test'

test('reviews a committed Revolut batch across months and reloads', async ({ page }) => {
  const marker = Date.now()
  const originalCoffee = `CARD SHOP ${marker}`
  const coffee = `Sample coffee ${marker}`
  const groceries = `Sample groceries ${marker}`
  const salary = `Sample salary ${marker}`
  const priorRow = `2026-05-09 10:00:00,Previously imported ${marker},-6.00,EUR`

  await page.goto('/import')

  async function preview(name: string, rows: string[]) {
    await page.getByLabel('File').setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from(['Completed Date,Description,Amount,Currency', ...rows].join('\n')),
    })
    await page.getByRole('button', { name: 'Preview file' }).click()
    await expect(page.getByRole('heading', { name: 'Review statement' })).toBeVisible()
  }

  async function commit(count: number) {
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Confirm reviewed rows').check()
    const commitButton = page.getByRole('button', { name: `Import ${count} ${count === 1 ? 'row' : 'rows'}` })
    await expect(commitButton).toBeEnabled()
    await commitButton.click()
    await expect(page.getByText('Import complete')).toBeVisible()
  }

  await preview('previous.csv', [priorRow])
  await commit(1)
  await page.getByRole('button', { name: 'Import another file' }).click()
  await preview('review.csv', [
    priorRow,
    `2026-05-28 10:00:00,${originalCoffee},-4.00,EUR`,
    `2026-06-02 10:00:00,${groceries},-19.00,EUR`,
    `2026-06-03 10:00:00,${salary},1000.00,EUR`,
  ])
  await expect(page.getByText('Skipped (1)')).toBeVisible()
  await page.getByRole('button', { name: `Edit ${originalCoffee}` }).click()
  await page.getByLabel('Description', { exact: true }).fill(coffee)
  await page.getByRole('button', { name: 'Add person' }).click()
  await page.getByLabel('Person 1').fill('Ana Sample')
  await page.getByLabel('Amount owed 1').fill('2.00')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('button', { name: `Edit ${coffee}` }).getByText('Ana Sample owes €2.00')).toBeVisible()
  await commit(3)
  await page.getByRole('link', { name: 'Review in Activity' }).click()

  await expect(page).toHaveURL(/\/transactions\?batch=\d+$/)
  await expect(page.getByRole('heading', { name: 'Review imported transactions' })).toBeVisible()
  await expect(page.getByText(coffee, { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText(groceries, { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText(`Previously imported ${marker}`, { exact: true })).toHaveCount(0)

  await page.getByRole('radio', { name: 'Money In' }).click()
  await expect(page.getByText(salary, { exact: true }).filter({ visible: true })).toBeVisible()
  await page.reload()
  await expect(page).toHaveURL(/\/transactions\?(?:batch=\d+&direction=in|direction=in&batch=\d+)$/)
  await expect(page.getByText(salary, { exact: true }).filter({ visible: true })).toBeVisible()

  const reviewUrl = page.url()
  const category = `Sample purchases ${marker}`
  await page.goto('/categories')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(category)
  await page.getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByText(category, { exact: true })).toBeVisible()
  await page.goto(reviewUrl)
  await page.getByRole('radio', { name: 'Money Out' }).click()
  await page.getByRole('checkbox', { name: 'Uncategorised only' }).click()
  await expect(page.getByRole('checkbox', { name: 'Uncategorised only' })).toBeChecked()
  await page.getByRole('checkbox', { name: `Select ${coffee}` }).check()
  await page.getByRole('checkbox', { name: `Select ${groceries}` }).check()
  await page.getByLabel('Category for selected transactions').selectOption({ label: category })
  await page.getByRole('button', { name: 'Apply category' }).click()
  await expect(page.getByText('Category updated for 2 transactions.')).toBeVisible()
  await expect(page.getByText(coffee, { exact: true })).toHaveCount(0)

  await page.getByRole('link', { name: 'Back to import history' }).click()
  const batch = page.getByRole('row').filter({ hasText: 'review.csv' })
  await batch.getByRole('button', { name: 'Rollback' }).click()
  const dialog = page.getByRole('dialog', { name: 'Roll back this import?' })
  await expect(dialog.getByText('review.csv')).toBeVisible()
  await expect(dialog.getByText('3', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Owed items')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(batch).toBeVisible()
  await batch.getByRole('button', { name: 'Rollback' }).click()
  await dialog.getByRole('button', { name: 'Roll back import' }).click()
  await expect(page.getByText(/Import batch \d+ rolled back/)).toBeVisible()
  await expect(batch).toHaveCount(0)
  await page.goto(reviewUrl)
  await expect(page.getByText('Import batch not found')).toBeVisible()

})
