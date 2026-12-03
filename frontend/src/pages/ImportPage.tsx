import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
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
  InvestmentEvent,
  Transaction,
} from '../types/api'
import { formatDate } from '../utils/format'
import { Badge, Button, EmptyState, Icon, Modal, PageHeader } from '../components/ui'
import type { BadgeTone } from '../components/ui'
import { formatSource, toSentenceCase } from '../utils/badgeLabels'
import {
  Building2,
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
const HIDDEN_BATCH_SOURCES = ['legacy_excel', 'legacy_excel_wealth']

const SOURCE_UPLOAD_HELP: Record<string, { accept: string; description: string }> = {
  revolut: { accept: '.csv', description: 'Revolut CSV, maximum 5 MB' },
  activobank: { accept: '.xlsx', description: 'ActivoBank XLSX, maximum 10 MB' },
  trading212: { accept: '.csv', description: 'Trading 212 CSV, maximum 5 MB' },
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

function hasPendingFx(
  rows: Array<{ is_duplicate: boolean; fx_rate_source: string | null }>,
) {
  return rows.some((row) => !row.is_duplicate && row.fx_rate_source === 'pending')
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

export function ImportPage() {
  const [source, setSource] = useState(SOURCES[0])
  const [file, setFile] = useState<File | null>(null)
  const previewRequest = useRef(0)
  const [isPreviewing, setIsPreviewing] = useState(false)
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
  const hasBlockingPendingFxRows =
    hasPendingFx(newTransactions) ||
    blockingPendingFxEventRows.length > 0
  const hasUnresolvedDeposits = unresolvedDepositRows.length > 0
  const uncategorisedRows = newTransactions.filter((row) =>
    !row.category?.trim() && row.fx_rate_source !== 'pending',
  ).length
  const needsAttentionCount = (preview?.rows_invalid ?? 0)
    + pendingFxTransactionRows.length + blockingPendingFxEventRows.length
    + unresolvedDepositRows.length + uncategorisedRows
  const canReview = rowsToImportCount > 0 && !hasBlockingPendingFxRows
  const uncategorisedLabel = uncategorisedRows === 1
    ? '1 new transaction is'
    : `${uncategorisedRows} new transactions are`
  const canCommit = Boolean(
    file &&
    preview?.preview_id &&
    rowsToImportCount > 0 &&
    !hasBlockingPendingFxRows &&
    isCommitConfirmed &&
    !isCommitting,
  )
  const visibleBatches = batches.filter(
    (batch) => !HIDDEN_BATCH_SOURCES.includes(batch.source),
  )
  const importHistoryTotals = visibleBatches.reduce(
    (totals, batch) => ({
      rowsTotal: totals.rowsTotal + batch.rows_total,
      rowsInserted: totals.rowsInserted + batch.rows_inserted,
      rowsSkipped: totals.rowsSkipped + batch.rows_skipped,
    }),
    { rowsTotal: 0, rowsInserted: 0, rowsSkipped: 0 },
  )

  async function loadBatches() {
    setHistoryError(null)
    setIsBatchesLoading(true)

    try {
      setBatches(await listImportBatches())
    } catch (caughtError: unknown) {
      setHistoryError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Failed to load import history',
      )
    } finally {
      setIsBatchesLoading(false)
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
    setIsCommitConfirmed(false)
    setReviewBatch(null)
    setMessage(null)
    setError(null)
  }

  async function handlePreview() {
    if (!file) {
      setError('Choose a file first.')
      return
    }

    resetPreview()
    const request = previewRequest.current
    setIsPreviewing(true)

    try {
      const result = await previewImport(source, file)
      if (request === previewRequest.current) setPreview(result)
    } catch (caughtError: unknown) {
      if (request === previewRequest.current) {
        setError(caughtError instanceof Error ? caughtError.message : 'Failed to preview import')
      }
    } finally {
      if (request === previewRequest.current) setIsPreviewing(false)
    }
  }

  async function handleCommit() {
    if (isCommitting) {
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
      const result = await commitImport(source, file, preview.preview_id)
      if (result.transactions_inserted > 0) {
        const direction = newTransactions.some((row) => row.direction === 'out') ? 'out' : 'in'
        setReviewBatch({ id: result.import_batch_id, direction })
      }
      setMessage('Import committed.')
      setPreview(null)
      setIsCommitConfirmed(false)
      setSelectedBatch(null)
      setBatchTransactions([])
      setBatchInvestmentEvents([])
      loadBatches()
    } catch (caughtError: unknown) {
      if (caughtError instanceof ApiError && [404, 409, 410].includes(caughtError.status ?? 0)) {
        resetPreview()
        setError(`${caughtError.message}. Preview the file again before committing.`)
      } else {
        setError(caughtError instanceof Error ? caughtError.message : 'Failed to commit import')
      }
    } finally {
      setIsCommitting(false)
    }
  }


  async function handleSelectBatch(batch: ImportBatch) {
    setError(null)
    setMessage(null)
    setSelectedBatch(batch)
    setBatchTransactions([])
    setBatchInvestmentEvents([])
    setBatchRowsError(null)
    setIsLoadingBatchRows(true)

    const [transactionsResult, investmentEventsResult] = await Promise.allSettled([
      listImportBatchTransactions(batch.id),
      listImportBatchInvestmentEvents(batch.id),
    ])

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
    if (!rollback?.impact || rollback.impact.blockers.length || isRollingBack) return
    const { batch, impact } = rollback
    setIsRollingBack(true)
    setError(null)
    setMessage(null)

    try {
      await deleteImportBatch(batch.id,
        impact.transactions + impact.investment_events + impact.owed_items + impact.wealth_snapshots,
      )
      closeRollback()
      setReviewBatch((value) => value?.id === batch.id ? null : value)
      setMessage(`Import batch ${batch.id} rolled back.`)

      if (selectedBatch?.id === batch.id) {
        setSelectedBatch(null)
        setBatchTransactions([])
        setBatchInvestmentEvents([])
      }

      loadBatches()
    } catch (caughtError: unknown) {
      setRollback({ batch, error: caughtError instanceof Error ? caughtError.message : 'Failed to roll back import.' })
    } finally {
      setIsRollingBack(false)
    }
  }

  return (
    <section className="import-page">
      <PageHeader
        title="Import CSV/XLSX"
        description="Preview first, check duplicates, then commit only the new rows."
      />

      <div className="panel-card import-upload-panel">
        <div className="section-header">
          <div>
            <h2>Upload file</h2>
            <p className="muted small">
              Supported sources: Revolut, ActivoBank, and Trading 212.
            </p>
          </div>
        </div>

        <div className="form-row">
          <label>
            Source
            <select
              value={source}
              disabled={isCommitting}
              onChange={(event) => {
                setSource(event.target.value)
                resetPreview()
              }}
            >
              {SOURCES.map((item) => (
                <option key={item} value={item}>
                  {formatSource(item)}
                </option>
              ))}
            </select>
          </label>

          <label>
            File
            <input
              type="file"
              disabled={isCommitting}
              accept={SOURCE_UPLOAD_HELP[source].accept}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                resetPreview()
              }}
            />
          </label>
        </div>

        {file && (
          <p className="file-help">
            Selected file: <strong>{file.name}</strong>
          </p>
        )}
        <p className="muted small">
          Accepted file: {SOURCE_UPLOAD_HELP[source].description}. Files are validated before preview.
        </p>

        <div className="action-group">
          <Button
            type="button"
            variant="primary"
            iconLeft={FileSearch}
            onClick={handlePreview}
            loading={isPreviewing}
            disabled={isCommitting}
          >
            Preview file
          </Button>
        </div>
      </div>

      <StatusMessage error={error} message={message} />
      {reviewBatch && (
        <div className="action-group">
          <Link className="ui-button ui-button-secondary ui-button-md" to={getImportBatchReviewPath(reviewBatch.id, reviewBatch.direction)}>
            Review imported transactions
          </Link>
        </div>
      )}


      {preview && (
        <section className="panel-card import-preview-panel">
          <div className="section-header">
            <div>
              <h2>Preview summary</h2>
              <p className="muted small">
                Review the rows below before committing this import.
              </p>
            </div>
          </div>

          <div className="summary-grid import-summary-grid">
            <article className="summary-card">
              <h2>New rows</h2>
              <strong>{rowsToImportCount}</strong>
            </article>
            <article className="summary-card">
              <h2>Duplicates skipped</h2>
              <strong>{preview.rows_duplicates}</strong>
            </article>
            <article className="summary-card">
              <h2>Needs attention</h2>
              <strong>{needsAttentionCount}</strong>
            </article>
            <article className="summary-card">
              <h2>Total rows</h2>
              <strong>{preview.rows_total}</strong>
            </article>
            <article className="summary-card">
              <h2>Valid</h2>
              <strong>{preview.rows_valid}</strong>
            </article>
            <article className="summary-card">
              <h2>Transactions</h2>
              <strong>{newTransactions.length}</strong>
            </article>
            <article className="summary-card">
              <h2>Investment events</h2>
              <strong>{newInvestmentEvents.length}</strong>
            </article>
            <article className="summary-card">
              <h2>Invalid</h2>
              <strong>{preview.rows_invalid}</strong>
            </article>
          </div>

          <div className={`import-decision-card ${
            canReview ? 'import-decision-ready' : 'import-decision-blocked'
          }`}>
            <div>
              <h3>{canReview ? 'Ready to commit' : 'Review required'}</h3>
              <p>
                {canReview
                  ? 'Confirm your review below to import the new rows.'
                  : hasBlockingPendingFxRows
                    ? 'Resolve the blocking EUR conversions before importing.'
                    : 'There are no new rows to import.'}
              </p>
            </div>
            <strong>{rowsToImportCount}</strong>
          </div>

          {rowsToImportCount === 0 && (
            <p className="status status-error">
              This file has no new rows to import. It may already have been imported.
            </p>
          )}

          {hasBlockingPendingFxRows && (
            <p className="status status-error">
              Historical EUR conversion could not be resolved for every row. Commit is disabled.
              Transaction rows: {pendingFxTransactionRows.join(', ') || 'none'}.
              Investment event rows: {blockingPendingFxEventRows.join(', ') || 'none'}.
            </p>
          )}

          {!hasBlockingPendingFxRows && hasUnresolvedDeposits && (
            <p className="status status-info">
              Trading 212 deposits remain explicitly unresolved until matched to their exact EUR bank transfers.
              Deposit rows: {unresolvedDepositRows.join(', ') || 'none'}.
            </p>
          )}

          {uncategorisedRows > 0 && (
            <p className="status status-info">
              {uncategorisedLabel} missing a category. You can categorise them in Activity after import.
            </p>
          )}

          <PreviewTransactionsTable
            title="Transactions to import"
            transactions={newTransactions}
          />

          <PreviewInvestmentEventsTable
            title="Investment events to import"
            events={newInvestmentEvents}
          />

          <PreviewTransactionsTable
            title="Duplicate transaction rows"
            transactions={duplicateTransactions}
          />

          <PreviewInvestmentEventsTable
            title="Duplicate investment event rows"
            events={duplicateInvestmentEvents}
          />

          <InvalidRowsTable rows={preview.invalid_rows} />

          <div className="import-commit-panel">
            <div>
              <h2>Commit reviewed import</h2>
              <p className="muted small">
                This will save only the non-duplicate rows shown above.
              </p>
            </div>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={isCommitConfirmed}
                onChange={(event) => setIsCommitConfirmed(event.target.checked)}
              />
              I reviewed this exact preview and understand that {rowsToImportCount} new rows will be saved.
            </label>
            <Button
              type="button"
              variant="primary"
              iconLeft={Upload}
              loading={isCommitting}
              onClick={handleCommit}
              disabled={!canCommit}
            >
              {isCommitting ? 'Committing…' : `Commit ${rowsToImportCount} rows`}
            </Button>
          </div>
        </section>
      )}

      <section className="panel-card import-history-panel">
        <div className="section-header import-history-header">
          <div>
            <h2>Import history</h2>
            <p className="muted small">
              Review committed imports, inspect their transactions, or rollback a batch if needed.
            </p>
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

        <div className="summary-grid import-history-summary-grid">
          <article className="summary-card">
            <h2>Batches</h2>
            <strong>{visibleBatches.length}</strong>
          </article>
          <article className="summary-card">
            <h2>Total rows</h2>
            <strong>{importHistoryTotals.rowsTotal}</strong>
          </article>
          <article className="summary-card import-summary-card-primary">
            <h2>Inserted</h2>
            <strong>{importHistoryTotals.rowsInserted}</strong>
          </article>
          <article className="summary-card">
            <h2>Skipped</h2>
            <strong>{importHistoryTotals.rowsSkipped}</strong>
          </article>
        </div>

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
      </section>

      {rollback && (
        <Modal
          title="Roll back this import?"
          onClose={closeRollback}
          isCloseDisabled={isRollingBack}
          footer={<>
            <Button onClick={closeRollback} disabled={isRollingBack}>Cancel</Button>
            {rollback.error && <Button onClick={() => void openRollback(rollback.batch)}>Reload impact</Button>}
            <Button
              variant="danger"
              loading={isRollingBack}
              disabled={!rollback.impact || rollback.impact.blockers.length > 0}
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

      {selectedBatch && (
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
