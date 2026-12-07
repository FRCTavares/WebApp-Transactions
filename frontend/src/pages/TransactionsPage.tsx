import { TransactionsPageView } from '../components/transactions/TransactionsPageView'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import {
  bulkUpdateTransactionCategory,
  createTransactionWithOwed,
  deleteTransaction,
  deleteTransactionWithLinkedOwed,
  exportTransactionsCsv,
  getTransactionDeletionPreview,
  listTransactions,
  updateTransaction,
} from '../api/transactions'
import { getImportBatch } from '../api/imports'
import { getTransactionCategoryOptions } from '../constants/categories'
import type { TransactionFilterState } from '../components/TransactionFilters'
import type { TransactionFormState } from '../components/TransactionForm'
import { listTransactionCategories } from '../api/transactionCategories'
import { usePeriod } from '../hooks/usePeriod'
import { useOwedSplitDialog } from '../hooks/useOwedSplitDialog'
import { useCreateOwedAndRepayment } from '../hooks/useCreateOwedAndRepayment'
import type {
  Direction,
  ImportBatch,
  Transaction,
  TransactionCategory,
  TransactionDeletionPreview,
  TransactionLinkedOwedDeletionStrategy,
} from '../types/api'
import { buildCreateTransactionWithOwedPayload } from '../utils/transactionFinancialCommandPayloads'
import {
  downloadBlob,
  getExportFilename,
  getFormStateFromTransaction,
  getInitialFormState,
  getMonthDateRange,
  getRemainingOwedAmount,
  getTransactionsForDisplay,
  sortTransactionsForDisplay,
} from '../utils/transactionPageHelpers'
import { buildTransactionFilterUrl, getFiltersFromUrl, getImportBatchId } from '../utils/transactionFilterUrl'

const BATCH_PAGE_SIZE = 100

export function TransactionsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const batch = searchParams.get('batch')
  return (
    <TransactionsScope
      key={batch === null ? 'activity' : `batch:${batch}`}
      searchParams={searchParams}
      setSearchParams={setSearchParams}
    />
  )
}

