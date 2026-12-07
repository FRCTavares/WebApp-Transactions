import { Plus, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../hooks/useAuth'
import { listInvestmentPositions } from '../api/investmentEvents'
import { listOwedItems } from '../api/owed'
import {
  createWealthAccount,
  createWealthSnapshot,
  deleteWealthAccount,
  deleteWealthSnapshot,
  getWealthAccount,
  listWealthAccounts,
  listWealthMonthlyTotals,
  listWealthSnapshots,
  updateWealthAccount,
  updateWealthSnapshot,
} from '../api/wealth'
import { StatusMessage } from '../components/StatusMessage'
import { Button, PageHeader } from '../components/ui'
import { WealthMonthlyChart } from '../components/wealth/WealthMonthlyChart'
import { WealthAccountsPanel } from '../components/wealth/WealthAccountsPanel'
import { WealthMobileAccounts } from '../components/wealth/WealthMobileAccounts'
import { WealthAccountFormPanel } from '../components/wealth/WealthAccountFormPanel'
import { WealthSnapshotFormPanel } from '../components/wealth/WealthSnapshotFormPanel'
import { WealthSnapshotsTablePanel } from '../components/wealth/WealthSnapshotsTablePanel'
import {
  getAccountGroups,
  getAccountName,
  getDerivedInvestmentPosition,
  getPositionMarketValueEur,
  getInitialAccountForm,
  getInitialSnapshotForm,
  getLatestSnapshotByAccount,
  toOptionalPositiveAmount,
  toPositiveAmount,
  type AccountFormState,
  type SnapshotFormState,
} from '../utils/wealthPageUtils'
import type {
  InvestmentPosition,
  OwedItem,
  WealthAccount,
  WealthMonthlyTotal,
  WealthSnapshot,
} from '../types/api'
import { formatDate, formatMoney } from '../utils/format'
import {
  buildHistoricalCacheKey,
  invalidateHistoricalData,
  loadHistoricalData,
  readHistoricalData,
} from '../utils/historicalDataCache'

type WealthPageProps = {
  onOpenInvestments?: () => void
  onOpenOwed?: () => void
}

export function WealthPage({ onOpenInvestments, onOpenOwed }: WealthPageProps) {

  const [search] = useSearchParams()
  const balanceAccountParam = search.get('updateBalance')
  const { user } = useAuth()
  const cacheUserId = user?.id ?? 'local-default-user'
  const monthlyCacheKey = buildHistoricalCacheKey(
    'wealth-monthly',
    cacheUserId,
  )

  const [accounts, setAccounts] = useState<WealthAccount[]>([])
  const [linkedAccount, setLinkedAccount] = useState<WealthAccount | null>(null)
  const [balanceLinkError, setBalanceLinkError] = useState<string | null>(null)
  const [snapshots, setSnapshots] = useState<WealthSnapshot[]>([])
  const [monthlyTotals, setMonthlyTotals] = useState<WealthMonthlyTotal[]>(
    () => readHistoricalData<WealthMonthlyTotal[]>(monthlyCacheKey) ?? [],
  )
  const [investmentPositions, setInvestmentPositions] = useState<InvestmentPosition[]>([])
  const [owedItems, setOwedItems] = useState<OwedItem[]>([])
  const snapshotFormRef = useRef<HTMLElement>(null)
  const [accountForm, setAccountForm] = useState<AccountFormState>(getInitialAccountForm)
  const [snapshotForm, setSnapshotForm] = useState<SnapshotFormState>(getInitialSnapshotForm)
  const [editingAccountId, setEditingAccountId] = useState<number | null>(null)
  const [editingSnapshotId, setEditingSnapshotId] = useState<number | null>(null)
  const [isAccountFormOpen, setIsAccountFormOpen] = useState(false)
  const [isSnapshotFormOpen, setIsSnapshotFormOpen] = useState(false)
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false)
  const [isSnapshotsTableOpen, setIsSnapshotsTableOpen] = useState(false)
  const [showInactiveAccounts, setShowInactiveAccounts] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dataWarning, setDataWarning] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [isCurrentDataLoading, setIsCurrentDataLoading] = useState(true)
  const [isHistoryLoading, setIsHistoryLoading] = useState(
    () => readHistoricalData<WealthMonthlyTotal[]>(monthlyCacheKey) === undefined,
  )

  const loadCurrentWealthData = useCallback(async () => {
    setError(null)
    setDataWarning(null)
    setIsCurrentDataLoading(true)

    const [
      accountsResult,
      snapshotsResult,
      investmentPositionsResult,
      owedItemsResult,
    ] = await Promise.allSettled([
      listWealthAccounts({ active_only: !showInactiveAccounts, limit: 500 }),
      listWealthSnapshots({ limit: 500 }),
      listInvestmentPositions(),
      listOwedItems({ status: 'active', limit: 500 }),
    ])

    const requiredErrors: string[] = []
    const optionalErrors: string[] = []

    if (accountsResult.status === 'fulfilled') {
      setAccounts(accountsResult.value)
    } else {
      requiredErrors.push(
        accountsResult.reason instanceof Error
          ? accountsResult.reason.message
          : 'Failed to load wealth accounts',
      )
    }

    if (snapshotsResult.status === 'fulfilled') {
      setSnapshots(snapshotsResult.value)
    } else {
      requiredErrors.push(
        snapshotsResult.reason instanceof Error
          ? snapshotsResult.reason.message
          : 'Failed to load wealth snapshots',
      )
    }

    if (investmentPositionsResult.status === 'fulfilled') {
      setInvestmentPositions(investmentPositionsResult.value)
    } else {
      optionalErrors.push('Investment values could not be refreshed.')
    }

    if (owedItemsResult.status === 'fulfilled') {
      setOwedItems(owedItemsResult.value)
    } else {
      optionalErrors.push('Owed receivables could not be refreshed.')
    }

    if (requiredErrors.length > 0) {
      setError(requiredErrors.join(' '))
    }

    if (optionalErrors.length > 0) {
      setDataWarning(optionalErrors.join(' '))
    }

    setIsCurrentDataLoading(false)
  }, [showInactiveAccounts])

  const loadWealthHistory = useCallback((force = false) => {
    const cachedTotals = readHistoricalData<WealthMonthlyTotal[]>(
      monthlyCacheKey,
    )

    setHistoryError(null)

    if (cachedTotals !== undefined && !force) {
      setMonthlyTotals(cachedTotals)
      setIsHistoryLoading(false)
      return Promise.resolve(cachedTotals)
    }

    if (monthlyTotals.length === 0) {
      setIsHistoryLoading(true)
    }

    return loadHistoricalData(
      monthlyCacheKey,
      listWealthMonthlyTotals,
      { force },
    )
      .then((loadedMonthlyTotals) => {
        setMonthlyTotals(loadedMonthlyTotals)
        return loadedMonthlyTotals
      })
      .catch((caughtError: unknown) => {
        setHistoryError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Failed to load wealth history',
        )
        return monthlyTotals
      })
      .finally(() => {
        setIsHistoryLoading(false)
      })
  }, [monthlyCacheKey, monthlyTotals])

  const refreshWealthData = useCallback((invalidateHistory = false) => {
    if (invalidateHistory) {
      invalidateHistoricalData()
    }

    void loadCurrentWealthData()
    void loadWealthHistory(invalidateHistory)
  }, [loadCurrentWealthData, loadWealthHistory])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadCurrentWealthData()
    }, 0)

    return () => window.clearTimeout(timeoutId)
  }, [loadCurrentWealthData])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadWealthHistory()
    }, 0)

    return () => window.clearTimeout(timeoutId)
  }, [loadWealthHistory])

  function updateAccountForm(field: keyof AccountFormState, value: string) {
    setAccountForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }))
  }

  function updateSnapshotForm(field: keyof SnapshotFormState, value: string) {
    setSnapshotForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }))
  }

  function startAccountEdit(account: WealthAccount) {
    setEditingAccountId(account.id)
    setAccountForm({
      name: account.name,
      accountType: account.account_type,
      currency: account.currency,
      institution: account.institution ?? '',
      valueSource: account.value_source,
      valueReference: account.value_reference ?? '',
      notes: account.notes ?? '',
    })
    setIsAccountFormOpen(true)
    setError(null)
    setMessage(null)
  }

  function cancelAccountEdit() {
    setEditingAccountId(null)
    setAccountForm(getInitialAccountForm())
    setIsAccountFormOpen(false)
  }

  async function submitAccountForm() {
    setError(null)
    setMessage(null)

    if (!accountForm.name.trim()) {
      setError('Account name is required.')
      return
    }

    if (!accountForm.currency.trim()) {
      setError('Currency is required.')
      return
    }

    try {
      const payload = {
        name: accountForm.name.trim(),
        account_type: accountForm.accountType,
        currency: accountForm.currency.trim().toUpperCase(),
        institution: accountForm.institution.trim() || null,
        value_source: accountForm.valueSource,
        value_reference:
          accountForm.valueSource === 'investment'
            ? accountForm.valueReference.trim().toUpperCase() || null
            : null,
        is_active: true,
        notes: accountForm.notes.trim() || null,
      }

      if (editingAccountId === null) {
        await createWealthAccount(payload)
        setMessage('Wealth account created.')
      } else {
        await updateWealthAccount(editingAccountId, payload)
        setMessage('Wealth account updated.')
      }

      cancelAccountEdit()
      refreshWealthData(true)
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to save wealth account')
    }
  }

  async function toggleAccountActive(account: WealthAccount) {
    setError(null)
    setMessage(null)

    try {
      await updateWealthAccount(account.id, {
        is_active: !account.is_active,
      })

      setMessage(account.is_active ? 'Wealth account archived.' : 'Wealth account reactivated.')
      refreshWealthData(true)
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to update wealth account')
    }
  }

  async function removeAccount(account: WealthAccount) {
    const confirmed = window.confirm(`Delete wealth account "${account.name}"?`)

    if (!confirmed) {
      return
    }

    setError(null)
    setMessage(null)

    try {
      await deleteWealthAccount(account.id)
      setMessage('Wealth account deleted.')
      refreshWealthData(true)
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to delete wealth account')
    }
  }

  const startSnapshotEdit = useCallback((snapshot: WealthSnapshot) => {
    setEditingSnapshotId(snapshot.id)
    setSnapshotForm({
      snapshotDate: snapshot.snapshot_date,
      accountId: String(snapshot.account_id),
      balance: snapshot.balance,
      currency: snapshot.currency,
      fxRateToEur: snapshot.fx_rate_to_eur === '1.00000000' ? '' : snapshot.fx_rate_to_eur,
      interestEarned: snapshot.interest_earned ?? '',
      notes: snapshot.notes ?? '',
    })
    setIsSnapshotFormOpen(true)
    setError(null)
    setMessage(null)
  }, [])

  function cancelSnapshotEdit() {
    setEditingSnapshotId(null)
    setSnapshotForm(getInitialSnapshotForm())
    setIsSnapshotFormOpen(false)
  }

  async function submitSnapshotForm() {
    if (isSavingSnapshot) return
    setError(null)
    setMessage(null)

    if (!snapshotForm.snapshotDate) {
      setError('Snapshot date is required.')
      return
    }

    const accountId = Number(snapshotForm.accountId)

    if (!Number.isInteger(accountId) || accountId <= 0) {
      setError('Choose a wealth account.')
      return
    }

    const currency = snapshotForm.currency.trim().toUpperCase()

    if (!currency) {
      setError('Currency is required.')
      return
    }

    try {
      const balance = toPositiveAmount(snapshotForm.balance, 'Balance')
      const interestEarned = toOptionalPositiveAmount(
        snapshotForm.interestEarned,
        'Interest earned',
      )
      const fxRateToEur = snapshotForm.fxRateToEur.trim() || null

      if (currency !== 'EUR' && !fxRateToEur) {
        setError('FX rate to EUR is required for non-EUR snapshots.')
        return
      }

      const payload = {
        snapshot_date: snapshotForm.snapshotDate,
        account_id: accountId,
        balance,
        currency,
        fx_rate_to_eur: fxRateToEur,
        interest_earned: interestEarned,
        notes: snapshotForm.notes.trim() || null,
      }

      setIsSavingSnapshot(true)
      if (editingSnapshotId === null) {
        await createWealthSnapshot(payload)
        setMessage('Wealth snapshot created.')
      } else {
        await updateWealthSnapshot(editingSnapshotId, payload)
        setMessage('Wealth snapshot updated.')
      }

      cancelSnapshotEdit()
      refreshWealthData(true)
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to save wealth snapshot')
    } finally {
      setIsSavingSnapshot(false)
    }
  }

  async function removeSnapshot(snapshot: WealthSnapshot) {
    const confirmed = window.confirm(
      `Delete ${snapshot.snapshot_date} snapshot for ${getAccountName(accounts, snapshot.account_id)}?`,
    )

    if (!confirmed) {
      return
    }

    setError(null)
    setMessage(null)

    try {
      await deleteWealthSnapshot(snapshot.id)
      setMessage('Wealth snapshot deleted.')
      refreshWealthData(true)
    } catch (caughtError: unknown) {
      setError(caughtError instanceof Error ? caughtError.message : 'Failed to delete wealth snapshot')
    }
  }

  const openBalanceUpdate = useCallback((account: WealthAccount, latestSnapshot: WealthSnapshot | undefined) => {
    const initial = getInitialSnapshotForm()

    if (latestSnapshot?.snapshot_date === initial.snapshotDate) {
      startSnapshotEdit(latestSnapshot)
    } else {
      setEditingSnapshotId(null)
      setSnapshotForm({
        ...initial,
        accountId: String(account.id),
        currency: account.currency,
        balance: latestSnapshot?.currency === account.currency ? latestSnapshot.balance : '',
      })
      setIsSnapshotFormOpen(true)
      setError(null)
      setMessage(null)
    }
    requestAnimationFrame(() => snapshotFormRef.current?.focus())
  }, [startSnapshotEdit])

  useEffect(() => {
    if (balanceAccountParam === null) return

    const controller = new AbortController()
    async function openLinkedBalance() {
      const accountId = Number(balanceAccountParam)
      setBalanceLinkError(null)
      if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        setBalanceLinkError('This balance update link is invalid.')
        return
      }

      try {
        const [account, latest] = await Promise.all([
          getWealthAccount(accountId, { signal: controller.signal }),
          listWealthSnapshots({
            account_id: accountId,
            date_to: getInitialSnapshotForm().snapshotDate,
            limit: 1,
          }, { signal: controller.signal }),
        ])
        if (controller.signal.aborted) return
        if (!account.is_active || account.value_source !== 'manual') {
          setBalanceLinkError('This account no longer accepts manual balance updates.')
          return
        }
        setLinkedAccount(account)
        openBalanceUpdate(account, latest[0])
      } catch {
        if (!controller.signal.aborted) setBalanceLinkError('Could not open this balance update. Choose an account below.')
      }
    }

    const timer = window.setTimeout(() => { void openLinkedBalance() }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [balanceAccountParam, openBalanceUpdate])

  function renderAccountBalanceCell(
    account: WealthAccount,
    latestSnapshot: WealthSnapshot | undefined,
    beforeAction?: () => void,
  ) {
    if (account.value_source !== 'manual') {
      const position = getDerivedInvestmentPosition(account, investmentPositions)
      const isOwed = account.value_source === 'owed'
      const value = isOwed ? owedItems.reduce((sum, item) => sum + Number(item.amount_remaining), 0)
        : position ? getPositionMarketValueEur(position) : null
      const navigate = isOwed ? onOpenOwed : onOpenInvestments
      const source = isOwed ? 'Owed' : 'Investments'
      return (
        <div className="wealth-balance-status">
          <strong>{value === null ? '—' : formatMoney(value.toFixed(2), 'EUR')}</strong>
          <span>
            From {source}{position?.market_price_fetched_at
              ? ` · Price checked ${formatDate(position.market_price_fetched_at.slice(0, 10))}` : ''}
          </span>
          {navigate && (
            <Button type="button" size="sm" onClick={() => { beforeAction?.(); navigate() }}>
              Open {source}
            </Button>
          )}
        </div>
      )
    }

    const currentMonth = getInitialSnapshotForm().snapshotDate.slice(0, 7)
    const older = latestSnapshot && latestSnapshot.snapshot_date.slice(0, 7) < currentMonth
    return (
      <div className="wealth-balance-status">
        <strong>{latestSnapshot ? formatMoney(latestSnapshot.balance_eur, 'EUR') : '—'}</strong>
        <span>
          {latestSnapshot
            ? `Manual · ${formatDate(latestSnapshot.snapshot_date)}${older ? ' · Older balance' : ''}`
            : 'Manual · No snapshot yet'}
        </span>
        {account.is_active && (
          <Button type="button" size="sm" aria-label={`Update balance for ${account.name}`}
            onClick={() => {
              beforeAction?.()
              const today = getInitialSnapshotForm().snapshotDate
              const todaySnapshot = snapshots.find(snapshot =>
                snapshot.account_id === account.id && snapshot.snapshot_date === today,
              )
              openBalanceUpdate(account, todaySnapshot ?? latestSnapshot)
            }}>
            Update balance
          </Button>
        )}
      </div>
    )
  }

  const latestByAccount = getLatestSnapshotByAccount(snapshots)
  const accountGroups = getAccountGroups(accounts)
  const snapshotAccounts = linkedAccount && !accounts.some(account => account.id === linkedAccount.id)
    ? [...accounts, linkedAccount]
    : accounts
  const sortedSnapshots = [...snapshots].sort((left, right) => {
    return right.snapshot_date.localeCompare(left.snapshot_date) || right.id - left.id
  })

  return (
    <section className="app-page wealth-page wealth-page-polished">
      <PageHeader
        title="Wealth"
        description="Bank, cash, savings, and other balances are manual snapshots. Owed money and investments are derived automatically."
        actions={(
          <>
            <Button
              type="button"
              size="sm"
              iconLeft={RefreshCw}
              onClick={() => refreshWealthData(true)}
            >
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              iconLeft={isAccountFormOpen && editingAccountId === null ? undefined : Plus}
              onClick={() => {
                setEditingAccountId(null)
                setAccountForm(getInitialAccountForm())
                setIsAccountFormOpen((isOpen) => !isOpen)
              }}
            >
              {isAccountFormOpen && editingAccountId === null ? 'Close account' : 'Account'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={isSnapshotFormOpen && editingSnapshotId === null ? 'secondary' : 'primary'}
              iconLeft={isSnapshotFormOpen && editingSnapshotId === null ? undefined : Plus}
              onClick={() => {
                setEditingSnapshotId(null)
                setSnapshotForm(getInitialSnapshotForm())
                setIsSnapshotFormOpen((isOpen) => !isOpen)
              }}
            >
              {isSnapshotFormOpen && editingSnapshotId === null ? 'Close snapshot' : 'Snapshot'}
            </Button>
          </>
        )}
      />

      <StatusMessage error={balanceLinkError} />
      <StatusMessage error={error} message={message} />

      {dataWarning && (
        <p className="status status-info" role="status">
          {dataWarning}
        </p>
      )}

      {isCurrentDataLoading && accounts.length === 0 && snapshots.length === 0 ? (
        <p className="status status-info" role="status" aria-live="polite">
          Loading wealth data...
        </p>
      ) : (
        <WealthMobileAccounts
          accountGroups={accountGroups}
          latestByAccount={latestByAccount}
          investmentPositions={investmentPositions}
          owedItems={owedItems}
          renderAccountBalanceCell={renderAccountBalanceCell}
        />
      )}

      {isAccountFormOpen ? (
        <WealthAccountFormPanel
          accountForm={accountForm}
          isEditing={editingAccountId !== null}
          onUpdateField={updateAccountForm}
          onSubmit={submitAccountForm}
          onCancel={cancelAccountEdit}
        />
      ) : null}

      {isSnapshotFormOpen ? (
        <WealthSnapshotFormPanel
          snapshotForm={snapshotForm}
          panelRef={snapshotFormRef}
          isSaving={isSavingSnapshot}
          isEditing={editingSnapshotId !== null}
          accounts={snapshotAccounts.filter(account => account.value_source === 'manual' && (account.is_active || String(account.id) === snapshotForm.accountId))}
          onUpdateField={updateSnapshotForm}
          onAccountChange={(accountId) => {
            const account = snapshotAccounts.find((item) => String(item.id) === accountId)

            setSnapshotForm((currentForm) => ({
              ...currentForm,
              accountId,
              currency: account?.currency ?? currentForm.currency,
            }))
          }}
          onSubmit={submitSnapshotForm}
          onCancel={cancelSnapshotEdit}
        />
      ) : null}


      <section className="content-card panel-card wealth-monthly-panel wealth-trend-panel">
        <WealthMonthlyChart
          monthlyTotals={monthlyTotals}
          error={historyError}
          isLoading={isHistoryLoading}
        />
      </section>

      {isCurrentDataLoading && accounts.length === 0 && snapshots.length === 0 ? null : (
        <WealthAccountsPanel
          accountGroups={accountGroups}
          latestByAccount={latestByAccount}
          investmentPositions={investmentPositions}
          showInactiveAccounts={showInactiveAccounts}
          onShowInactiveAccountsChange={setShowInactiveAccounts}
          onStartAccountEdit={startAccountEdit}
          onToggleAccountActive={toggleAccountActive}
          onRemoveAccount={removeAccount}
          renderAccountBalanceCell={renderAccountBalanceCell}
        />
      )}

      <WealthSnapshotsTablePanel
        sortedSnapshots={sortedSnapshots}
        accounts={accounts}
        isOpen={isSnapshotsTableOpen}
        onToggleOpen={() => setIsSnapshotsTableOpen((isOpen) => !isOpen)}
        onStartEdit={startSnapshotEdit}
        onRemove={removeSnapshot}
      />
    </section>
  )
}
