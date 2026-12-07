import {
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter, Link, MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TransactionsPage } from '../src/pages/TransactionsPage'

const mocks = vi.hoisted(() => ({
  bulkUpdateTransactionCategory: vi.fn(),
  createOwedSplitForTransaction: vi.fn(),
  createTransactionWithOwed: vi.fn(),
  deleteTransaction: vi.fn(),
  deleteTransactionWithLinkedOwed: vi.fn(),
  getTransactionDeletionPreview: vi.fn(),
  listTransactionCategories: vi.fn(),
  listTransactions: vi.fn(),
  updateTransaction: vi.fn(),
  listOwedItems: vi.fn(),
  listOwedPayments: vi.fn(),
  usePeriod: vi.fn(),
}))

vi.mock('../src/api/imports', () => ({
  getImportBatch: vi.fn().mockRejectedValue(new Error('Import batch not found')),
}))

vi.mock('../src/api/transactions', () => ({
  bulkUpdateTransactionCategory: mocks.bulkUpdateTransactionCategory,
  createOwedSplitForTransaction:
    mocks.createOwedSplitForTransaction,
  createTransactionWithOwed:
    mocks.createTransactionWithOwed,
  deleteTransaction: mocks.deleteTransaction,
  deleteTransactionWithLinkedOwed:
    mocks.deleteTransactionWithLinkedOwed,
  exportTransactionsCsv: vi.fn(),
  getTransactionDeletionPreview:
    mocks.getTransactionDeletionPreview,
  listTransactions: mocks.listTransactions,
  updateTransaction: mocks.updateTransaction,
}))

vi.mock('../src/api/transactionCategories', () => ({
  listTransactionCategories:
    mocks.listTransactionCategories,
}))

vi.mock('../src/api/owed', () => ({
  listOwedItems: mocks.listOwedItems,
  listOwedPayments: mocks.listOwedPayments,
}))

vi.mock('../src/hooks/usePeriod', () => ({
  usePeriod: mocks.usePeriod,
}))

const EXISTING_TRANSACTION = {
  id: 42,
  date: '2026-07-10',
  description: 'Grocery store',
  raw_description: 'GROCERY STORE LDA',
  amount: '30.00',
  direction: 'out' as const,
  cashflow_type: 'expense' as const,
  source: 'manual',
  account: null,
  category: 'Groceries',
  currency: 'EUR',
  notes: null,
  owed_amount_total: '0.00',
}

const UNLINKED_DELETE_PREVIEW = {
  transaction_id: 42,
  normal_delete_allowed: true,
  normal_delete_block_reason: null,
  has_linked_owed: false,
  linked_owed_payment_count: 0,
  linked_owed_items: [],
  available_replacement_people: [],
  delete_with_owed_allowed: false,
  delete_with_owed_block_reason: null,
  preserve_owed_allowed: false,
  preserve_owed_block_reason: null,
  relationship_version: 'a'.repeat(64),
}

const LINKED_DELETE_PREVIEW = {
  transaction_id: 42,
  normal_delete_allowed: false,
  normal_delete_block_reason:
    'Transaction has linked owed obligations.',
  has_linked_owed: true,
  linked_owed_payment_count: 0,
  linked_owed_items: [
    {
      id: 7,
      person: 'Alice',
      amount_total: '20.00',
      amount_paid: '0.00',
      amount_remaining: '20.00',
      status: 'open',
      allocation_count: 0,
      deleted: false,
    },
  ],
  available_replacement_people: ['Alice', 'Bob'],
  delete_with_owed_allowed: true,
  delete_with_owed_block_reason: null,
  preserve_owed_allowed: true,
  preserve_owed_block_reason: null,
  relationship_version: 'b'.repeat(64),
}

