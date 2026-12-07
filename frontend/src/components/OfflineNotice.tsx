import type { PageDataStatus } from '../api/pageDataStatus'

type OfflineNoticeProps = {
  status: PageDataStatus
  isOnline: boolean
  serverUnavailable: boolean
}

export function OfflineNotice({ status, isOnline, serverUnavailable }: OfflineNoticeProps) {
  const { hasData, hasUnavailableData, hasConnectionFailure, oldestUpdate } = status
  if (isOnline && !serverUnavailable && !hasConnectionFailure) return null

  const heading = !isOnline ? "You're offline"
    : serverUnavailable ? 'Vault is unreachable' : 'Vault data may be out of date'
  const updatedAt = oldestUpdate === null ? null : new Date(oldestUpdate)
  return (
    <div className="backend-wake-notice offline-notice" role="status">
      <strong>{heading}</strong>
      <span>
        {hasData
          ? 'Showing previously loaded data where available. '
          : 'This screen needs a connection to load its data. '}
        {updatedAt && (
          <>Oldest loaded data from <time dateTime={updatedAt.toISOString()}>{updatedAt.toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}</time>. </>
        )}
        {hasData && hasUnavailableData && 'Some data could not be loaded. '}
        {(!isOnline || serverUnavailable) && <span id="vault-offline-actions">You can continue editing. Reconnect to save or upload.</span>}
      </span>
    </div>
  )
}
