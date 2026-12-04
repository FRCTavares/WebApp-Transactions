import { apiDelete, apiGet, apiPostForm } from './client'
import type {
  ImportBatch,
  ImportBatchRollbackPreview,
  ImportCommitResponse,
  ImportPreviewResponse,
  ImportTransactionEdit,
  InvestmentEvent,
  LegacyExcelWealthCommitResponse,
  LegacyExcelWealthPreviewResponse,
  Transaction,
} from '../types/api'

function buildImportForm(source: string, file: File) {
  const formData = new FormData()
  formData.append('source', source)
  formData.append('file', file)
  return formData
}

export function previewImport(source: string, file: File) {
  return apiPostForm<ImportPreviewResponse>(
    '/api/import/preview',
    buildImportForm(source, file),
  )
}

export function commitImport(
  source: string,
  file: File,
  previewId: string,
  edits: ImportTransactionEdit[] = [],
) {
  const formData = buildImportForm(source, file)
  formData.append('preview_id', previewId)
  if (edits.length) formData.append('edits', JSON.stringify(edits))

  return apiPostForm<ImportCommitResponse>(
    '/api/import/commit',
    formData,
  )
}

export function listImportBatches() {
  return apiGet<ImportBatch[]>('/api/import/batches')
}

export function getImportBatch(batchId: number) {
  return apiGet<ImportBatch>(`/api/import/batches/${batchId}`)
}

export function listImportBatchTransactions(batchId: number) {
  return apiGet<Transaction[]>(`/api/import/batches/${batchId}/transactions`)
}

export function listImportBatchInvestmentEvents(batchId: number) {
  return apiGet<InvestmentEvent[]>(
    `/api/import/batches/${batchId}/investment-events`,
  )
}

export function previewImportBatchRollback(batchId: number) {
  return apiGet<ImportBatchRollbackPreview>(`/api/import/batches/${batchId}/rollback-preview`)
}

export function deleteImportBatch(batchId: number, expectedTotal: number) {
  return apiDelete(`/api/import/batches/${batchId}?expected_total=${expectedTotal}`)
}



export function previewLegacyWealthImport(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  return apiPostForm<LegacyExcelWealthPreviewResponse>(
    '/api/legacy-excel-import/wealth-preview',
    formData,
  )
}

export function commitLegacyWealthImport(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  return apiPostForm<LegacyExcelWealthCommitResponse>(
    '/api/legacy-excel-import/wealth-commit',
    formData,
  )
}
