import { MemoryRouter } from 'react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { ImportPage } from '../src/pages/ImportPage'

const mocks = vi.hoisted(() => ({
  commitImport: vi.fn(),
  listImportBatches: vi.fn(),
  previewImport: vi.fn(),
}))

vi.mock('../src/api/imports', () => ({
  commitImport: mocks.commitImport,
  deleteImportBatch: vi.fn(),
  listImportBatches: mocks.listImportBatches,
  listImportBatchInvestmentEvents: vi.fn(),
  listImportBatchTransactions: vi.fn(),
  previewImport: mocks.previewImport,
}))

vi.mock('../src/api/transactionCategories', () => ({ listTransactionCategories: vi.fn().mockResolvedValue([]) }))

describe('import preview workflow', () => {
  beforeEach(() => {
    mocks.commitImport.mockReset()
    mocks.previewImport.mockReset()
    mocks.listImportBatches.mockResolvedValue([])
  })

  it('shows duplicates and blocks commit when FX is pending', async () => {
    mocks.previewImport.mockResolvedValue({
      preview_id: 'preview-1',
      expires_at: '2026-07-19T16:00:00Z',
      source: 'revolut',
      rows_total: 2,
      rows_valid: 2,
      rows_duplicates: 1,
      rows_invalid: 0,
      invalid_rows: [],
      investment_events: [],
      transactions: [
        {
          row_number: 1,
          date: '2026-07-01',
          raw_description: 'CARD PAYMENT',
          description: 'Card payment',
          amount: '10.00',
          original_amount: '12.00',
          original_currency: 'USD',
          fx_rate_to_eur: null,
          fx_rate_source: 'pending',
          direction: 'out',
          cashflow_type: 'expense',
          source: 'revolut',
          account: null,
          currency: 'EUR',
          external_id: null,
          notes: null,
          dedupe_hash: 'new-row',
          is_duplicate: false,
          category: null,
        },
        {
          row_number: 2,
          date: '2026-07-02',
          raw_description: 'SHOP',
          description: 'Shop',
          amount: '5.00',
          original_amount: null,
          original_currency: null,
          fx_rate_to_eur: null,
          fx_rate_source: null,
          direction: 'out',
          cashflow_type: 'expense',
          source: 'revolut',
          account: null,
          currency: 'EUR',
          external_id: null,
          notes: null,
          dedupe_hash: 'duplicate-row',
          is_duplicate: true,
          category: null,
        },
      ],
    })

    const user = userEvent.setup()
    render(<MemoryRouter><ImportPage /></MemoryRouter>)

    const file = new File(['date,amount'], 'transactions.csv', {
      type: 'text/csv',
    })

    await user.upload(screen.getByLabelText('File'), file)
    await user.click(screen.getByRole('button', { name: 'Preview file' }))

    await user.click(await screen.findByText('Skipped (1)'))
    expect(screen.getByText('Duplicate transactions')).toBeVisible()
    expect(screen.getByText(/EUR conversion required/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(mocks.commitImport).not.toHaveBeenCalled()
  })
  it('commits a reviewed import with no blocking FX rows', async () => {
    mocks.previewImport.mockResolvedValue({
      preview_id: 'preview-2',
      expires_at: '2026-07-19T16:00:00Z',
      source: 'revolut',
      rows_total: 1,
      rows_valid: 1,
      rows_duplicates: 0,
      rows_invalid: 0,
      invalid_rows: [],
      investment_events: [],
      transactions: [
        {
          row_number: 1,
          date: '2026-07-01',
          raw_description: 'GROCERY STORE',
          description: 'Grocery store',
          amount: '20.00',
          original_amount: null,
          original_currency: null,
          fx_rate_to_eur: null,
          fx_rate_source: null,
          direction: 'out',
          cashflow_type: 'expense',
          source: 'revolut',
          account: null,
          currency: 'EUR',
          external_id: null,
          notes: null,
          dedupe_hash: 'new-row',
          is_duplicate: false,
          category: 'Groceries',
        },
      ],
    })
    mocks.commitImport.mockResolvedValue({ import_batch_id: 17, transactions_inserted: 1 })

    const user = userEvent.setup()
    render(<MemoryRouter><ImportPage /></MemoryRouter>)

    const file = new File(['date,amount'], 'transactions.csv', {
      type: 'text/csv',
    })

    await user.upload(screen.getByLabelText('File'), file)
    await user.click(screen.getByRole('button', { name: 'Preview file' }))

    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    const commitButton = await screen.findByRole('button', {
      name: 'Import 1 row',
    })

    expect(commitButton).toBeDisabled()

    await user.click(
      screen.getByText(/Confirm reviewed rows/),
    )

    expect(commitButton).toBeEnabled()

    await user.click(commitButton)

    expect(mocks.commitImport).toHaveBeenCalledWith(
      'revolut',
      file,
      'preview-2',
    )
    expect(await screen.findByText('Import complete')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review in Activity' }))
      .toHaveAttribute('href', '/transactions?batch=17')
  })

  it.each([false, true])('refreshes an expired preview when the row changed is %s', async (changed) => {
    const row = {
      row_number: 1, date: '2026-07-01', description: 'Grocery store', raw_description: 'GROCERY STORE',
      amount: '20.00', direction: 'out', cashflow_type: 'expense', currency: 'EUR',
      dedupe_hash: 'unchanged-row', is_duplicate: false, category: null,
    }
    const original = {
      preview_id: 'expired', rows_total: 1, rows_valid: 1, rows_duplicates: 0, rows_invalid: 0,
      transactions: [row], investment_events: [], invalid_rows: [],
    }
    mocks.previewImport.mockResolvedValueOnce(original).mockResolvedValueOnce({
      ...original, preview_id: 'fresh', transactions: [{ ...row, row_number: 2, amount: changed ? '7.00' : row.amount }],
    })
    mocks.commitImport
      .mockRejectedValueOnce(new ApiError({
        code: 'http', message: 'Import preview has expired',
        method: 'POST', path: '/api/import/commit', status: 410,
      }))
      .mockResolvedValueOnce({ import_batch_id: 17, transactions_inserted: 1 })

    const user = userEvent.setup()
    render(<MemoryRouter><ImportPage /></MemoryRouter>)
    const file = new File(['date,amount'], 'transactions.csv', { type: 'text/csv' })
    await user.upload(screen.getByLabelText('File'), file)
    await user.click(screen.getByRole('button', { name: 'Preview file' }))
    await user.click(await screen.findByRole('button', { name: 'Edit Grocery store' }))
    await user.clear(screen.getByLabelText('Description'))
    await user.type(screen.getByLabelText('Description'), 'Shared groceries')
    await user.click(screen.getByRole('button', { name: 'Add person' }))
    await user.type(screen.getByLabelText('Person 1'), 'Ana')
    await user.type(screen.getByLabelText('Amount owed 1'), '8')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByLabelText('Confirm reviewed rows'))
    await user.click(screen.getByRole('button', { name: 'Import 1 row' }))
    await user.click(await screen.findByRole('button', { name: 'Refresh preview' }))

    if (changed) {
      expect(await screen.findByText(/1 edited row was changed/)).toBeVisible()
      expect(screen.getByRole('button', { name: 'Edit Grocery store' })).toBeVisible()
      expect(screen.queryByText('Ana owes €8.00')).not.toBeInTheDocument()
      expect(mocks.commitImport).toHaveBeenCalledTimes(1)
      return
    }

    expect(await screen.findByText('Preview refreshed. Your edits were kept.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Edit Shared groceries' })).toBeVisible()
    expect(screen.getByText('Ana owes €8.00')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('button', { name: 'Import 1 row' })).toBeDisabled()
    await user.click(screen.getByLabelText('Confirm reviewed rows'))
    await user.click(screen.getByRole('button', { name: 'Import 1 row' }))
    expect(mocks.commitImport).toHaveBeenLastCalledWith('revolut', file, 'fresh', [{
      row_number: 2, description: 'Shared groceries', category: null, owed: [{ person: 'Ana', amount: '8' }],
    }])
  })

})
