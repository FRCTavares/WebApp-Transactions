import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DashboardPage } from '../src/pages/DashboardPage'

const mocks = vi.hoisted(() => ({
  getInvestmentMonthlyChange: vi.fn(),
  listTransactions: vi.fn(),
  getCategorySummary: vi.fn(),
  getMonthlySummary: vi.fn(),
  getDashboardFollowups: vi.fn(),
  updateTripSavingsAllocation: vi.fn(),
  useAuth: vi.fn(),
  usePeriod: vi.fn(),
}))

vi.mock('../src/api/investmentEvents', () => ({
  getInvestmentMonthlyChange: mocks.getInvestmentMonthlyChange,
}))

vi.mock('../src/api/transactions', () => ({
  listTransactions: mocks.listTransactions,
}))

vi.mock('../src/api/summary', () => ({
  getCategorySummary: mocks.getCategorySummary,
  getDashboardFollowups: mocks.getDashboardFollowups,
  getMonthlySummary: mocks.getMonthlySummary,
  updateTripSavingsAllocation: mocks.updateTripSavingsAllocation,
}))

vi.mock('../src/hooks/useAuth', () => ({
  useAuth: mocks.useAuth,
}))

vi.mock('../src/hooks/usePeriod', () => ({
  usePeriod: mocks.usePeriod,
}))

const MONTHLY_SUMMARY = {
  month: '2026-07',
  gross_money_in: '1000.00',
  money_in: '1000.00',
  money_out: '400.00',
  owed_expense_amount: '0.00',
  personal_money_out: '400.00',
  reimbursement_received_amount: '0.00',
  owed_payment_extra_income: '0.00',
  net: '600.00',
  personal_net: '600.00',
  net_invested_cash: '100.00',
  available_net: '450.00',
  trip_savings_goal_eur: '50.00',
  trip_savings_allocated_eur: '50.00',
  trip_savings_allocation_source: 'default',
  trip_savings_goal_status: 'reached',
  investment_cashflow_status: 'available',
  investment_reconciliation_status: 'complete',
  investment_goal_eur: '100.00',
  investment_goal_remaining: '0.00',
  investment_goal_over: '0.00',
  investment_goal_status: 'reached',
  open_owed_amount: '0.00',
  top_expense_categories: [],
}

function makeExpense(id: number, description: string, overrides = {}) {
  return {
    id,
    date: `2026-07-${String(30 - id).padStart(2, '0')}`,
    description,
    raw_description: description,
    amount: '20.00',
    direction: 'out',
    category: 'Other',
    notes: null,
    is_owed: false,
    owed_amount_total: null,
    ...overrides,
  }
}