const PARTIALLY_PAID_DELETE_PREVIEW = {
  ...LINKED_DELETE_PREVIEW,
  linked_owed_items: [
    {
      ...LINKED_DELETE_PREVIEW.linked_owed_items[0],
      amount_paid: '5.00',
      amount_remaining: '15.00',
      status: 'partially_paid',
      allocation_count: 1,
    },
  ],
  delete_with_owed_allowed: false,
  delete_with_owed_block_reason:
    'Paid or partially paid obligations must be preserved.',
  relationship_version: 'c'.repeat(64),
}


const LINKED_PAYMENT_DELETE_PREVIEW = {
  transaction_id: 42,
  normal_delete_allowed: false,
  normal_delete_block_reason:
    'Transaction has linked owed payment records.',
  has_linked_owed: false,
  linked_owed_payment_count: 1,
  linked_owed_items: [],
  available_replacement_people: ['Alice'],
  delete_with_owed_allowed: false,
  delete_with_owed_block_reason:
    'Transactions with linked owed payment records cannot use the owed-obligation deletion command.',
  preserve_owed_allowed: false,
  preserve_owed_block_reason:
    'Transactions with linked owed payment records cannot use the owed-obligation deletion command.',
  relationship_version: 'd'.repeat(64),
}

describe('transactions page workflows', () => {
  function renderPage() {
    return render(
      <BrowserRouter>
        <TransactionsPage />
      </BrowserRouter>,
    )
  }

  beforeEach(() => {
    mocks.createOwedSplitForTransaction.mockReset()
    mocks.createTransactionWithOwed.mockReset()
    mocks.deleteTransaction.mockReset()
    mocks.deleteTransactionWithLinkedOwed.mockReset()
    mocks.getTransactionDeletionPreview
      .mockReset()
      .mockResolvedValue(UNLINKED_DELETE_PREVIEW)
    mocks.updateTransaction.mockReset()
    mocks.listOwedItems.mockReset().mockResolvedValue([])
    mocks.listOwedPayments.mockReset().mockResolvedValue([])
    mocks.listTransactionCategories
      .mockReset()
      .mockResolvedValue([])
    mocks.listTransactions
      .mockReset()
      .mockResolvedValue([EXISTING_TRANSACTION])
    mocks.usePeriod.mockReset().mockReturnValue({
      year: 2026,
      month: 7,
      monthKey: '2026-07',
      setPeriod: vi.fn(),
      setMonthKey: vi.fn(),
      shiftMonth: vi.fn(),
      resetToCurrentMonth: vi.fn(),
    })
  })


  it('clears unrelated rows immediately on navigation into an unavailable batch', async () => {
    const user = userEvent.setup()
    mocks.listTransactions.mockImplementation(async ({ import_batch_id }) => {
      if (import_batch_id === 87) throw new Error('Import batch not found')
      return [EXISTING_TRANSACTION]
    })
    render(<MemoryRouter initialEntries={['/transactions']}>
      <Link to="/transactions?batch=87">Unavailable batch</Link>
      <TransactionsPage />
    </MemoryRouter>)

    await screen.findAllByText('Grocery store')
    await user.click(screen.getByRole('link', { name: 'Unavailable batch' }))
    expect(screen.queryAllByText('Grocery store')).toHaveLength(0)
    expect(await screen.findByRole('alert')).toHaveTextContent('Import batch not found')
    expect(mocks.listTransactions.mock.calls.filter(([filters]) => filters.import_batch_id === undefined)).toHaveLength(1)
  })

  it('retains the selected transaction and compatible category after a failed bulk save', async () => {
    const user = userEvent.setup()
    mocks.listTransactionCategories.mockResolvedValue([
      { name: 'Dining', direction: 'out', cashflow_type: 'expense', is_active: true, sort_order: 0 },
      { name: 'Archive', direction: 'out', cashflow_type: 'expense', is_active: false, sort_order: 1 },
      { name: 'Salary', direction: 'in', cashflow_type: 'income', is_active: true, sort_order: 2 },
    ])
    mocks.bulkUpdateTransactionCategory.mockReset()
      .mockRejectedValueOnce(new Error('Try again.'))
      .mockResolvedValueOnce({ updated: 1 })
    mocks.listTransactions.mockResolvedValueOnce([{ ...EXISTING_TRANSACTION, category: null }])
      .mockResolvedValueOnce([{ ...EXISTING_TRANSACTION, category: 'Dining' }])
    render(<MemoryRouter initialEntries={['/transactions?batch=17']}>
      <TransactionsPage />
    </MemoryRouter>)

    const table = await screen.findByRole('table')
    await user.click(within(table).getByRole('checkbox', { name: 'Select Grocery store' }))
    const select = screen.getByLabelText('Category for selected transactions')
    expect(within(select).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Choose category', 'Dining'])
    await user.selectOptions(select, 'Dining')
    await user.click(screen.getByRole('button', { name: 'Apply category' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again.')
    expect(within(table).getByRole('checkbox', { name: 'Select Grocery store' })).toBeChecked()
    expect(select).toHaveValue('Dining')
    await user.click(screen.getByRole('button', { name: 'Apply category' }))
    expect(await screen.findByText('Category updated for 1 transaction.')).toBeVisible()
    expect(await within(table).findByText('Dining')).toBeVisible()
    expect(mocks.listTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ import_batch_id: 17 }))
  })

  it('announces transaction sort direction through the column headers', async () => {
    const user = userEvent.setup()
    renderPage()

    const dateHeader = await screen.findByRole('columnheader', {
      name: /Date/,
    })

    expect(dateHeader).toHaveAttribute('aria-sort', 'none')

    await user.click(
      within(dateHeader).getByRole('button', { name: /Date/ }),
    )
    expect(dateHeader).toHaveAttribute('aria-sort', 'ascending')

    await user.click(
      within(dateHeader).getByRole('button', { name: /Date/ }),
    )
    expect(dateHeader).toHaveAttribute('aria-sort', 'descending')
  })

  it('applies filters as they change, with no Apply button, and shows Clear only once one is set', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findAllByText('Grocery store')
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()

    mocks.listTransactions.mockClear()
    await user.selectOptions(screen.getByLabelText('Source'), 'revolut')
    await waitFor(() =>
      expect(mocks.listTransactions).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'revolut' }),
      ),
    )
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy()

    mocks.listTransactions.mockClear()
    await user.type(screen.getByPlaceholderText('Search expenses...'), 'gro')
    await waitFor(() =>
      expect(mocks.listTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'gro' }),
      ),
    )
    expect(mocks.listTransactions.mock.calls.length).toBe(1)
  })

  it('labels the create toggle "Add" with a single plus (the icon), not "+ Add"', async () => {
    renderPage()

    const addButton = await screen.findByRole('button', { name: 'Add' })
    expect(addButton).toHaveTextContent(/^Add$/)
  })

  it('creates a new transaction from the add form', async () => {
    mocks.createTransactionWithOwed.mockResolvedValue({})
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Add' }),
    )
    await user.type(
      screen.getByLabelText('Amount'),
      '12.50',
    )
    await user.type(
      screen.getByLabelText('Description'),
      'New coffee shop',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'Save Money Out',
      }),
    )

    await waitFor(() => {
      expect(
        mocks.createTransactionWithOwed,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          transaction: expect.objectContaining({
            description: 'New coffee shop',
            amount: '12.50',
            direction: 'out',
          }),
        }),
      )
    })

    expect(
      await screen.findByText('Transaction created.'),
    ).toBeInTheDocument()
  })

  it('edits an existing transaction', async () => {
    mocks.updateTransaction.mockResolvedValue({})
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Edit' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: /Edit transaction/,
    })

    const descriptionInput =
      screen.getByDisplayValue('Grocery store')
    await user.clear(descriptionInput)
    await user.type(
      descriptionInput,
      'Grocery store (updated)',
    )

    await user.click(
      screen.getByRole('button', {
        name: 'Save changes',
      }),
    )

    await waitFor(() => {
      expect(mocks.updateTransaction).toHaveBeenCalledWith(
        42,
        expect.objectContaining({
          description: 'Grocery store (updated)',
        }),
      )
    })

    expect(dialog).not.toBeInTheDocument()
    expect(
      await screen.findByText('Transaction updated.'),
    ).toBeInTheDocument()
  })

  it('closes the edit dialog on Escape without saving', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Edit' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: /Edit transaction/,
    })

    await user.keyboard('{Escape}')

    expect(dialog).not.toBeInTheDocument()
    expect(mocks.updateTransaction).not.toHaveBeenCalled()
  })

  it('closes the delete dialog on Escape without deleting', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )
    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    await user.keyboard('{Escape}')

    expect(dialog).not.toBeInTheDocument()
    expect(mocks.deleteTransaction).not.toHaveBeenCalled()
    expect(
      mocks.deleteTransactionWithLinkedOwed,
    ).not.toHaveBeenCalled()
  })

  it('deletes an unlinked transaction after preview', async () => {
    mocks.deleteTransaction.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    expect(
      await within(dialog).findByText(
        /No linked owed records were found/,
      ),
    ).toBeInTheDocument()

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Delete',
      }),
    )

    await waitFor(() => {
      expect(
        mocks.getTransactionDeletionPreview,
      ).toHaveBeenCalledWith(42)
      expect(mocks.deleteTransaction).toHaveBeenCalledWith(42)
    })

    expect(
      await screen.findByText('Transaction deleted.'),
    ).toBeInTheDocument()
  })

  it('deletes an unpaid linked obligation atomically', async () => {
    mocks.getTransactionDeletionPreview.mockResolvedValue(
      LINKED_DELETE_PREVIEW,
    )
    mocks.deleteTransactionWithLinkedOwed.mockResolvedValue({})
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    expect(
      await within(dialog).findByText('Alice'),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('€20.00 remaining'),
    ).toBeInTheDocument()

    const inactiveConfirmButton = within(dialog).getByRole(
      'button',
      {
        name: 'Choose an action',
      },
    )

    expect(inactiveConfirmButton).toBeDisabled()
    expect(
      mocks.deleteTransactionWithLinkedOwed,
    ).not.toHaveBeenCalled()

    await user.click(
      within(dialog).getByRole('radio', {
        name: /Delete the transaction and linked owed obligations/,
      }),
    )

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Delete transaction and owed',
      }),
    )

    await waitFor(() => {
      expect(
        mocks.deleteTransactionWithLinkedOwed,
      ).toHaveBeenCalledWith(42, {
        strategy: 'delete_with_owed',
        expected_owed_item_ids: [7],
        expected_relationship_version: 'b'.repeat(64),
      })
    })

    expect(
      await screen.findByText(
        'Transaction and linked owed obligations deleted.',
      ),
    ).toBeInTheDocument()
    expect(mocks.deleteTransaction).not.toHaveBeenCalled()
  })

  it('preserves and reassigns a partially paid obligation', async () => {
    mocks.getTransactionDeletionPreview.mockResolvedValue(
      PARTIALLY_PAID_DELETE_PREVIEW,
    )
    mocks.deleteTransactionWithLinkedOwed.mockResolvedValue({})
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    expect(
      await within(dialog).findByText(
        /Paid or partially paid obligations must be preserved/,
      ),
    ).toBeInTheDocument()

    expect(
      within(dialog).getByRole('button', {
        name: 'Choose an action',
      }),
    ).toBeDisabled()

    await user.click(
      within(dialog).getByRole('radio', {
        name: /Keep the owed obligations/,
      }),
    )

    expect(
      within(dialog).getByRole('button', {
        name: 'Keep owed and delete',
      }),
    ).toBeDisabled()

    await user.selectOptions(
      within(dialog).getByLabelText(
        'Who should owe you now?',
      ),
      'Bob',
    )

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Keep owed and delete',
      }),
    )

    await waitFor(() => {
      expect(
        mocks.deleteTransactionWithLinkedOwed,
      ).toHaveBeenCalledWith(42, {
        strategy: 'preserve_owed',
        expected_owed_item_ids: [7],
        expected_relationship_version: 'c'.repeat(64),
        replacement_person: 'Bob',
      })
    })

    expect(
      await screen.findByText(
        'Transaction deleted and owed obligations preserved.',
      ),
    ).toBeInTheDocument()
  })


  it('preserves an unpaid obligation when explicitly selected', async () => {
    mocks.getTransactionDeletionPreview.mockResolvedValue(
      LINKED_DELETE_PREVIEW,
    )
    mocks.deleteTransactionWithLinkedOwed.mockResolvedValue({})
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    await user.click(
      await within(dialog).findByRole('radio', {
        name: /Keep the owed obligations/,
      }),
    )

    await user.selectOptions(
      within(dialog).getByLabelText(
        'Who should owe you now?',
      ),
      'Bob',
    )

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Keep owed and delete',
      }),
    )

    await waitFor(() => {
      expect(
        mocks.deleteTransactionWithLinkedOwed,
      ).toHaveBeenCalledWith(42, {
        strategy: 'preserve_owed',
        expected_owed_item_ids: [7],
        expected_relationship_version: 'b'.repeat(64),
        replacement_person: 'Bob',
      })
    })

    expect(mocks.deleteTransaction).not.toHaveBeenCalled()
  })

  it('blocks deletion when an owed payment is linked', async () => {
    mocks.getTransactionDeletionPreview.mockResolvedValue(
      LINKED_PAYMENT_DELETE_PREVIEW,
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    expect(
      await within(dialog).findByText(
        'This transaction cannot be deleted here.',
      ),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(
        'Transaction has linked owed payment records.',
      ),
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Linked owed payments: 1'),
    ).toBeInTheDocument()

    expect(
      within(dialog).queryByRole('button', {
        name: /^Delete/,
      }),
    ).not.toBeInTheDocument()
    expect(mocks.deleteTransaction).not.toHaveBeenCalled()
    expect(
      mocks.deleteTransactionWithLinkedOwed,
    ).not.toHaveBeenCalled()
  })

  it('keeps the dialog open when the preview becomes stale', async () => {
    mocks.getTransactionDeletionPreview.mockResolvedValue(
      LINKED_DELETE_PREVIEW,
    )
    mocks.deleteTransactionWithLinkedOwed.mockRejectedValue(
      new Error(
        'Linked owed records changed after the deletion preview. Refresh and review them again.',
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    await user.click(
      await within(dialog).findByRole('radio', {
        name: /Delete the transaction and linked owed obligations/,
      }),
    )

    await user.click(
      within(dialog).getByRole('button', {
        name: 'Delete transaction and owed',
      }),
    )

    expect(
      await within(dialog).findByRole('alert'),
    ).toHaveTextContent(
      'Linked owed records changed after the deletion preview.',
    )
    expect(dialog).toBeInTheDocument()
  })

  it('surfaces a deletion-preview failure without mutating', async () => {
    mocks.getTransactionDeletionPreview.mockRejectedValue(
      new Error('Deletion preview unavailable.'),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(
      await screen.findByRole('button', { name: 'Delete' }),
    )

    const dialog = await screen.findByRole('dialog', {
      name: 'Delete transaction?',
    })

    expect(
      await within(dialog).findByRole('alert'),
    ).toHaveTextContent('Deletion preview unavailable.')
    expect(mocks.deleteTransaction).not.toHaveBeenCalled()
    expect(
      mocks.deleteTransactionWithLinkedOwed,
    ).not.toHaveBeenCalled()
  })

  it('closes the owed split dialog on Escape without creating a split', async () => {
    const user = userEvent.setup()
    renderPage()

    const [owedButton] = await screen.findAllByRole(
      'button',
      { name: /^Owed /i },
    )
    await user.click(owedButton)
    const dialog = await screen.findByRole('dialog', {
      name: 'Split owed expense',
    })

    await user.keyboard('{Escape}')

    expect(dialog).not.toBeInTheDocument()
    expect(
      mocks.createOwedSplitForTransaction,
    ).not.toHaveBeenCalled()
  })
})
