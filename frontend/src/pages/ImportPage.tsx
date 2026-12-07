import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../api/client'
import { listTransactionCategories } from '../api/transactionCategories'
import { ImportTransactionReview } from '../components/import/ImportTransactionReview'
import { getImportBatchReviewPath } from '../utils/transactionFilterUrl'
import {
  commitImport,
  deleteImportBatch,
  listImportBatches,
  listImportBatchInvestmentEvents,
  listImportBatchTransactions,
  previewImport,
  previewImportBatchRollback,
} from '../api/imports'
import { StatusMessage } from '../components/StatusMessage'
import { TransactionTable } from '../components/TransactionTable'
import {
  BatchInvestmentEventsTable,
  InvalidRowsTable,
  PreviewInvestmentEventsTable,
  PreviewTransactionsTable,
} from '../components/import/ImportPreviewTables'
import type {
  Direction,
  ImportBatch,
  ImportBatchRollbackPreview,
  ImportPreviewInvestmentEvent,
  ImportPreviewResponse,
  ImportTransactionEdit,
  TransactionCategory,
  InvestmentEvent,
  Transaction,
} from '../types/api'
import { formatDate } from '../utils/format'
import { Badge, Button, EmptyState, Icon, Modal, PageHeader } from '../components/ui'
import type { BadgeTone } from '../components/ui'
import { formatSource, toSentenceCase } from '../utils/badgeLabels'
import {
  Building2,
  Check,
  FileUp,
  Eye,
  FileSearch,
  History,
  RefreshCw,
  Smartphone,
  TrendingUp,
  Undo2,
  Upload,
} from 'lucide-react'
import type { IconComponent } from '../components/ui'

const SOURCES = ['revolut', 'activobank', 'trading212']
const IMPORT_STEPS = ['file', 'review', 'confirm', 'done'] as const
const HIDDEN_BATCH_SOURCES = ['legacy_excel', 'legacy_excel_wealth']

const SOURCE_UPLOAD_HELP: Record<string, { accept: string; description: string }> = {
  revolut: { accept: '.csv,.pdf', description: 'CSV or PDF · Up to 5 MB' },
  activobank: { accept: '.xlsx,.pdf', description: 'XLSX or PDF · Up to 10 MB' },
  trading212: { accept: '.csv', description: 'CSV · Up to 5 MB' },
}

const SOURCE_ICON: Record<string, IconComponent> = {
  revolut: Smartphone,
  activobank: Building2,
  trading212: TrendingUp,
}

/* Tones mirror the groupings `panels-import.css` already encoded: committed,
   completed and imported were green; rolled back, deleted and failed were red.
   `success` is the only value the backend actually writes (the ImportBatch
   model default); the rest are kept because the CSS anticipated them. It was
   missing from the green group, so every successful import rendered a neutral
   grey badge. */
const BATCH_STATUS_TONE: Record<string, BadgeTone> = {
  success: 'positive',
  committed: 'positive',
  completed: 'positive',
  imported: 'positive',
  rolled_back: 'negative',
  deleted: 'negative',
  failed: 'negative',
  pending: 'warning',
}

function getBatchStatusTone(status: string): BadgeTone {
  return BATCH_STATUS_TONE[status] ?? 'neutral'
}

function getPendingFxRowNumbers(
  rows: Array<{ row_number: number; is_duplicate: boolean; fx_rate_source: string | null }>,
) {
  return rows
    .filter((row) => !row.is_duplicate && row.fx_rate_source === 'pending')
    .map((row) => row.row_number)
}

function canRemainUnresolved(
  event: ImportPreviewInvestmentEvent,
) {
  return (
    event.event_type === 'deposit' &&
    event.funding_source === 'activobank' &&
    event.funding_match_status === 'unmatched'
  )
}

