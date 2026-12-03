import { expect, test } from '@playwright/test'

test('reviews a committed Revolut batch across months and reloads', async ({ page }) => {
  const marker = Date.now()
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
    await expect(page.getByRole('heading', { name: 'Preview summary' })).toBeVisible()
  }

  async function commit(count: number) {
    await page.getByText(/I reviewed this exact preview/).click()
    const commitButton = page.getByRole('button', { name: `Commit ${count} rows` })
    await expect(commitButton).toBeEnabled()
    await commitButton.click()
    await expect(page.getByText('Import committed.')).toBeVisible()
  }

  await preview('previous.csv', [priorRow])
  await commit(1)
  await preview('review.csv', [
    priorRow,
    `2026-05-28 10:00:00,${coffee},-4.00,EUR`,
    `2026-06-02 10:00:00,${groceries},-19.00,EUR`,
    `2026-06-03 10:00:00,${salary},1000.00,EUR`,
  ])
  await expect(page.getByRole('heading', { name: 'Duplicates skipped' })).toBeVisible()
  await expect(page.getByText(/3 new transactions are missing a category/)).toBeVisible()
  await commit(3)
  await page.getByRole('link', { name: 'Review imported transactions' }).click()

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
})
