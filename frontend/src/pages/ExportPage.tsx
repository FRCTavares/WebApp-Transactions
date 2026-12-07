import { useState } from 'react'
import { getPersonalDataExport } from '../api/exportData'
import { StatusMessage } from '../components/StatusMessage'
import { Button, Card, PageHeader } from '../components/ui'

function getTimestampForFilename() {
  return new Date()
    .toISOString()
    .replaceAll(':', '-')
    .replaceAll('.', '-')
}

function downloadJsonFile(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  })
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = objectUrl
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // Let the browser consume the download before releasing the Blob URL.
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000)
}

function getTableCount(tables: Record<string, unknown[]>) {
  return Object.values(tables).reduce((total, rows) => total + rows.length, 0)
}

export function ExportPage() {
  const [isExporting, setIsExporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleDownloadExport() {
    setIsExporting(true)
    setMessage(null)
    setError(null)

    try {
      const data = await getPersonalDataExport()
      const timestamp = getTimestampForFilename()
      const filename = `f-transactions-export-${timestamp}.json`

      downloadJsonFile(data, filename)
      setMessage(`Download started. ${getTableCount(data.tables)} rows included.`)
    } catch {
      setError('Could not prepare your JSON export. Try again in a moment.')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <section className="export-page">
      <PageHeader
        title="Export"
        description="Download a copy of the records from your Vault account."
      />

      <StatusMessage error={error} message={message} />

      <div className="export-sections">
        <Card as="section" aria-labelledby="personal-export-heading">
          <div className="section-header export-action">
            <h2 id="personal-export-heading">Personal data export</h2>
            <Button
              type="button"
              variant="primary"
              loading={isExporting}
              requiresOnline
              onClick={handleDownloadExport}
            >
              {isExporting ? 'Preparing export…' : 'Download JSON export'}
            </Button>
          </div>
          <p>
            Includes transactions, categories, owed items and repayments, wealth balances,
            investment activity, import history, preferences, trip savings, and saved rules.
          </p>
          <p className="muted small">
            Temporary import previews and shared market prices are excluded.
          </p>
        </Card>

        <Card as="section" aria-labelledby="server-recovery-heading">
          <h2 id="server-recovery-heading">Server recovery</h2>
          <p>
            Vault can’t restore this JSON file from the app. To recover the server database,
            use the HomeServer database backups.
          </p>
        </Card>
      </div>
    </section>
  )
}