function recoverPreviewEdits(
  previous: ImportPreviewResponse,
  refreshed: ImportPreviewResponse,
  edits: Record<number, ImportTransactionEdit>,
) {
  const priorByRow = new Map(previous.transactions.map((row) => [row.row_number, row]))
  const currentByHash = new Map(refreshed.transactions.filter((row) => !row.is_duplicate)
    .map((row) => [row.dedupe_hash, row]))
  const kept: Record<number, ImportTransactionEdit> = {}
  for (const edit of Object.values(edits)) {
    const prior = priorByRow.get(edit.row_number)
    const current = prior ? currentByHash.get(prior.dedupe_hash) : undefined
    if (prior && current && prior.amount === current.amount && prior.currency === current.currency
      && prior.cashflow_type === current.cashflow_type && prior.direction === current.direction) {
      kept[current.row_number] = { ...edit, row_number: current.row_number }
    }
  }
  return kept
}

export function ImportPage() {
  const [source, setSource] = useState(SOURCES[0])
  const [file, setFile] = useState<File | null>(null)
  const [search, setSearch] = useSearchParams()
  const view = search.get('view') === 'history' ? 'history' : 'import'
  function setView(next: 'import' | 'history') {
    setSearch(next === 'history' ? { view: 'history' } : {})
  }
  const [step, setStep] = useState<'file' | 'review' | 'confirm' | 'done'>('file')
  const [edits, setEdits] = useState<Record<number, ImportTransactionEdit>>({})
  const [categories, setCategories] = useState<TransactionCategory[]>([])
  const [hasInvestments, setHasInvestments] = useState(false)
  const previewRequest = useRef(0)
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [needsFreshPreview, setNeedsFreshPreview] = useState(false)
  const [reviewBatch, setReviewBatch] = useState<{ id: number; direction: Direction } | null>(null)
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null)
  const [batches, setBatches] = useState<ImportBatch[]>([])
  const [rollback, setRollback] = useState<{
    batch: ImportBatch
    impact?: ImportBatchRollbackPreview
    error?: string
  } | null>(null)
  const [isRollingBack, setIsRollingBack] = useState(false)
  const rollbackRequest = useRef(0)
  const rollbackInFlight = useRef(false)
  const historyRequest = useRef(0)
  const batchRowsRequest = useRef(0)
  const [selectedBatch, setSelectedBatch] = useState<ImportBatch | null>(null)
  const [batchTransactions, setBatchTransactions] = useState<Transaction[]>([])
  const [batchInvestmentEvents, setBatchInvestmentEvents] = useState<InvestmentEvent[]>([])
  const [isBatchesLoading, setIsBatchesLoading] = useState(true)
  const [isLoadingBatchRows, setIsLoadingBatchRows] = useState(false)
  const [isCommitting, setIsCommitting] = useState(false)
  const [isCommitConfirmed, setIsCommitConfirmed] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [batchRowsError, setBatchRowsError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const previewInvestmentEvents = preview?.investment_events ?? []
  const newTransactions = preview?.transactions.filter(
    (transaction) => !transaction.is_duplicate,
  ) ?? []
  const duplicateTransactions = preview?.transactions.filter(
    (transaction) => transaction.is_duplicate,
  ) ?? []
  const newInvestmentEvents = previewInvestmentEvents.filter(
    (event) => !event.is_duplicate,
  )
  const duplicateInvestmentEvents = previewInvestmentEvents.filter(
    (event) => event.is_duplicate,
  )
  const newTransactionHashes = new Set(newTransactions.map((row) => row.dedupe_hash))
  const newEventHashes = new Set(newInvestmentEvents.map((row) => row.dedupe_hash))
  const alreadyImportedTransactions = duplicateTransactions.filter((row) => !newTransactionHashes.has(row.dedupe_hash))
  const alreadyImportedEvents = duplicateInvestmentEvents.filter((row) => !newEventHashes.has(row.dedupe_hash))
  const repeatedTransactions = duplicateTransactions.filter((row) => newTransactionHashes.has(row.dedupe_hash))
  const repeatedEvents = duplicateInvestmentEvents.filter((row) => newEventHashes.has(row.dedupe_hash))
  const alreadyImportedCount = alreadyImportedTransactions.length + alreadyImportedEvents.length
  const repeatedCount = repeatedTransactions.length + repeatedEvents.length
  const rowsToImportCount = newTransactions.length + newInvestmentEvents.length
  const pendingFxTransactionRows = getPendingFxRowNumbers(newTransactions)
  const unresolvedDepositRows = newInvestmentEvents
    .filter(
      (event) =>
        event.fx_rate_source === 'pending' &&
        canRemainUnresolved(event),
    )
    .map((event) => event.row_number)
  const blockingPendingFxEventRows = newInvestmentEvents
    .filter(
      (event) =>
        event.fx_rate_source === 'pending' &&
        !canRemainUnresolved(event),
    )
    .map((event) => event.row_number)
  const blockingFxCount = pendingFxTransactionRows.length + blockingPendingFxEventRows.length
  const hasBlockingPendingFxRows = blockingFxCount > 0
  const readyCount = rowsToImportCount - blockingFxCount
  const attentionCount = (preview?.rows_invalid ?? 0) + blockingFxCount + repeatedCount
  const hasUnresolvedDeposits = unresolvedDepositRows.length > 0
  const canReview = rowsToImportCount > 0 && !hasBlockingPendingFxRows
  const draftEdits = Object.values(edits)
  const owedShares = draftEdits.reduce((sum, edit) => sum + edit.owed.length, 0)
  const renamedRows = newTransactions.filter((row) =>
    edits[row.row_number] && edits[row.row_number].description !== row.description,
  ).length
  const canCommit = Boolean(
    file &&
    preview?.preview_id &&
    rowsToImportCount > 0 &&
    !hasBlockingPendingFxRows &&
    !needsFreshPreview &&
    !isPreviewing &&
    isCommitConfirmed &&
    !isCommitting,
  )
  const visibleBatches = batches.filter(
    (batch) => !HIDDEN_BATCH_SOURCES.includes(batch.source),
  )
  async function loadBatches() {
    const request = ++historyRequest.current
    setHistoryError(null)
    setIsBatchesLoading(true)

    try {
      const items = await listImportBatches()
      if (request === historyRequest.current) setBatches(items)
    } catch (caughtError: unknown) {
      if (request !== historyRequest.current) return
      setHistoryError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Failed to load import history',
      )
    } finally {
      if (request === historyRequest.current) setIsBatchesLoading(false)
    }
  }

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadBatches()
    }, 0)

    return () => window.clearTimeout(timeoutId)
  }, [])

  function resetPreview() {
    previewRequest.current += 1
    setIsPreviewing(false)
    setPreview(null)
    setNeedsFreshPreview(false)
    setStep('file')
    setEdits({})
    setIsCommitConfirmed(false)
    setReviewBatch(null)
    setHasInvestments(false)
    setMessage(null)
    setError(null)
  }

  async function handlePreview(refresh = false) {
    if (!file) {
      setError('Choose a file first.')
      return
    }

    if (refresh) {
      setError(null)
      setMessage(null)
      setIsCommitConfirmed(false)
    } else {
      resetPreview()
    }
    const request = ++previewRequest.current
    setIsPreviewing(true)

    try {
      const result = await previewImport(source, file)
      if (request === previewRequest.current) {
        if (refresh && preview) {
          const kept = recoverPreviewEdits(preview, result, edits)
          const missing = Object.keys(edits).length - Object.keys(kept).length
          setEdits(kept)
          setMessage(missing > 0
            ? `Preview refreshed. ${missing} edited ${missing === 1 ? 'row was' : 'rows were'} changed or already imported. Review those rows again.`
            : Object.keys(kept).length ? 'Preview refreshed. Your edits were kept.' : 'Preview refreshed.')
        }
        setPreview(result)
        setNeedsFreshPreview(false)
        setStep('review')
        void listTransactionCategories({ active_only: true, limit: 500 })
          .then((items) => { if (request === previewRequest.current) setCategories(items) })
          .catch(() => { if (request === previewRequest.current) setCategories([]) })
      }
    } catch (caughtError: unknown) {
      if (request === previewRequest.current) {
        setError(caughtError instanceof Error ? caughtError.message : 'Failed to preview import')
      }
    } finally {
      if (request === previewRequest.current) setIsPreviewing(false)
    }
  }

  async function handleCommit() {
    if (isCommitting || needsFreshPreview || isPreviewing) {
      return
    }

    if (!file) {
      setError('Choose a file first.')
      return
    }

    if (!preview?.preview_id) {
      setError('Preview the file before committing it.')
      return
    }

    if (rowsToImportCount === 0) {
      setError('There are no new rows to import.')
      return
    }

    if (hasBlockingPendingFxRows) {
      setError('This import has unresolved FX rows. Resolve EUR conversion before committing.')
      return
    }

    if (!isCommitConfirmed) {
      setError('Confirm that you reviewed the exact preview before committing.')
      return
    }

    setError(null)
    setMessage(null)
    setIsCommitting(true)

    try {
      const result = draftEdits.length
        ? await commitImport(source, file, preview.preview_id, draftEdits)
        : await commitImport(source, file, preview.preview_id)
      if (result.transactions_inserted > 0) {
        const direction = newTransactions.some((row) => row.direction === 'out') ? 'out' : 'in'
        setReviewBatch({ id: result.import_batch_id, direction })
      }
      setHasInvestments(result.investment_events_inserted > 0)
      setStep('done')
      setMessage(null)
      setPreview(null)
      setIsCommitConfirmed(false)
      clearBatchRows()
      void loadBatches()
    } catch (caughtError: unknown) {
      if (caughtError instanceof ApiError && [404, 409, 410].includes(caughtError.status ?? 0)) {
        setStep('review')
        setNeedsFreshPreview(true)
        setIsCommitConfirmed(false)
        setError(`${caughtError.message}. Preview the file again before committing.`)
      } else {
        setError(caughtError instanceof Error ? caughtError.message : 'Failed to commit import')
      }
    } finally {
      setIsCommitting(false)
    }
  }


  function clearBatchRows() {
    batchRowsRequest.current += 1
    setSelectedBatch(null)
    setBatchTransactions([])
    setBatchInvestmentEvents([])
    setBatchRowsError(null)
    setIsLoadingBatchRows(false)
  }

  async function handleSelectBatch(batch: ImportBatch) {
    setError(null)
    setMessage(null)
    await loadBatchRows(batch)
  }

  async function loadBatchRows(batch: ImportBatch) {
    const request = ++batchRowsRequest.current
    setSelectedBatch(batch)
    setBatchTransactions([])
    setBatchInvestmentEvents([])
    setBatchRowsError(null)
    setIsLoadingBatchRows(true)

    const [transactionsResult, investmentEventsResult] = await Promise.allSettled([
      listImportBatchTransactions(batch.id),
      listImportBatchInvestmentEvents(batch.id),
    ])

    if (request !== batchRowsRequest.current) return
    const rowErrors: string[] = []

    if (transactionsResult.status === 'fulfilled') {
      setBatchTransactions(transactionsResult.value)
    } else {
      rowErrors.push('Transaction rows could not be loaded.')
    }

    if (investmentEventsResult.status === 'fulfilled') {
      setBatchInvestmentEvents(investmentEventsResult.value)
    } else {
      rowErrors.push('Investment event rows could not be loaded.')
    }

    if (rowErrors.length > 0) {
      setBatchRowsError(rowErrors.join(' '))
    }

    setIsLoadingBatchRows(false)
  }

  function dismissRollback() {
    if (!rollbackInFlight.current) closeRollback()
  }

  function closeRollback() {
    rollbackRequest.current += 1
    setRollback(null)
  }

  async function openRollback(batch: ImportBatch) {
    const request = ++rollbackRequest.current
    setRollback({ batch })
    try {
      const impact = await previewImportBatchRollback(batch.id)
      if (request === rollbackRequest.current) setRollback({ batch, impact })
    } catch (reason) {
      if (request === rollbackRequest.current) {
        setRollback({ batch, error: reason instanceof Error ? reason.message : 'Could not load rollback impact.' })
      }
    }
  }

  async function handleDeleteBatch() {
    if (!rollback?.impact || rollback.impact.blockers.length || rollbackInFlight.current) return
    const { batch, impact } = rollback
    rollbackInFlight.current = true
    setIsRollingBack(true)
    setError(null)
    setMessage(null)

    try {
      await deleteImportBatch(batch.id,
        impact.transactions + impact.investment_events + impact.owed_items + impact.wealth_snapshots,
      )
      closeRollback()
      removeBatchFromView(batch.id)
      setMessage(`Import batch ${batch.id} rolled back.`)
    } catch (caughtError: unknown) {
      setRollback({ batch, error: caughtError instanceof Error ? caughtError.message : 'Failed to roll back import.' })
      if (caughtError instanceof ApiError && caughtError.status === 404) {
        removeBatchFromView(batch.id)
      } else if (selectedBatch?.id === batch.id) {
        void loadBatchRows(batch)
      }
    } finally {
      rollbackInFlight.current = false
      setIsRollingBack(false)
      void loadBatches()
    }
  }

  function removeBatchFromView(batchId: number) {
    setBatches((items) => items.filter((item) => item.id !== batchId))
    setReviewBatch((value) => value?.id === batchId ? null : value)
    if (selectedBatch?.id === batchId) clearBatchRows()
  }

  return (
    <section className="import-page">
      <PageHeader title="Import" />
      <nav className="import-view-tabs" aria-label="Import sections">
        <Link to="/import" aria-current={view === 'import' ? 'page' : undefined}>New import</Link>
        <Link to="/import?view=history" aria-current={view === 'history' ? 'page' : undefined}>
          <Icon icon={History} aria-hidden="true" /> History
        </Link>
      </nav>
      <StatusMessage error={error} message={message} />

      {view === 'import' && <div className="import-workflow">
        <ol className="import-steps" aria-label="Import progress">
          {IMPORT_STEPS.map((value, index) => {
            const completed = index < IMPORT_STEPS.indexOf(step)
            return (
              <li key={value} aria-current={step === value ? 'step' : undefined} data-completed={completed || undefined}>
                <span className="import-step-number" aria-hidden="true">
                  {completed ? <Icon icon={Check} size={14} /> : index + 1}
                </span>
                {toSentenceCase(value)}
              </li>
            )
          })}
        </ol>
        {step === 'file' && <section className="panel-card import-upload-panel">
          <fieldset className="import-source-fieldset">
            <legend>Choose a source</legend>
            <div className="import-source-options">
              {SOURCES.map((item) => (
                <label key={item} className="import-source-option">
                  <input type="radio" name="import-source" value={item} checked={source === item} onChange={() => {
                    setSource(item)
                    setFile(null)
                    resetPreview()
                  }} />
                  <Icon icon={SOURCE_ICON[item]} size={20} aria-hidden="true" />
                  <span className="import-source-label">
                    <strong>{formatSource(item)}</strong>
                    <small>{SOURCE_UPLOAD_HELP[item].description.split(' · ')[0]}</small>
                  </span>
                  {source === item && <Icon icon={Check} aria-hidden="true" className="import-source-check" />}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="import-file-picker" data-has-file={Boolean(file)}>
            <input key={source} type="file" aria-label="File" accept={SOURCE_UPLOAD_HELP[source].accept} onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              resetPreview()
            }} />
            <span className="import-file-icon"><Icon icon={file ? Check : FileUp} size={24} aria-hidden="true" /></span>
            <span className="import-file-copy">
              <strong>{file ? file.name : 'Choose a file'}</strong>
              <small>{file ? 'Ready to preview' : SOURCE_UPLOAD_HELP[source].description}</small>
            </span>
            {file && <span className="import-file-change">Change file</span>}
          </label>

          <div className="action-group import-step-actions">
            <Button variant="accent" size="lg" iconLeft={FileSearch} requiresOnline onClick={() => void handlePreview()} loading={isPreviewing} disabled={!file}>
              Preview file
            </Button>
          </div>
        </section>}

        {preview && step === 'review' && <section className="panel-card import-preview-panel import-review-workspace">
          <div className="section-header">
            <div><h2>{source === 'trading212' ? 'Review Trading 212' : 'Review statement'}</h2><p className="muted small">{file?.name}</p></div>
          </div>
          <div className="import-confirm-summary" aria-label="Preview row counts" role="group">
            <Badge tone={readyCount ? 'positive' : 'neutral'}>New · {readyCount}</Badge>
            <Badge>Already imported · {alreadyImportedCount}</Badge>
            <Badge tone={attentionCount ? 'warning' : 'neutral'}>Needs attention · {attentionCount}</Badge>
          </div>
          {!rowsToImportCount && <p className="status status-info">No new rows to import. Choose another file to start a new import.</p>}
          {hasBlockingPendingFxRows && <div className="status status-error" role="alert">
            <p>EUR conversion is required before importing. Check these rows, then refresh the preview after the conversion is available.</p>
            {pendingFxTransactionRows.length > 0 && <p>Transaction rows: {pendingFxTransactionRows.join(', ')}</p>}
            {blockingPendingFxEventRows.length > 0 && <p>Investment event rows: {blockingPendingFxEventRows.join(', ')}</p>}
          </div>}
          {!hasBlockingPendingFxRows && hasUnresolvedDeposits && <p className="status status-warning">
            Deposits awaiting a bank match can still be imported. Review them later in Investments (rows {unresolvedDepositRows.join(', ')}).
          </p>}
          {alreadyImportedCount > 0 && <details className="import-skipped">
            <summary>Already imported ({alreadyImportedCount})</summary>
            <p className="muted small">Each row below matches an existing record. Vault skips them automatically.</p>
            <PreviewTransactionsTable title="Duplicate transactions" transactions={alreadyImportedTransactions} />
            <PreviewInvestmentEventsTable title="Duplicate investment events" events={alreadyImportedEvents} />
          </details>}
          {repeatedCount > 0 && <details className="import-skipped">
            <summary>Duplicates in this file ({repeatedCount})</summary>
            <p className="muted small">Each row below matches another row in this file and will be skipped. Check the original statement if you expected a separate record.</p>
            <PreviewTransactionsTable title="Repeated transactions" transactions={repeatedTransactions} />
            <PreviewInvestmentEventsTable title="Repeated investment events" events={repeatedEvents} />
          </details>}
          {preview.rows_invalid > 0 && <details className="import-skipped" open>
            <summary>Invalid rows ({preview.rows_invalid})</summary>
            <p className="muted small">Vault skips these rows. Correct the source file and preview it again to import them.</p>
            <InvalidRowsTable rows={preview.invalid_rows} />
          </details>}
          {newTransactions.some((row) => !(edits[row.row_number] ? edits[row.row_number].category : row.category)) &&
            <p className="muted small">Uncategorised transactions can be imported and categorised later in Activity.</p>}
          <div inert={isPreviewing}>
            <ImportTransactionReview key={preview.preview_id} rows={newTransactions} edits={edits} categories={categories}
              onSave={(edit) => setEdits((rows) => ({ ...rows, [edit.row_number]: edit }))} />
          </div>
          <PreviewInvestmentEventsTable title="Investment events" events={newInvestmentEvents} />
          <div className="action-group import-step-actions">
            <Button variant="ghost" size="lg" onClick={() => {
              if (draftEdits.length && !window.confirm('Discard your changes and choose another file?')) return
              setFile(null)
              resetPreview()
            }}>Choose file</Button>
            {needsFreshPreview || hasBlockingPendingFxRows ? (
              <Button variant="accent" size="lg" loading={isPreviewing} requiresOnline onClick={() => void handlePreview(true)}>
                Refresh preview
              </Button>
            ) : (
              <Button variant="accent" size="lg" disabled={!canReview || isPreviewing} onClick={() => {
                setIsCommitConfirmed(false)
                setStep('confirm')
              }}>Continue</Button>
            )}
          </div>
        </section>}

        {preview && step === 'confirm' && <section className="panel-card import-preview-panel import-review-workspace">
          <h2>Confirm import</h2>
          <div className="import-confirm-summary">
            <Badge tone="positive">{rowsToImportCount} new</Badge>
            {newTransactions.length > 0 && <Badge>{newTransactions.length} transactions</Badge>}
            {newInvestmentEvents.length > 0 && <Badge>{newInvestmentEvents.length} investment events</Badge>}
            {renamedRows > 0 && <Badge>{renamedRows} renamed</Badge>}
            {owedShares > 0 && <Badge>{owedShares} owed {owedShares === 1 ? 'share' : 'shares'}</Badge>}
            {alreadyImportedCount > 0 && <Badge>{alreadyImportedCount} already imported</Badge>}
            {repeatedCount > 0 && <Badge tone="warning">{repeatedCount} repeated and skipped</Badge>}
            {preview.rows_invalid > 0 && <Badge tone="warning">{preview.rows_invalid} invalid and skipped</Badge>}
          </div>
          <label className="checkbox-label">
            <input type="checkbox" checked={isCommitConfirmed} disabled={isCommitting}
              onChange={(event) => setIsCommitConfirmed(event.target.checked)} />
            Confirm reviewed rows
          </label>
          <div className="action-group import-step-actions">
            <Button variant="ghost" size="lg" onClick={() => setStep('review')} disabled={isCommitting}>Back</Button>
            <Button variant="accent" size="lg" iconLeft={Upload} loading={isCommitting} requiresOnline onClick={handleCommit} disabled={!canCommit}>
              Import {rowsToImportCount} {rowsToImportCount === 1 ? 'row' : 'rows'}
            </Button>
          </div>
        </section>}

        {step === 'done' && <section className="panel-card import-review-workspace">
          <div><Badge tone="positive">Import complete</Badge></div>
          <h2>{file?.name}</h2>
          <div className="action-group">
            {reviewBatch && <Link className="ui-button ui-button-secondary ui-button-md" to={getImportBatchReviewPath(reviewBatch.id, reviewBatch.direction)}>
              Review in Activity
            </Link>}
            {hasInvestments && <Link className="ui-button ui-button-accent ui-button-md" to="/investments">Open Investments</Link>}
            <Button onClick={() => setView('history')}>Open history</Button>
            <Button onClick={() => { setFile(null); resetPreview() }}>Import another file</Button>
          </div>
        </section>}
      </div>}

      {view === 'history' && <section className="panel-card import-history-panel">
        <div className="section-header import-history-header">
          <div>
            <h2>Import history</h2>
          </div>
          <Button
            type="button"
            size="sm"
            iconLeft={RefreshCw}
            loading={isBatchesLoading}
            onClick={loadBatches}
            disabled={isBatchesLoading}
          >
            {isBatchesLoading ? 'Loading history…' : 'Refresh history'}
          </Button>
        </div>

        {historyError && (
          <p className="status status-error" role="alert">
            Import history could not be refreshed: {historyError}
          </p>
        )}

        <div className="table-wrap import-history-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Batch</th>
                <th>Source</th>
                <th>File</th>
                <th>Imported</th>
                <th>Total</th>
                <th>Inserted</th>
                <th>Skipped</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {isBatchesLoading && visibleBatches.length === 0 && (
                <tr>
                  <td colSpan={9} className="empty-state">
                    Loading import history...
                  </td>
                </tr>
              )}

              {!isBatchesLoading && !historyError && visibleBatches.length === 0 && (
                <tr>
                  <td colSpan={9}>
                    <EmptyState
                      size="sm"
                      icon={History}
                      title="No import history yet."
                      description="Preview and commit a CSV/XLSX file to create the first batch."
                    />
                  </td>
                </tr>
              )}

              {visibleBatches.map((batch) => (
                <tr key={batch.id}>
                  <td>#{batch.id}</td>
                  <td>
                    <span className="import-source-row">
                      <Icon
                        icon={SOURCE_ICON[batch.source] ?? Upload}
                        size={16}
                        aria-hidden="true"
                      />
                      <Badge>{formatSource(batch.source)}</Badge>
                    </span>
                  </td>
                  <td>
                    <span className="import-history-filename">{batch.filename}</span>
                  </td>
                  <td>{formatDate(batch.imported_at)}</td>
                  <td>{batch.rows_total}</td>
                  <td>{batch.rows_inserted}</td>
                  <td>{batch.rows_skipped}</td>
                  <td>
                    <Badge tone={getBatchStatusTone(batch.status)}>
                      {toSentenceCase(batch.status)}
                    </Badge>
                  </td>
                  <td>
                    <div className="action-group import-history-actions">
                      {batch.rows_inserted > 0 && (
                        <Link className="ui-button ui-button-secondary ui-button-sm" to={getImportBatchReviewPath(batch.id)}>
                          Review in Activity
                        </Link>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        iconLeft={selectedBatch?.id === batch.id ? RefreshCw : Eye}
                        onClick={() => handleSelectBatch(batch)}
                      >
                        {selectedBatch?.id === batch.id ? 'Refresh' : 'View rows'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        iconLeft={Undo2}
                        className="import-history-rollback-button"
                        onClick={() => void openRollback(batch)}
                      >
                        Rollback
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}

      {rollback && (
        <Modal
          title="Roll back this import?"
          onClose={dismissRollback}
          isCloseDisabled={isRollingBack}
          footer={<>
            <Button onClick={dismissRollback} disabled={isRollingBack}>Cancel</Button>
            {rollback.error && <Button onClick={() => void openRollback(rollback.batch)}>Reload impact</Button>}
            <Button
              variant="danger"
              loading={isRollingBack}
              disabled={!rollback.impact || rollback.impact.blockers.length > 0}
              requiresOnline
              onClick={() => void handleDeleteBatch()}
            >
              Roll back import
            </Button>
          </>}
        >
          <p className="import-rollback-file"><strong>{rollback.batch.filename}</strong> · Imported {formatDate(rollback.batch.imported_at)}</p>
          {rollback.error && <p className="status status-error" role="alert">{rollback.error}</p>}
          {!rollback.impact && !rollback.error && <p role="status">Checking which records would be removed…</p>}
          {rollback.impact && (
            <>
              <dl className="import-rollback-counts">
                <div><dt>Transactions</dt><dd>{rollback.impact.transactions}</dd></div>
                <div><dt>Investment events</dt><dd>{rollback.impact.investment_events}</dd></div>
                {rollback.impact.owed_items > 0 && <div><dt>Owed items</dt><dd>{rollback.impact.owed_items}</dd></div>}
                {rollback.impact.wealth_snapshots > 0 && <div><dt>Wealth snapshots</dt><dd>{rollback.impact.wealth_snapshots}</dd></div>}
              </dl>
              {rollback.impact.blockers.length > 0 ? (
                <ul className="status status-error">{rollback.impact.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
              ) : (
                <p className="muted small">Rolling back removes these records and the batch from import history.</p>
              )}
            </>
          )}
        </Modal>
      )}

      {view === 'history' && selectedBatch && (
        <section className="review-section">
          <div className="section-header">
            <div>
              <h2>Batch #{selectedBatch.id} rows</h2>
              <p className="muted small">
                {selectedBatch.filename} · {selectedBatch.source} · imported {formatDate(selectedBatch.imported_at)}
              </p>
            </div>
          </div>

          {batchRowsError && (
            <p className="status status-error" role="alert">
              {batchRowsError}
            </p>
          )}

          {isLoadingBatchRows ? (
            <p className="muted" role="status">
              Loading batch rows...
            </p>
          ) : (
            <div className="import-batch-detail-grid">
              <section>
                <div className="section-header">
                  <div>
                    <h2>Transactions</h2>
                    <p className="muted small">{batchTransactions.length} rows</p>
                  </div>
                </div>
                <TransactionTable transactions={batchTransactions} />
              </section>

              <BatchInvestmentEventsTable events={batchInvestmentEvents} />
            </div>
          )}
        </section>
      )}
    </section>
  )
}
