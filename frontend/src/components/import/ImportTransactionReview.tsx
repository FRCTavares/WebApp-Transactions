import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CategorySelect } from '../CategorySelect'
import { Badge, Button, Modal } from '../ui'
import { getTransactionCategoryOptions } from '../../constants/categories'
import { formatDate, formatMoney } from '../../utils/format'
import type { ImportPreviewTransaction, ImportTransactionEdit, TransactionCategory } from '../../types/api'

type Props = {
  rows: ImportPreviewTransaction[]
  edits: Record<number, ImportTransactionEdit>
  categories: TransactionCategory[]
  onSave: (edit: ImportTransactionEdit) => void
}


const desktopEditorQuery = '(min-width: 1000px)'

function subscribeToDesktopEditor(listener: () => void) {
  const media = window.matchMedia?.(desktopEditorQuery)
  media?.addEventListener('change', listener)
  return () => media?.removeEventListener('change', listener)
}

function hasRoomForDesktopEditor() {
  return window.matchMedia?.(desktopEditorQuery).matches ?? false
}

export function ImportTransactionReview({ rows, edits, categories, onSave }: Props) {
  const [limit, setLimit] = useState(50)
  const [active, setActive] = useState<ImportPreviewTransaction | null>(null)
  const desktop = useSyncExternalStore(subscribeToDesktopEditor, hasRoomForDesktopEditor, () => false)

  if (!rows.length) return null

  return (
    <section className={`import-review-rows${desktop && active ? ' import-review-with-editor' : ''}`} aria-labelledby="import-transaction-heading">
      <div className="import-review-row-list">
        <h3 id="import-transaction-heading">Transactions</h3>
        <ul className="import-review-list">
          {rows.slice(0, limit).map((row) => {
            const edit = edits[row.row_number]
            const description = edit?.description ?? row.description
            const category = edit ? edit.category : row.category
            return (
              <li key={row.row_number}>
                <button
                  type="button"
                  className={`import-review-row${edit?.owed.length ? ' import-review-row-shared' : ''}`}
                  aria-expanded={active?.row_number === row.row_number}
                  onClick={() => setActive(row)}
                  aria-label={`Edit ${description}`}
                >
                  <span className="import-review-row-main">
                    <strong>{description}</strong>
                    <span className="muted small">{formatDate(row.date)} · {category || 'Uncategorised'}{row.source_page ? ` · Page ${row.source_page}` : ''}</span>
                    {row.fx_rate_source === 'pending' && <span className="small"><Badge tone="warning">EUR conversion required</Badge></span>}
                    {edit?.owed.map((share) => (
                      <span className="import-shared-text small" key={share.person}>
                        {share.person} owes {formatMoney(share.amount, row.currency)}
                      </span>
                    ))}
                  </span>
                  <span className={row.direction === 'in' ? 'import-money-in' : undefined}>
                    {row.direction === 'in' ? '+' : '−'}{formatMoney(row.amount, row.currency)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {limit < rows.length && <Button onClick={() => setLimit(limit + 50)}>Show more</Button>}
      </div>
      {active && <ImportTransactionEditor
        key={active.row_number}
        desktop={desktop}
        row={active}
        initialEdit={edits[active.row_number]}
        categories={categories}
        onClose={() => setActive(null)}
        onSave={(edit) => { onSave(edit); setActive(null) }}
      />}
    </section>
  )
}

function cents(value: string) {
  return Math.round(Number(value) * 100)
}

function ImportTransactionEditor({
  row, initialEdit, onClose, onSave, categories, desktop,
}: {
  row: ImportPreviewTransaction
  desktop: boolean
  initialEdit?: ImportTransactionEdit
  onClose: () => void
  onSave: (edit: ImportTransactionEdit) => void
  categories: TransactionCategory[]
}) {
  const [description, setDescription] = useState(initialEdit?.description ?? row.description)
  const [category, setCategory] = useState(initialEdit ? (initialEdit.category ?? '') : (row.category ?? ''))
  const [shares, setShares] = useState(
    (initialEdit?.owed ?? []).map((share, id) => ({ ...share, id })),
  )
  const [nextId, setNextId] = useState(shares.length)
  const [error, setError] = useState<string | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (desktop) nameInput.current?.focus({ preventScroll: true })
  }, [desktop])
  const total = shares.reduce((sum, share) => sum + (cents(share.amount) || 0), 0)
  const remaining = cents(row.amount) - total
  const canSplit = row.direction === 'out' && row.cashflow_type === 'expense' && row.currency === 'EUR'
  const options = getTransactionCategoryOptions(row.direction, row.cashflow_type, categories, row.category ?? '')

  function setShare(id: number, field: 'person' | 'amount', value: string) {
    setShares((items) => items.map((item) => item.id === id ? { ...item, [field]: value } : item))
  }

  function save() {
    const owed = shares.map(({ person, amount }) => ({
      person: person.trim(),
      amount: amount.replace(',', '.'),
    }))
    if (!description.trim()) {
      setError('Enter a description.')
    } else if (owed.some((share) => !share.person || !/^\d+(?:\.\d{1,2})?$/.test(share.amount) || cents(share.amount) <= 0)) {
      setError('Enter a person and a positive amount for each share.')
    } else if (new Set(owed.map((share) => share.person.toLocaleLowerCase())).size !== owed.length) {
      setError('Use each person only once.')
    } else if (owed.reduce((sum, share) => sum + cents(share.amount), 0) > cents(row.amount)) {
      setError('Owed shares exceed the expense amount.')
    } else {
      onSave({ row_number: row.row_number, description: description.trim(), category: category.trim() || null, owed })
    }
  }

  const actions = <>
    <Button onClick={onClose}>Cancel</Button>
    <Button variant="primary" type="submit" form="import-transaction-editor">Save changes</Button>
  </>
  const fields = <form id="import-transaction-editor" className="import-transaction-editor" onSubmit={(event) => {
    event.preventDefault()
    save()
  }}>
      <div><Badge tone="accent">{formatMoney(row.amount, row.currency)}</Badge></div>
      <label>Description<input ref={nameInput} value={description} maxLength={255} onChange={(event) => setDescription(event.target.value)} /></label>
      <CategorySelect label="Category" value={category} onChange={setCategory} options={options} allowCreate={false} placeholder="Uncategorised" />
      <p className="muted small">Original: {row.raw_description}</p>
      {row.original_amount && row.original_currency && row.original_currency !== row.currency && (
        <p className="muted small">Statement amount: {formatMoney(row.original_amount, row.original_currency)}</p>
      )}
      {canSplit && <fieldset className="import-share-fieldset">
        <legend>Split expense</legend>
        {shares.map((share, i) => <div className="import-share-row" key={share.id}>
          <label>Person<input aria-label={`Person ${i + 1}`} value={share.person} maxLength={100} onChange={(event) => setShare(share.id, 'person', event.target.value)} /></label>
          <label>Amount owed<input aria-label={`Amount owed ${i + 1}`} inputMode="decimal" value={share.amount} onChange={(event) => setShare(share.id, 'amount', event.target.value.replace(',', '.'))} /></label>
          <Button size="sm" onClick={() => setShares((items) => items.filter((item) => item.id !== share.id))}>Remove</Button>
        </div>)}
        <Button size="sm" disabled={shares.length >= 25} onClick={() => {
          setShares((items) => [...items, { id: nextId, person: '', amount: '' }])
          setNextId((id) => id + 1)
        }}>Add person</Button>
        {shares.length > 0 && <div className="import-split-summary">
          <strong>Your share {formatMoney(remaining / 100, row.currency)}</strong>
          <strong className="import-shared-text">Owed {formatMoney(total / 100, row.currency)}</strong>
        </div>}
      </fieldset>}
      {error && <p className="status status-error" role="alert">{error}</p>}
    </form>

  if (desktop) {
    return <aside className="import-inline-editor" aria-label="Edit transaction">
      <h3>Edit transaction</h3>
      {fields}
      <div className="action-group">{actions}</div>
    </aside>
  }

  return <Modal title="Edit transaction" onClose={onClose} footer={actions}>{fields}</Modal>
}
