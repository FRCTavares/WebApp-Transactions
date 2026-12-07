import type { FormEvent } from "react"
import { Link } from "react-router"
import { Download, Plus } from 'lucide-react'
import { StatusMessage } from "../StatusMessage"
import { GlobalPeriodSelector } from "../GlobalPeriodSelector"
import { Button, PageHeader, SegmentedControl } from "../ui"
import {
  TransactionFilters,
  type TransactionFilterState,
} from "../TransactionFilters"
import {
  TransactionForm,
  type TransactionFormState,
} from "../TransactionForm"
import {
  TransactionTable,
  type TransactionTableRow,
} from "../TransactionTable"
import type {
  Direction,
  ImportBatch,
  OwedItem,
  Transaction,
  TransactionCategory,
  TransactionDeletionPreview,
  TransactionLinkedOwedDeletionStrategy,
} from "../../types/api"
import { TransactionCreateOwedSection } from "./TransactionCreateOwedSection"
import { TransactionCreateRepaymentSection } from "./TransactionCreateRepaymentSection"
import { TransactionDeleteDialog } from "./TransactionDeleteDialog"
import { TransactionEditDialog } from "./TransactionEditDialog"
import {
  TransactionOwedSplitDialog,
  type OwedSplitRowState,
} from "./TransactionOwedSplitDialog"

export type TransactionsPageViewProps = {
  direction: Direction
  error: string | null
  message: string | null
  dataWarning: string | null
  isTransactionsLoading: boolean
  isBatchReview: boolean
  isMonthlyReview: boolean
  onExitReviewScope: () => void
  onSelectMonth: (month: string) => void
  onlyUncategorised: boolean
  batch: ImportBatch | null
  bulkReview?: {
    onlyUncategorised: boolean
    onToggleUncategorised: (checked: boolean) => void
    selectedIds: number[]
    onToggleSelection: (id: number) => void
    onClear: () => void
    category: string
    onCategoryChange: (value: string) => void
    options: string[]
    busy: boolean
    error: string | null
    onSave: () => void
  }
  batchPage: number
  hasNextBatchPage: boolean
  onBatchPageChange: (page: number) => void
  filters: TransactionFilterState
  categoryOptions: TransactionCategory[]
  form: TransactionFormState
  editForm: TransactionFormState
  transactions: TransactionTableRow[]
  editingTransaction: Transaction | null
  deleteDraftTransaction: Transaction | null
  deletePreview: TransactionDeletionPreview | null
  deletePreviewError: string | null
  isDeletePreviewLoading: boolean
  owedDraftTransaction: TransactionTableRow | null
  isCreateFormOpen: boolean
  isCreateOwedEnabled: boolean
  createOwedRows: OwedSplitRowState[]
  owedPersonOptions: string[]
  isCreateRepaymentEnabled: boolean
  repaymentPerson: string
  repaymentPersonOptions: string[]
  repaymentItems: OwedItem[]
  repaymentAllocations: Record<number, string>
  repaymentUnallocatedCategory: string
  isSavingEdit: boolean
  isDeletingTransaction: boolean
  owedRows: OwedSplitRowState[]
  owedPaymentTransactions: Transaction[]
  owedPaymentAvailableAmounts: Record<number, string>
  owedLeftoverItemsByPerson: Record<string, OwedItem[]>
  isCreatingOwedItem: boolean
  onDirectionChange: (direction: Direction) => void
  onExportCsv: () => void
  onResetCreateForm: () => void
  onSetCreateFormOpen: (isOpen: boolean) => void
  onFilterChange: (
    field: keyof TransactionFilterState,
    value: string | boolean,
  ) => void
  onClearFilters: () => void
  onCreateSubmit: (event: FormEvent<HTMLFormElement>) => void
  onFormChange: (
    field: keyof TransactionFormState,
    value: string,
  ) => void
  onToggleCreateOwed: (isEnabled: boolean) => void
  onAddCreateOwedRow: () => void
  onRemoveCreateOwedRow: (rowId: string) => void
  onUpdateCreateOwedRow: <K extends keyof OwedSplitRowState>(
    rowId: string,
    field: K,
    value: OwedSplitRowState[K],
  ) => void
  onToggleCreateRepayment: (isEnabled: boolean) => void
  onRepaymentPersonChange: (person: string) => void
  onRepaymentAllocationChange: (
    owedItemId: number,
    amount: string,
  ) => void
  onRepaymentUnallocatedCategoryChange: (category: string) => void
  onStartEdit: (transaction: Transaction) => void
  onDelete: (transaction: Transaction) => void
  onMarkOwed: (transaction: TransactionTableRow) => void
  onEditFormChange: (
    field: keyof TransactionFormState,
    value: string,
  ) => void
  onSaveEdit: () => void
  onCancelEdit: () => void
  onCancelDelete: () => void
  onConfirmDelete: (
    strategy: TransactionLinkedOwedDeletionStrategy | null,
    replacementPerson: string | null,
  ) => void
  onCloseOwedDialog: () => void
  onAddOwedRow: () => void
  onRemoveOwedRow: (rowId: string) => void
  onUpdateOwedRow: <K extends keyof OwedSplitRowState>(
    rowId: string,
    field: K,
    value: OwedSplitRowState[K],
  ) => void
  onOwedLeftoverAllocationChange: (
    rowId: string,
    owedItemId: number,
    amount: string,
  ) => void
  onCreateOwedItems: () => void
  getRemainingOwedAmount: (
    transaction: TransactionTableRow,
  ) => number
  getSelectedOwedPaymentTransaction: (
    row: OwedSplitRowState,
  ) => Transaction | null
}

