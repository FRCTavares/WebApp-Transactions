import { useEffect, useState } from 'react'
import { apiGet } from '../api/client'
import type { PageDataStatus } from '../api/pageDataStatus'

export function useVaultAvailability(isOnline: boolean, failedRead: PageDataStatus | null) {
  const [serverUnavailable, setServerUnavailable] = useState(false)

  useEffect(() => {
    if (!isOnline || (!failedRead && !serverUnavailable)) return

    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined

    async function check() {
      try {
        await apiGet('/api/ready', { signal: controller.signal, timeoutMs: 3000 })
        if (!controller.signal.aborted) setServerUnavailable(false)
      } catch {
        if (controller.signal.aborted) return
        setServerUnavailable(true)
        retry = setTimeout(() => { void check() }, 5000)
      }
    }

    void check()
    return () => {
      controller.abort()
      clearTimeout(retry)
    }
  }, [isOnline, failedRead, serverUnavailable])

  return serverUnavailable
}