describe('dashboard page loading, empty, error, and partial-data states', () => {
  beforeEach(() => {
    mocks.getInvestmentMonthlyChange.mockReset()
    mocks.listTransactions.mockReset()
    mocks.getCategorySummary.mockReset()
    mocks.getMonthlySummary.mockReset()
    mocks.getDashboardFollowups.mockReset().mockResolvedValue({
      uncategorised_in: 0,
      uncategorised_out: 0,
      balances_to_update: [],
      outstanding_amount: '0.00',
      outstanding_people: 0,
    })
    mocks.useAuth.mockReset().mockReturnValue({
      accessToken: 'token',
      isAuthEnabled: true,
      isLoading: false,
    })
    mocks.usePeriod.mockReset().mockReturnValue({ year: 2026, month: 7 })
  })

  it('distinguishes monthly review from all outstanding balances', async () => {
    mocks.getMonthlySummary.mockResolvedValue(MONTHLY_SUMMARY)
    mocks.getInvestmentMonthlyChange.mockResolvedValue(null)
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])
    mocks.getDashboardFollowups.mockResolvedValue({
      uncategorised_in: 1,
      uncategorised_out: 0,
      balances_to_update: [],
      outstanding_amount: '42.00',
      outstanding_people: 2,
    })

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByRole('link', { name: /Categorise 1 transaction/i }))
      .toHaveAttribute('href', '/transactions?direction=in&uncategorised=true')
    expect(screen.getByRole('link', { name: /€42.00 owed to you/i }))
      .toHaveAttribute('href', '/owed')
  })

  it('shows a loading state before data arrives', async () => {
    mocks.getMonthlySummary.mockReturnValue(new Promise(() => {}))
    mocks.getInvestmentMonthlyChange.mockReturnValue(new Promise(() => {}))
    mocks.getCategorySummary.mockReturnValue(new Promise(() => {}))
    mocks.listTransactions.mockReturnValue(new Promise(() => {}))

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByText('Preparing dashboard')).toBeInTheDocument()
  })

  it('shows an empty state when there is no recent spending', async () => {
    mocks.getMonthlySummary.mockResolvedValue(MONTHLY_SUMMARY)
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '10.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(
      await screen.findByText('No recent spending found for this month.'),
    ).toBeInTheDocument()
  })

  it('excludes fully owed expenses and caps the recent list at three', async () => {
    mocks.getMonthlySummary.mockResolvedValue(MONTHLY_SUMMARY)
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '10.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([
      makeExpense(1, 'Fully owed expense', {
        is_owed: true,
        owed_amount_total: '20.00',
      }),
      makeExpense(2, 'Partially owed expense', {
        is_owed: true,
        owed_amount_total: '5.00',
      }),
      makeExpense(3, 'Personal expense one'),
      makeExpense(4, 'Personal expense two'),
      makeExpense(5, 'Personal expense three'),
      makeExpense(6, 'Personal expense four'),
      makeExpense(7, 'Personal expense five'),
      makeExpense(8, 'Seventh eligible expense'),
    ])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByText('Partially owed expense')).toBeInTheDocument()
    expect(screen.getByText('Personal expense two')).toBeInTheDocument()
    expect(screen.queryByText('Personal expense three')).not.toBeInTheDocument()
    expect(screen.queryByText('Fully owed expense')).not.toBeInTheDocument()
    expect(screen.queryByText('Seventh eligible expense')).not.toBeInTheDocument()

    expect(mocks.listTransactions).toHaveBeenCalledWith({
      direction: 'out',
      date_from: '2026-07-01',
      date_to: '2026-07-31',
      limit: 500,
    })
  })

  it('leads with authoritative Available Net and keeps unrealised performance separate', async () => {
    mocks.getMonthlySummary.mockResolvedValue(MONTHLY_SUMMARY)
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '999.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect((await screen.findAllByText('Left this month')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('€450.00').length).toBeGreaterThan(0)
    expect(screen.getByText('Investment performance')).toBeInTheDocument()
    expect(screen.getByText('+€999.00')).toBeInTheDocument()
    expect(
      screen.getByText('unrealised market/FX — not part of cash flow'),
    ).toBeInTheDocument()
  })

  it.each([
    {
      status: 'in_progress',
      invested: '60.00',
      remaining: '40.00',
      over: '0.00',
      expected: '€40.00 to go',
    },
    {
      status: 'reached',
      invested: '100.00',
      remaining: '0.00',
      over: '0.00',
      expected: 'Goal reached',
    },
    {
      status: 'exceeded',
      invested: '130.00',
      remaining: '0.00',
      over: '30.00',
      expected: 'Over by €30.00',
    },
  ])('shows the $status monthly investment goal state', async ({
    status,
    invested,
    remaining,
    over,
    expected,
  }) => {
    mocks.getMonthlySummary.mockResolvedValue({
      ...MONTHLY_SUMMARY,
      net_invested_cash: invested,
      investment_goal_remaining: remaining,
      investment_goal_over: over,
      investment_goal_status: status,
    })
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '10.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByText(expected)).toBeInTheDocument()
  })

  it('shows unavailable investment cash flow without inventing Available Net', async () => {
    mocks.getMonthlySummary.mockResolvedValue({
      ...MONTHLY_SUMMARY,
      net_invested_cash: null,
      available_net: null,
      investment_cashflow_status: 'unavailable',
      investment_reconciliation_status: 'partial',
      investment_goal_remaining: null,
      investment_goal_over: null,
      investment_goal_status: 'unavailable',
    })
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '-20.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByText('Cash flow unavailable')).toBeInTheDocument()
    expect(
      screen.getByText('Some investment funding is not fully reconciled.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Unavailable until investment cash flow is known.')).toBeInTheDocument()
  })

  it('shows a full error when required data fails to load', async () => {
    mocks.getMonthlySummary.mockRejectedValue(new Error('Summary unavailable'))
    mocks.getInvestmentMonthlyChange.mockResolvedValue({
      unrealised_monthly_change: '10.00',
      is_estimated: false,
    })
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(await screen.findByText('Summary unavailable')).toBeInTheDocument()
  })

  it('shows a partial-failure warning while still rendering the rest of the dashboard', async () => {
    mocks.getMonthlySummary.mockResolvedValue(MONTHLY_SUMMARY)
    mocks.getInvestmentMonthlyChange.mockRejectedValue(new Error('Market data down'))
    mocks.getCategorySummary.mockResolvedValue({ items: [] })
    mocks.listTransactions.mockResolvedValue([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(
      await screen.findByText(
        'Investment monthly change could not be loaded. Other dashboard data remains available.',
      ),
    ).toBeInTheDocument()

    expect(await screen.findByText('Income')).toBeInTheDocument()
    expect(screen.getAllByText('€1,000.00').length).toBeGreaterThan(0)
  })
})

