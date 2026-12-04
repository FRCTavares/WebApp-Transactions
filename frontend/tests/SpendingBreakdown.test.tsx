import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SpendingBreakdown } from '../src/components/dashboard/SpendingBreakdown'

describe('SpendingBreakdown', () => {
  it('shows shares of all recorded spending and supports category drill-down by keyboard', async () => {
    const onSelectCategory = vi.fn()
    const user = userEvent.setup()
    render(
      <SpendingBreakdown
        items={[
          { category: 'Groceries', personalTotal: 120 },
          { category: 'Transport', personalTotal: 80 },
        ]}
        error={null}
        selectedCategory={null}
        onSelectCategory={onSelectCategory}
      />,
    )

    const groceries = screen.getByRole('button', { name: /Groceries.*60%.*€120.00/ })
    groceries.focus()
    await user.keyboard('{Enter}')
    expect(onSelectCategory).toHaveBeenCalledWith('Groceries')
    expect(screen.getByRole('button', { name: /Transport.*40%.*€80.00/ })).toBeInTheDocument()
  })

  it('expands additional categories without making the real Other category inaccessible', async () => {
    const user = userEvent.setup()
    render(
      <SpendingBreakdown
        items={['Groceries', 'Transport', 'Dining', 'Other', 'Bills'].map((category) => ({
          category,
          personalTotal: 20,
        }))}
        error={null}
        selectedCategory={null}
        onSelectCategory={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Other categories.*40%/ }))
    expect(screen.getByRole('button', { name: /Other.*20%/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Bills.*20%/ })).toBeInTheDocument()
  })
})
