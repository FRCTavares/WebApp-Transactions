type ReadStatus = { availableAt: number | null; source: 'live' | 'cache' | 'unavailable' }

export type PageDataStatus = {
  hasData: boolean
  hasUnavailableData: boolean
  hasConnectionFailure: boolean
  oldestUpdate: number | null
}

const pages = new Map<string, Map<string, ReadStatus>>()
const snapshots = new Map<string, PageDataStatus>()
const listeners = new Set<() => void>()

export const emptyPageDataStatus: PageDataStatus = {
  hasData: false,
  hasUnavailableData: false,
  hasConnectionFailure: false,
  oldestUpdate: null,
}

export function subscribeToPageData(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function readPageDataStatus(page: string) {
  return snapshots.get(page) ?? emptyPageDataStatus
}

export function recordPageRead(page: string, path: string, result: ReadStatus) {
  if (/^\/api\/(auth|health|ready|preferences|me|export)(?:\/|\?|$)/.test(path)) return

  const reads = pages.get(page) ?? new Map<string, ReadStatus>()
  // A new period or filter replaces the preceding request for the same resource.
  reads.set(path.split('?')[0], result)
  pages.set(page, reads)

  const responses = [...reads.values()]
  const available = responses.filter(response => response.source !== 'unavailable')
  const dates = available.flatMap(response => response.availableAt ?? [])
  snapshots.set(page, {
    hasData: available.length > 0,
    hasUnavailableData: available.length < responses.length,
    hasConnectionFailure: responses.some(response => response.source !== 'live'),
    oldestUpdate: dates.length > 0 && dates.length === available.length ? Math.min(...dates) : null,
  })
  listeners.forEach(listener => listener())
}

export function clearPageDataStatus() {
  pages.clear()
  snapshots.clear()
  listeners.forEach(listener => listener())
}
