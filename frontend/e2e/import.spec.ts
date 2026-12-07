import { expect, test } from '@playwright/test'

for (const theme of ['light', 'dark'] as const) {
  test(`reviews and rolls back a Revolut batch in ${theme} mode`, async ({ page }, testInfo) => {
    await page.addInitScript((value) => localStorage.setItem('finance-theme-preference', value), theme)
    const marker = `${testInfo.project.name}-${theme}-${Date.now()}`
    const filename = `review-${marker}.csv`
    const originalCoffee = `CARD SHOP ${marker}`
    const coffee = `Sample coffee ${marker}`
    const groceries = `Sample groceries ${marker}`
    const salary = `Sample salary ${marker}`
    const priorRow = `2026-05-09 10:00:00,Previously imported ${marker},-6.00,EUR`

    await page.goto('/import')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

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
    await expect(page.getByText('New · 1')).toBeVisible()
    await commit(1)
    await page.getByRole('button', { name: 'Import another file' }).click()
    await preview('duplicate.csv', [priorRow])
    await expect(page.getByText('Already imported · 1')).toBeVisible()
    await expect(page.getByText(/No new rows to import/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await page.getByRole('button', { name: 'Choose file' }).click()
    await preview(filename, [
      priorRow,
      `2026-05-28 10:00:00,${originalCoffee},-4.00,EUR`,
      `2026-06-02 10:00:00,${groceries},-19.00,EUR`,
      `2026-06-03 10:00:00,${salary},1000.00,EUR`,
    ])
    await expect(page.getByText('New · 3')).toBeVisible()
    await expect(page.getByText('Already imported · 1')).toBeVisible()
    await page.getByText('Already imported (1)').click()
    await expect(page.getByText(/Vault skips them automatically/)).toBeVisible()
    await expect(page.getByText(/Uncategorised transactions can be imported/)).toBeVisible()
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
    await page.getByRole('link', { name: 'Exit batch review' }).click()
    await expect(page).toHaveURL(/\/transactions$/)
    await page.goBack()
    await expect(page).toHaveURL(reviewUrl)
    await expect(page.getByText(salary, { exact: true }).filter({ visible: true })).toBeVisible()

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
    const bulkUrl = '**/api/transactions/commands/bulk-category'
    await page.route(bulkUrl, (route) => route.fulfill({ status: 503, json: { detail: 'Try categorising again.' } }), { times: 1 })
    const applyCategory = page.getByRole('button', { name: 'Apply category' })
    await applyCategory.click()
    await expect(page.getByText('Try categorising again.')).toBeVisible()
    await expect(page.getByText('2 selected')).toBeVisible()
    await expect(page.getByLabel('Category for selected transactions')).toHaveValue(category)
    await applyCategory.click()
    await expect(page.getByText('Category updated for 2 transactions.')).toBeVisible()
    await expect(page.getByText(coffee, { exact: true })).toHaveCount(0)

    await page.getByRole('link', { name: 'Back to import history' }).click()
    const batch = page.getByRole('row').filter({ hasText: filename })
    await batch.getByRole('button', { name: 'Rollback' }).click()
    const dialog = page.getByRole('dialog', { name: 'Roll back this import?' })
    await expect(dialog.getByText(filename)).toBeVisible()
    await expect(dialog.getByText('3', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Owed items')).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    const rollback = batch.getByRole('button', { name: 'Rollback' })
    await expect(rollback).toBeFocused()
    await rollback.click()
    const confirm = dialog.getByRole('button', { name: 'Roll back import' })
    const batchApi = `**/api/import/batches/${new URL(reviewUrl).searchParams.get('batch')}*`
    let failures = 0
    await page.route(batchApi, async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback()
      failures += 1
      await expect(confirm).toBeDisabled()
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
      await route.fulfill({ status: 409, json: { detail: 'The import changed. Review the rollback again.' } })
    })
    await confirm.click()
    await expect(dialog.getByRole('alert')).toHaveText('The import changed. Review the rollback again.')
    await expect(confirm).toBeDisabled()
    await expect(batch).toBeVisible()
    expect(failures).toBe(1)
    await page.unroute(batchApi)
    await dialog.getByRole('button', { name: 'Reload impact' }).click()
    await confirm.click()
    await expect(page.getByText(/Import batch \d+ rolled back/)).toBeVisible()
    await expect(batch).toHaveCount(0)
    await page.goto(reviewUrl)
    await expect(page.getByText('Import batch not found')).toBeVisible()

  })
}