describe('Dashboard category requests', () => {
  function pendingTransactions() {
    let resolve!: (rows: ReturnType<typeof makeExpense>[]) => void
    let reject!: (error: Error) => void
    const promise = new Promise<ReturnType<typeof makeExpense>[]>((onResolve, onReject) => {
      resolve = onResolve
      reject = onReject
    })
    return { promise, resolve, reject }
  }

  beforeEach(() => {
    mocks.useAuth.mockReturnValue({ accessToken: 'token', isAuthEnabled: true, isLoading: false })
    mocks.usePeriod.mockReturnValue({ year: 2026, month: 7 })
    mocks.getMonthlySummary.mockImplementation(async (year, month) => ({
      ...MONTHLY_SUMMARY,
      month: `${year}-${String(month).padStart(2, '0')}`,
    }))
    mocks.getInvestmentMonthlyChange.mockResolvedValue(null)
    mocks.getDashboardFollowups.mockResolvedValue(null)
    mocks.getCategorySummary.mockResolvedValue({
      items: [
        { category: 'Dining', count: 1, personal_total: '40.00' },
        { category: 'Transport', count: 1, personal_total: '20.00' },
      ],
    })
  })

  it.each(['late result', 'late failure'])('ignores a %s from the previous category', async kind => {
    const dining = pendingTransactions()
    const transport = pendingTransactions()
    mocks.listTransactions.mockImplementation(({ category }) => (
      category === 'Dining' ? dining.promise
        : category === 'Transport' ? transport.promise : Promise.resolve([])
    ))
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: /Dining/ }))
    fireEvent.click(screen.getByRole('button', { name: /Transport/ }))
    expect(mocks.listTransactions.mock.lastCall?.[1].signal.aborted).toBe(false)
    expect(mocks.listTransactions.mock.calls.find(([filters]) => filters.category === 'Dining')?.[1].signal.aborted)
      .toBe(true)

    await act(() => {
      if (kind === 'late failure') dining.reject(new Error('Outdated failure'))
      else dining.resolve([makeExpense(1, 'Outdated dinner')])
    })
    expect(screen.getByRole('heading', { name: 'Transport details' })).toBeVisible()
    expect(screen.getByRole('status', { name: 'Loading category transactions' })).toBeVisible()
    expect(screen.queryByText('Outdated dinner')).not.toBeInTheDocument()
    expect(screen.queryByText('Outdated failure')).not.toBeInTheDocument()

    await act(() => transport.resolve([makeExpense(2, 'Selected train')]))
    expect(screen.getAllByText('Selected train').length).toBeGreaterThan(0)
  })

  it('cancels the selected request on month change and unmount', async () => {
    const july = pendingTransactions()
    const august = pendingTransactions()
    mocks.listTransactions.mockImplementation(({ category, date_from }) => {
      if (!category) return Promise.resolve([])
      return date_from === '2026-07-01' ? july.promise : august.promise
    })
    const dashboard = <MemoryRouter><DashboardPage /></MemoryRouter>
    const { rerender, unmount } = render(dashboard)

    fireEvent.click(await screen.findByRole('button', { name: /Dining/ }))
    const julyRequest = mocks.listTransactions.mock.lastCall?.[1].signal
    mocks.usePeriod.mockReturnValue({ year: 2026, month: 8 })
    rerender(<MemoryRouter><DashboardPage /></MemoryRouter>)

    expect(julyRequest.aborted).toBe(true)
    fireEvent.click(await screen.findByRole('button', { name: /Dining/ }))
    const augustRequest = mocks.listTransactions.mock.lastCall?.[1].signal
    expect(mocks.listTransactions.mock.lastCall?.[0].date_from).toBe('2026-08-01')
    await act(() => july.resolve([makeExpense(1, 'July dinner')]))
    expect(screen.queryByText('July dinner')).not.toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading category transactions' })).toBeVisible()

    unmount()
    expect(augustRequest.aborted).toBe(true)
    await act(() => august.reject(new Error('Page closed')))
  })

  it('shows the active request failure in its category panel', async () => {
    mocks.listTransactions.mockImplementation(({ category }) => (
      category ? Promise.reject(new Error('Category unavailable')) : Promise.resolve([])
    ))
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: /Dining/ }))
    const heading = screen.getByRole('heading', { name: 'Dining details' })
    expect(heading.closest('section')).toContainElement(await screen.findByRole('alert'))
    expect(screen.getByRole('alert')).toHaveTextContent('Category unavailable')
    expect(screen.queryByText('No transactions found for this category.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