function TransactionsScope({ searchParams, setSearchParams }: {
  searchParams: URLSearchParams
  setSearchParams: ReturnType<typeof useSearchParams>[1]
}) {
  const { monthKey } = usePeriod()
  const batchParam = searchParams.get('batch')
  const isBatchReview = batchParam !== null
  const batchId = getImportBatchId(batchParam)
  const onlyUncategorised = searchParams.get('uncategorised') === 'true'
  const isMonthlyReview = !isBatchReview && onlyUncategorised
  const isPaginatedReview = isBatchReview || isMonthlyReview
  const periodMonth = getFiltersFromUrl(searchParams).month || monthKey
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkCategory, setBulkCategory] = useState('')
  const [isSavingCategories, setIsSavingCategories] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [batch, setBatch] = useState<ImportBatch | null>(null)
  const [batchPage, setBatchPage] = useState(0)
  const [hasNextBatchPage, setHasNextBatchPage] = useState(false)
  const listRequest = useRef(0)
  const deletePreviewRequestIdRef = useRef(0)
  const direction: Direction = searchParams.get('direction') === 'in' ? 'in' : 'out'
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const filterTimerRef = useRef<number | null>(null)
  useEffect(() => () => {
    listRequest.current += 1
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
  }, [])

  useEffect(() => {
    if (batchId === null) return
    let active = true
    getImportBatch(batchId).then((value) => {
      if (active) setBatch(value)
    }).catch(() => {
      // The scoped transaction request reports unavailable batches.
    })
    return () => { active = false }
  }, [batchId])
  const [filters, setFilters] = useState<TransactionFilterState>(() =>
    getFiltersFromUrl(searchParams),
  )
  const [form, setForm] = useState<TransactionFormState>(() => getInitialFormState(direction, periodMonth))
  const [editForm, setEditForm] = useState<TransactionFormState>(() => getInitialFormState(direction, periodMonth))
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dataWarning, setDataWarning] = useState<string | null>(null)
  const [isTransactionsLoading, setIsTransactionsLoading] = useState(true)
  const [categoryOptions, setCategoryOptions] = useState<TransactionCategory[]>([])
  const [deleteDraftTransaction, setDeleteDraftTransaction] = useState<Transaction | null>(null)
  const [deletePreview, setDeletePreview] = useState<TransactionDeletionPreview | null>(null)
  const [deletePreviewError, setDeletePreviewError] = useState<string | null>(null)
  const [isDeletePreviewLoading, setIsDeletePreviewLoading] = useState(false)
  const [isDeletingTransaction, setIsDeletingTransaction] = useState(false)
  const [isSavingEdit, setIsSavingEdit] = useState(false)

  const {
    isCreateOwedEnabled,
    createOwedRows,
    owedPersonOptions,
    isCreateRepaymentEnabled,
    repaymentPerson,
    repaymentPersonOptions,
    repaymentItems,
    repaymentAllocations,
    repaymentUnallocatedCategory,
    setRepaymentUnallocatedCategory,
    resetCreateOwedAndRepaymentState,
    toggleCreateOwedEnabled,
    updateCreateOwedRow,
    addCreateOwedRow,
    removeCreateOwedRow,
    toggleCreateRepaymentEnabled,
    updateRepaymentPerson,
    updateRepaymentAllocation,
    getParsedCreateRepaymentAllocations,
    getParsedCreateOwedRows,
  } = useCreateOwedAndRepayment({
    direction,
    onWarning: (warning) => setDataWarning(warning),
    onError: setError,
  })

  const {
    owedDraftTransaction,
    owedPaymentTransactions,
    owedPaymentAvailableAmounts,
    isCreatingOwedItem,
    owedRows,
    owedLeftoverItemsByPerson,
    openOwedDialog,
    closeOwedDialog,
    updateOwedRow,
    updateOwedLeftoverAllocation,
    addOwedRow,
    removeOwedRow,
    getSelectedOwedPaymentTransaction,
    createOwedItemsFromDialog,
  } = useOwedSplitDialog({
    filters,
    monthKey,
    onError: setError,
    onMessage: setMessage,
    reloadTransactions: () => loadTransactions(),
  })

  function getRequestFilters(activeFilters: TransactionFilterState) {
    const monthDateRange = getMonthDateRange(
      isBatchReview ? '' : activeFilters.month || monthKey,
    )
    return {
      direction,
      ...(batchId !== null ? { import_batch_id: batchId } : {}),
      ...(onlyUncategorised ? { uncategorised_only: true } : {}),
      cashflow_type: activeFilters.cashflowType || undefined,
      search: activeFilters.search || undefined,
      category: onlyUncategorised ? undefined : activeFilters.category || undefined,
      source: activeFilters.source || undefined,
      date_from: activeFilters.dateFrom || monthDateRange.dateFrom || undefined,
      date_to: activeFilters.dateTo || monthDateRange.dateTo || undefined,
    }
  }

  function loadTransactions(activeFilters = filters, page = batchPage) {
    const request = ++listRequest.current
    setError(null)
    if (isPaginatedReview) {
      clearSelection()
      setTransactions([])
      setHasNextBatchPage(false)
      if (isBatchReview && batchId === null) {
        setError('This import batch link is invalid.')
        setIsTransactionsLoading(false)
        return
      }
    }
    setIsTransactionsLoading(true)

    listTransactions({
      ...getRequestFilters(activeFilters),
      ...(isPaginatedReview ? { limit: BATCH_PAGE_SIZE + 1, offset: page * BATCH_PAGE_SIZE } : { limit: 500 }),
    })
      .then((rows) => {
        if (request !== listRequest.current) return
        setTransactions(isPaginatedReview ? rows.slice(0, BATCH_PAGE_SIZE) : rows)
        setHasNextBatchPage(isPaginatedReview && rows.length > BATCH_PAGE_SIZE)
      })
      .catch((caughtError: unknown) => {
        if (request === listRequest.current) {
          setError(caughtError instanceof Error ? caughtError.message : 'Failed to load transactions')
        }
      })
      .finally(() => {
        if (request === listRequest.current) setIsTransactionsLoading(false)
      })
  }

  async function handleExportCsv() {
    if (isBatchReview && batchId === null) return
    setError(null)
    setMessage(null)

    try {
      const blob = await exportTransactionsCsv({
        ...getRequestFilters(filters),
        limit: 50000,
      })
      downloadBlob(blob, getExportFilename(direction))
      setMessage('CSV export downloaded.')
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to export transactions')
    }
  }

  useEffect(() => {
    if (filterTimerRef.current !== null) {
      window.clearTimeout(filterTimerRef.current)
      filterTimerRef.current = null
    }
    const timeoutId = window.setTimeout(() => {
      const current = getFiltersFromUrl(searchParams)
      setFilters(current)
      setBatchPage(0)
      loadTransactions(current, 0)
    }, 0)
    return () => {
      window.clearTimeout(timeoutId)
      listRequest.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, monthKey])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setForm(getInitialFormState(direction, periodMonth))
      setEditForm(getInitialFormState(direction, periodMonth))
      setDataWarning(null)
      setEditingTransaction(null)
      setIsCreateFormOpen(false)
      deletePreviewRequestIdRef.current += 1
      setDeleteDraftTransaction(null)
      setDeletePreview(null)
      setDeletePreviewError(null)
      setIsDeletePreviewLoading(false)
      resetCreateOwedAndRepaymentState()

      listTransactionCategories({ active_only: true, limit: 500 })
        .then(setCategoryOptions)
        .catch(() => {
          setDataWarning('Category options could not be refreshed.')
        })
    }, 0)

    return () => {
      window.clearTimeout(timeoutId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction, periodMonth, onlyUncategorised])

  function updateForm(field: keyof TransactionFormState, value: string) {
    setForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }))
  }

  function resetCreateFormState() {
    setForm(getInitialFormState(direction, periodMonth))
    resetCreateOwedAndRepaymentState()
  }

  function loadCategoryOptions() {
    listTransactionCategories({ active_only: true, limit: 500 })
      .then(setCategoryOptions)
      .catch(() => {
        setDataWarning('Category options could not be refreshed.')
      })
  }

  // Filters apply as they change; typing in the search box waits for a short pause.
  function updateFilters(field: keyof TransactionFilterState, value: string | boolean) {
    const next = { ...filters, [field]: value }
    setFilters(next)
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    filterTimerRef.current = window.setTimeout(
      () => {
        filterTimerRef.current = null
        applyFilters(next)
      },
      field === 'search' ? 350 : 0,
    )
  }

  function selectActivityMonth(month: string) {
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    const next = { ...filters, month }
    setFilters(next)
    applyFilters(next)
  }

  function clearFilters() {
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    const initialFilters = { ...getFiltersFromUrl(new URLSearchParams()), month: filters.month }
    setFilters(initialFilters)
    applyFilters(initialFilters)
  }

  function applyFilters(next: TransactionFilterState) {
    const nextParams = buildTransactionFilterUrl(next, direction)
    if (batchParam !== null) nextParams.set('batch', batchParam)
    if (onlyUncategorised) nextParams.set('uncategorised', 'true')
    setSearchParams(nextParams, { replace: true })
  }

  function changeDirection(nextDirection: Direction) {
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    const nextParams = buildTransactionFilterUrl(filters, nextDirection)
    if (batchParam !== null) nextParams.set('batch', batchParam)
    if (onlyUncategorised) nextParams.set('uncategorised', 'true')
    setSearchParams(nextParams, { replace: true })
  }

  function clearSelection() {
    setSelectedIds([])
    setBulkCategory('')
    setBulkError(null)
  }

  function toggleSelection(id: number) {
    setBulkCategory('')
    setBulkError(null)
    setSelectedIds((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id])
  }

  const selectedTransactions = transactions.filter((row) => selectedIds.includes(row.id))
  const compatibleCategories = selectedTransactions.map((row) =>
    getTransactionCategoryOptions(row.direction, row.cashflow_type, categoryOptions),
  )
  const bulkOptions = (compatibleCategories[0] ?? []).filter((category) =>
    compatibleCategories.every((options) => options.some((option) => option.toLowerCase() === category.toLowerCase())),
  )

  async function saveBulkCategory() {
    if (batchId === null || !selectedIds.length || !bulkOptions.includes(bulkCategory) || isSavingCategories) return
    const request = listRequest.current
    setIsSavingCategories(true)
    setBulkError(null)
    setMessage(null)
    try {
      const { updated } = await bulkUpdateTransactionCategory(batchId, selectedIds, bulkCategory)
      if (request !== listRequest.current) return
      setMessage(updated === 1 ? 'Category updated for 1 transaction.' : `Category updated for ${updated} transactions.`)
      loadTransactions()
    } catch (reason) {
      if (request === listRequest.current) {
        setBulkError(reason instanceof Error ? reason.message : 'Could not update categories.')
      }
    } finally {
      setIsSavingCategories(false)
    }
  }

  function toggleUncategorised(checked: boolean) {
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    const next = new URLSearchParams(searchParams)
    next.delete('category')
    if (checked) next.set('uncategorised', 'true')
    else next.delete('uncategorised')
    setSearchParams(next, { replace: true })
  }

  function exitReviewScope() {
    if (filterTimerRef.current !== null) window.clearTimeout(filterTimerRef.current)
    const next = new URLSearchParams(searchParams)
    next.delete('batch')
    next.delete('uncategorised')
    setSearchParams(next)
  }

  function changeBatchPage(page: number) {
    setBatchPage(page)
    loadTransactions(filters, page)
  }

  function updateEditForm(field: keyof TransactionFormState, value: string) {
    setEditForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }))
  }

  async function createTransactionFromForm() {
    setError(null)
    setMessage(null)

    const amount = Math.abs(Number(form.amount))

    if (!form.date || !form.description || !amount) {
      setError('Date, description, and positive amount are required.')
      return
    }

    const parsedCreateOwedRows = getParsedCreateOwedRows(amount)

    if (parsedCreateOwedRows === null) {
      return
    }

    const parsedRepaymentAllocations = getParsedCreateRepaymentAllocations(amount)

    if (parsedRepaymentAllocations === null) {
      return
    }

    try {
      await createTransactionWithOwed(
        buildCreateTransactionWithOwedPayload({
          form,
          direction,
          amount,
          owedRows: parsedCreateOwedRows,
          isRepaymentEnabled: isCreateRepaymentEnabled,
          repaymentPerson,
          repaymentAllocations: parsedRepaymentAllocations,
          repaymentUnallocatedCategory,
        }),
      )

      resetCreateFormState()
      setIsCreateFormOpen(false)
      setMessage(
        direction === 'in' && isCreateRepaymentEnabled
          ? 'Transaction created and owed payment recorded.'
          : parsedCreateOwedRows.length > 0
            ? `Transaction created with ${parsedCreateOwedRows.length} owed split${parsedCreateOwedRows.length === 1 ? '' : 's'}.`
            : 'Transaction created.',
      )
      loadTransactions()
      loadCategoryOptions()
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to create transaction or owed split')
    }
  }

  function handleCreateTransactionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void createTransactionFromForm()
  }

  function handleStartEdit(transaction: Transaction) {
    setEditingTransaction(transaction)
    setEditForm(getFormStateFromTransaction(transaction))
    setIsCreateFormOpen(false)
    setError(null)
    setMessage(null)
  }

  function cancelEdit() {
    setEditingTransaction(null)
    setEditForm(getInitialFormState(direction, periodMonth))
  }

  async function saveEditFromForm() {
    if (!editingTransaction || isSavingEdit) {
      return
    }

    setError(null)
    setMessage(null)

    const amount = Math.abs(Number(editForm.amount))

    if (!editForm.date || !editForm.description || !amount) {
      setError('Date, description, and positive amount are required.')
      return
    }

    setIsSavingEdit(true)

    try {
      await updateTransaction(editingTransaction.id, {
        date: editForm.date,
        description: editForm.description,
        amount: amount.toFixed(2),
        cashflow_type: editForm.cashflow_type,
        category: editForm.category || null,
        notes: editForm.notes || null,
      })

      cancelEdit()
      setMessage('Transaction updated.')
      loadTransactions()
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to update transaction')
    } finally {
      setIsSavingEdit(false)
    }
  }

  function closeDeleteDialog() {
    deletePreviewRequestIdRef.current += 1
    setDeleteDraftTransaction(null)
    setDeletePreview(null)
    setDeletePreviewError(null)
    setIsDeletePreviewLoading(false)
  }

  async function handleDeleteTransaction(transaction: Transaction) {
    const requestId = deletePreviewRequestIdRef.current + 1
    deletePreviewRequestIdRef.current = requestId

    setDeleteDraftTransaction(transaction)
    setDeletePreview(null)
    setDeletePreviewError(null)
    setIsDeletePreviewLoading(true)
    setError(null)
    setMessage(null)

    try {
      const preview = await getTransactionDeletionPreview(
        transaction.id,
      )

      if (deletePreviewRequestIdRef.current !== requestId) {
        return
      }

      setDeletePreview(preview)
    } catch (caughtError: unknown) {
      if (deletePreviewRequestIdRef.current !== requestId) {
        return
      }

      setDeletePreviewError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Failed to inspect linked owed records',
      )
    } finally {
      if (deletePreviewRequestIdRef.current === requestId) {
        setIsDeletePreviewLoading(false)
      }
    }
  }

  async function confirmDeleteTransaction(
    strategy: TransactionLinkedOwedDeletionStrategy | null,
    replacementPerson: string | null,
  ) {
    if (
      !deleteDraftTransaction ||
      !deletePreview ||
      isDeletingTransaction
    ) {
      return
    }

    if (
      !deletePreview.normal_delete_allowed &&
      strategy === null
    ) {
      setDeletePreviewError(
        'Choose how to handle the linked owed obligations.',
      )
      return
    }

    if (
      strategy === 'preserve_owed' &&
      !replacementPerson?.trim()
    ) {
      setDeletePreviewError(
        'Choose who should owe you after deletion.',
      )
      return
    }

    setError(null)
    setMessage(null)
    setDeletePreviewError(null)
    setIsDeletingTransaction(true)

    try {
      if (deletePreview.normal_delete_allowed) {
        await deleteTransaction(deleteDraftTransaction.id)
        setMessage('Transaction deleted.')
      } else if (strategy !== null) {
        await deleteTransactionWithLinkedOwed(
          deleteDraftTransaction.id,
          {
            strategy,
            expected_owed_item_ids:
              deletePreview.linked_owed_items.map(
                (item) => item.id,
              ),
            expected_relationship_version:
              deletePreview.relationship_version,
            ...(strategy === 'preserve_owed'
              ? {
                  replacement_person:
                    replacementPerson?.trim() ?? '',
                }
              : {}),
          },
        )

        setMessage(
          strategy === 'preserve_owed'
            ? 'Transaction deleted and owed obligations preserved.'
            : 'Transaction and linked owed obligations deleted.',
        )
      }

      if (editingTransaction?.id === deleteDraftTransaction.id) {
        setEditingTransaction(null)
      }

      closeDeleteDialog()
      loadTransactions()
    } catch (caughtError: unknown) {
      setDeletePreviewError(
        caughtError instanceof Error
          ? caughtError.message
          : 'Failed to delete transaction',
      )
    } finally {
      setIsDeletingTransaction(false)
    }
  }

  const selectedMonth = filters.month || monthKey
  const displayTransactions = isPaginatedReview
    ? sortTransactionsForDisplay(transactions)
    : getTransactionsForDisplay(transactions, selectedMonth, filters.showFullyOwed)

  const viewProps = {
    direction, error, message, dataWarning, isTransactionsLoading,
    isBatchReview, isMonthlyReview, onlyUncategorised, batch, batchPage, hasNextBatchPage, onBatchPageChange: changeBatchPage,
    bulkReview: isBatchReview ? {
      onlyUncategorised, onToggleUncategorised: toggleUncategorised,
      selectedIds, onToggleSelection: toggleSelection, onClear: clearSelection,
      category: bulkCategory, onCategoryChange: setBulkCategory, options: bulkOptions,
      busy: isSavingCategories, error: bulkError, onSave: saveBulkCategory,
    } : undefined,
    filters, categoryOptions, form, editForm,
    transactions: displayTransactions,
    editingTransaction, deleteDraftTransaction, deletePreview,
    deletePreviewError, isDeletePreviewLoading, owedDraftTransaction,
    isCreateFormOpen, isCreateOwedEnabled, createOwedRows, owedPersonOptions,
    isCreateRepaymentEnabled, repaymentPerson, repaymentPersonOptions,
    repaymentItems, repaymentAllocations, repaymentUnallocatedCategory,
    isSavingEdit, isDeletingTransaction, owedRows, owedPaymentTransactions,
    owedPaymentAvailableAmounts, owedLeftoverItemsByPerson, isCreatingOwedItem,
    onDirectionChange: changeDirection,
    onExportCsv: handleExportCsv,
    onResetCreateForm: resetCreateFormState,
    onSetCreateFormOpen: setIsCreateFormOpen,
    onFilterChange: updateFilters,
    onSelectMonth: selectActivityMonth,
    onClearFilters: clearFilters,
    onExitReviewScope: exitReviewScope,
    onCreateSubmit: handleCreateTransactionSubmit,
    onFormChange: updateForm,
    onToggleCreateOwed: (isEnabled: boolean) => toggleCreateOwedEnabled(isEnabled, form.amount),
    onAddCreateOwedRow: addCreateOwedRow,
    onRemoveCreateOwedRow: removeCreateOwedRow, onUpdateCreateOwedRow: updateCreateOwedRow,
    onToggleCreateRepayment: toggleCreateRepaymentEnabled,
    onRepaymentPersonChange: updateRepaymentPerson,
    onRepaymentAllocationChange: updateRepaymentAllocation,
    onRepaymentUnallocatedCategoryChange: setRepaymentUnallocatedCategory,
    onStartEdit: handleStartEdit, onDelete: handleDeleteTransaction,
    onMarkOwed: openOwedDialog,
    onEditFormChange: updateEditForm,
    onSaveEdit: saveEditFromForm,
    onCancelEdit: cancelEdit,
    onCancelDelete: closeDeleteDialog,
    onConfirmDelete: confirmDeleteTransaction,
    onCloseOwedDialog: closeOwedDialog,
    onAddOwedRow: addOwedRow, onRemoveOwedRow: removeOwedRow,
    onUpdateOwedRow: updateOwedRow,
    onOwedLeftoverAllocationChange: updateOwedLeftoverAllocation,
    onCreateOwedItems: createOwedItemsFromDialog,
    getRemainingOwedAmount,
    getSelectedOwedPaymentTransaction,
  }

  return <TransactionsPageView {...viewProps} />
}