export function TransactionsPageView(props: TransactionsPageViewProps) {
  return (
    <section className={`app-page transactions-page transactions-page-${props.direction}`}>
      <PageHeader
        title={props.isBatchReview ? "Review imported transactions" : props.isMonthlyReview ? "Categorise transactions" : props.direction === 'in' ? 'Money In' : 'Money Out'}
        meta={
          <SegmentedControl
            label="Transaction direction"
            options={[
              { value: 'out', label: 'Money Out' },
              { value: 'in', label: 'Money In' },
            ]}
            value={props.direction}
            onChange={props.onDirectionChange}
            size="sm"
          />
        }
        actions={
          <>
            {!props.isBatchReview && <GlobalPeriodSelector selectedMonth={props.filters.month} onSelectMonth={props.onSelectMonth} />}
            <span className="desktop-only">
              <Button
                type="button"
                iconLeft={Download}
                requiresOnline
                onClick={props.onExportCsv}
                disabled={props.isBatchReview && (props.isTransactionsLoading || Boolean(props.error))}
              >
                Export CSV
              </Button>
            </span>
            {!props.isBatchReview && <Button
              type="button"
              variant="primary"
              iconLeft={props.isCreateFormOpen ? undefined : Plus}
              onClick={() => {
                if (props.isCreateFormOpen) {
                  props.onResetCreateForm()
                  props.onSetCreateFormOpen(false)
                  return
                }
                props.onSetCreateFormOpen(true)
              }}
            >
              {props.isCreateFormOpen ? 'Close' : 'Add'}
            </Button>}
          </>
        }
      />
      <StatusMessage error={props.error} message={props.message} />
      {props.isBatchReview && (
        <div className="panel-card">
          {props.batch && <strong>{props.batch.filename}</strong>}
          <p>All statement dates are included. Use filters to narrow the results.</p>
          <div className="action-group">
            <Link className="ui-button ui-button-secondary ui-button-sm" to="/import?view=history">Back to import history</Link>
            <Link className="ui-button ui-button-ghost ui-button-sm" to="/transactions">Exit batch review</Link>
          </div>
        </div>
      )}

      {props.isMonthlyReview && (
        <div className="panel-card">
          <p>Uncategorised transactions for the selected month. Open a transaction to set its category.</p>
          <div className="action-group">
            <Link className="ui-button ui-button-secondary ui-button-sm" to="/dashboard">Back to dashboard</Link>
            <Link className="ui-button ui-button-ghost ui-button-sm" to={props.direction === 'in' ? '/transactions?direction=in' : '/transactions'}>Show all transactions</Link>
          </div>
        </div>
      )}

      {props.dataWarning && (
        <p className="status status-info" role="status">
          {props.dataWarning}
        </p>
      )}

      <TransactionFilters
        direction={props.direction}
        isBatchReview={props.isBatchReview}
        onlyUncategorised={props.onlyUncategorised}
        filters={props.filters}
        categoryOptions={props.categoryOptions}
        onChange={props.onFilterChange}
        onClear={props.onClearFilters}
        onExitScope={props.onExitReviewScope}
      />
      {props.bulkReview && !props.error && (
        <section className="panel-card transaction-bulk-review" aria-label="Bulk categorisation">
          <label className="checkbox-label">
            <input type="checkbox" checked={props.bulkReview.onlyUncategorised}
              disabled={props.bulkReview.busy}
              onChange={(event) => props.bulkReview?.onToggleUncategorised(event.target.checked)}
            />
            Uncategorised only
          </label>
          {props.bulkReview.selectedIds.length > 0 && (
            <>
              <p role="status"><strong>{props.bulkReview.selectedIds.length} selected</strong></p>
              <div className="action-group">
                <label>
                  <span>Category for selected transactions</span>
                  <select value={props.bulkReview.category} disabled={props.bulkReview.busy}
                    onChange={(event) => props.bulkReview?.onCategoryChange(event.target.value)}
                  >
                    <option value="">Choose category</option>
                    {props.bulkReview.options.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <Button variant="primary" loading={props.bulkReview.busy}
                  disabled={!props.bulkReview.category} requiresOnline onClick={props.bulkReview.onSave}
                >
                  Apply category
                </Button>
                <Button variant="ghost" disabled={props.bulkReview.busy} onClick={props.bulkReview.onClear}>
                  Clear selection
                </Button>
              </div>
              {props.bulkReview.options.length === 0 && <p className="muted small">No active category is compatible with every selected transaction.</p>}
              {props.bulkReview.error && <p className="status status-error" role="alert">{props.bulkReview.error}</p>}
            </>
          )}
        </section>
      )}

      {props.isCreateFormOpen ? (
        <TransactionForm
          title={`Add ${props.direction === 'in' ? 'Money In' : 'Money Out'}`}
          form={props.form}
          submitLabel="Save"
          direction={props.direction}
          onSubmit={props.onCreateSubmit}
          onChange={props.onFormChange}
          categoryOptions={props.categoryOptions}
          onCancel={() => {
            props.onResetCreateForm()
            props.onSetCreateFormOpen(false)
          }}
        >
          {props.direction === 'out' ? (
            <TransactionCreateOwedSection
              isEnabled={props.isCreateOwedEnabled}
              rows={props.createOwedRows}
              transactionAmount={props.form.amount}
              personOptions={props.owedPersonOptions}
              currency="EUR"
              onToggle={props.onToggleCreateOwed}
              onAddRow={props.onAddCreateOwedRow}
              onRemoveRow={props.onRemoveCreateOwedRow}
              onUpdateRow={props.onUpdateCreateOwedRow}
            />
          ) : (
            <TransactionCreateRepaymentSection
              isEnabled={props.isCreateRepaymentEnabled}
              person={props.repaymentPerson}
              personOptions={props.repaymentPersonOptions}
              items={props.repaymentItems}
              allocations={props.repaymentAllocations}
              transactionAmount={props.form.amount}
              unallocatedCategory={props.repaymentUnallocatedCategory}
              currency="EUR"
              onToggle={props.onToggleCreateRepayment}
              onPersonChange={props.onRepaymentPersonChange}
              onAllocationChange={props.onRepaymentAllocationChange}
              onUnallocatedCategoryChange={props.onRepaymentUnallocatedCategoryChange}
            />
          )}
        </TransactionForm>
      ) : null}
      {props.isTransactionsLoading && props.transactions.length === 0 ? (
        <p className="status status-info" role="status" aria-live="polite">
          Loading transactions...
        </p>
      ) : (
        <TransactionTable
          transactions={props.transactions}
          selection={props.bulkReview && {
            ids: props.bulkReview.selectedIds,
            toggle: props.bulkReview.onToggleSelection,
            disabled: props.bulkReview.busy,
          }}
          onEdit={props.onStartEdit}
          onDelete={props.onDelete}
          onMarkOwed={props.direction === 'out' ? props.onMarkOwed : undefined}
          categoryOptions={props.categoryOptions}
        />
      )}
      {(props.isBatchReview || props.isMonthlyReview) && !props.error && (props.batchPage > 0 || props.hasNextBatchPage) && (
        <nav className="action-group" aria-label={props.isBatchReview ? "Imported transaction pages" : "Uncategorised transaction pages"}>
          <Button disabled={props.isTransactionsLoading || props.batchPage === 0} onClick={() => props.onBatchPageChange(props.batchPage - 1)}>
            Previous page
          </Button>
          <span>Page {props.batchPage + 1}</span>
          <Button disabled={props.isTransactionsLoading || !props.hasNextBatchPage} onClick={() => props.onBatchPageChange(props.batchPage + 1)}>
            Next page
          </Button>
        </nav>
      )}
      {props.editingTransaction && (
        <TransactionEditDialog
          transaction={props.editingTransaction}
          form={props.editForm}
          categoryOptions={props.categoryOptions}
          isSaving={props.isSavingEdit}
          onChange={props.onEditFormChange}
          onSave={props.onSaveEdit}
          onCancel={props.onCancelEdit}
        />
      )}
      {props.deleteDraftTransaction && (
        <TransactionDeleteDialog
          transaction={props.deleteDraftTransaction}
          preview={props.deletePreview}
          previewError={props.deletePreviewError}
          isPreviewLoading={props.isDeletePreviewLoading}
          isDeleting={props.isDeletingTransaction}
          onCancel={props.onCancelDelete}
          onConfirm={props.onConfirmDelete}
        />
      )}
      {props.owedDraftTransaction && (
        <TransactionOwedSplitDialog
          transaction={props.owedDraftTransaction}
          rows={props.owedRows}
          paymentTransactions={props.owedPaymentTransactions}
          paymentAvailableAmounts={props.owedPaymentAvailableAmounts}
          isCreating={props.isCreatingOwedItem}
          onClose={props.onCloseOwedDialog}
          onAddRow={props.onAddOwedRow}
          onRemoveRow={props.onRemoveOwedRow}
          onUpdateRow={props.onUpdateOwedRow}
          onLeftoverAllocationChange={props.onOwedLeftoverAllocationChange}
          leftoverItemsByPerson={props.owedLeftoverItemsByPerson}
          onCreate={props.onCreateOwedItems}
          getRemainingOwedAmount={props.getRemainingOwedAmount}
          getSelectedPaymentTransaction={props.getSelectedOwedPaymentTransaction}
        />
      )}
    </section>
  )
}
