import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { DashboardPage } from './pages/DashboardPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { OwedPage } from './pages/OwedPage'
import { ImportPage } from './pages/ImportPage'
import { CategoriesPage } from './pages/CategoriesPage'
import { InvestmentsPage } from './pages/InvestmentsPage'
import { WealthPage } from './pages/WealthPage'
import { ExportPage } from './pages/ExportPage'
import { SettingsPage } from './pages/SettingsPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { AppSidebar } from './components/AppSidebar'
import { AppMobileNav } from './components/AppMobileNav'
import { AppMobileMorePage } from './components/AppMobileMorePage'
import { OnboardingModal } from './components/OnboardingModal'
import { PeriodProvider } from './context/PeriodContext'
import { useAccessStatus } from './hooks/useAccessStatus'
import { useAuth } from './hooks/useAuth'
import { OnlineContext, useOnlineStatus } from './hooks/useOnlineStatus'
import { usePresentationPreferences } from './hooks/usePresentationPreferences'
import { emptyPageDataStatus, readPageDataStatus, subscribeToPageData, type PageDataStatus } from './api/pageDataStatus'
import { useVaultAvailability } from './hooks/useVaultAvailability'
import { OfflineNotice } from './components/OfflineNotice'
import { deleteCurrentAccount } from './api/account'
import type { AuthUser } from './auth/authContext'
import { GoogleSignInButton } from './auth/GoogleSignInButton'
import {
  getPageFromPath,
  getPathForPage,
  type Page,
} from './routing/appRoutes'

function titleCaseName(value: string) {
  return value
    .split(/[.\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function getUserDisplayName(user: AuthUser | null) {
  const fullName = user?.user_metadata?.full_name
  const name = user?.user_metadata?.name
  const metadataName =
    typeof fullName === 'string'
      ? fullName
      : typeof name === 'string'
        ? name
        : ''

  if (metadataName.trim()) {
    return metadataName.trim().split(/\s+/)[0]
  }

  const emailName = user?.email?.split('@')[0] ?? ''
  const fallbackName = titleCaseName(emailName).split(/\s+/)[0]

  return fallbackName || 'there'
}

function getUserAvatarUrl(user: AuthUser | null) {
  const avatarUrl = user?.user_metadata?.avatar_url
  const picture = user?.user_metadata?.picture

  if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
    return avatarUrl.trim()
  }

  if (typeof picture === 'string' && picture.trim()) {
    return picture.trim()
  }

  return null
}

type AppConnection = {
  isOnline: boolean
  serverUnavailable: boolean
  pageData: PageDataStatus
}

function AppContent({ isOnline, serverUnavailable, pageData }: AppConnection) {
  const location = useLocation()
  const navigate = useNavigate()
  const page = getPageFromPath(location.pathname)
  const [authError, setAuthError] = useState<string | null>(null)
  const [isBackendWakeNoticeVisible, setIsBackendWakeNoticeVisible] = useState(false)
  const {
    clearLocalSession,
    isAuthConfigured,
    isAuthEnabled,
    isLoading,
    session,
    signOut,
    user,
  } = useAuth()
  const presentation = usePresentationPreferences(!isAuthEnabled || Boolean(session))
  const accessStatus = useAccessStatus(isAuthEnabled && Boolean(session))
  const displayName = getUserDisplayName(user)
  const profileAvatarUrl = getUserAvatarUrl(user)

  useEffect(() => {
    function handleSlowApiState(event: Event) {
      const customEvent = event as CustomEvent<{ isSlow: boolean }>
      setIsBackendWakeNoticeVisible(Boolean(customEvent.detail?.isSlow))
    }

    window.addEventListener('finance-api-slow-state', handleSlowApiState)

    return () => {
      window.removeEventListener('finance-api-slow-state', handleSlowApiState)
    }
  }, [])

  useEffect(() => {
    if (location.pathname === '/') {
      navigate(getPathForPage('dashboard'), { replace: true })
    }
  }, [location.pathname, navigate])

  function handlePageChange(nextPage: Page) {
    navigate(getPathForPage(nextPage))
  }

  async function handleLogout() {
    setAuthError(null)

    try {
      await signOut()
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Logout failed.')
    }
  }

  async function handleDeleteAccount(confirmation: string) {
    setAuthError(null)
    await deleteCurrentAccount(confirmation)
    await clearLocalSession()
  }

  // Public route: reachable without signing in. Needed for Google's OAuth
  // consent screen (and general good practice) to link to a real, public
  // privacy policy page rather than something behind a login wall.
  if (location.pathname === '/privacy') {
    return <PrivacyPage />
  }

  if (isLoading) {
    return (
      <div className="unlock-page">
        <section className="unlock-card">
          <p className="eyebrow">Authentication</p>
          <h1>Loading session...</h1>
          <p>Checking your current login state.</p>
        </section>
      </div>
    )
  }

  if (isAuthEnabled && !isAuthConfigured) {
    return (
      <div className="unlock-page">
        <section className="unlock-card">
          <p className="eyebrow">Configuration missing</p>
          <h1>Google sign-in is not configured</h1>
          <p>Set VITE_GOOGLE_CLIENT_ID before using Google login.</p>
        </section>
      </div>
    )
  }

  if (isAuthEnabled && !session) {
    return (
      <div className="unlock-page">
        <section className="unlock-card">
          <p className="eyebrow">Private finance tracker</p>
          <h1>Sign in to your finance dashboard</h1>
          <p>
            Use your allowed Google account to access your personal finance dashboard.
          </p>

          {authError && <p className="error-text">{authError}</p>}

          <GoogleSignInButton onError={setAuthError} />
        </section>
      </div>
    )
  }

  // A confirmed "pending"/"denied" status blocks the app. Anything else
  // (loading, a failed status check, e.g. offline) falls through and lets
  // the normal per-endpoint 403 enforcement handle access instead, so an
  // already-approved user isn't locked out by a network hiccup.
  if (accessStatus.status === 'pending') {
    return (
      <div className="unlock-page">
        <section className="unlock-card">
          <p className="eyebrow">Almost there</p>
          <h1>Waiting for approval</h1>
          <p>
            {user?.email ?? 'Your account'} has signed in, but someone with
            access to this tracker still needs to approve it before you can
            use it. Check back soon.
          </p>
          <button type="button" onClick={handleLogout}>
            Sign out
          </button>
        </section>
      </div>
    )
  }

  if (accessStatus.status === 'denied') {
    return (
      <div className="unlock-page">
        <section className="unlock-card">
          <p className="eyebrow">Access denied</p>
          <h1>This account can't use the tracker</h1>
          <p>
            {user?.email ?? 'This account'} was not approved for access.
            Contact the owner of this tracker if you think that's wrong.
          </p>
          <button type="button" onClick={handleLogout}>
            Sign out
          </button>
        </section>
      </div>
    )
  }

  return (
    <PeriodProvider>
      <div className="app-shell">
        {!presentation.isLoading && !presentation.error && !presentation.preferences.has_completed_onboarding && (
          <OnboardingModal preferences={presentation.preferences} onSave={presentation.save} />
        )}

        <AppSidebar
          authError={authError}
          currentPage={page}
          displayName={displayName}
          isAuthEnabled={isAuthEnabled}
          profileAvatarUrl={profileAvatarUrl}
          onPageChange={handlePageChange}
          onSignOut={handleLogout}
        />

        <main className={`app-main app-main-${page ?? 'not-found'}`}>
          <OfflineNotice status={pageData} isOnline={isOnline} serverUnavailable={serverUnavailable} />

          {isBackendWakeNoticeVisible && page !== 'dashboard' && (
            <div className="backend-wake-notice" role="status">
              <strong>Loading data...</strong>
              <span>The backend may be waking up. This can take up to a minute.</span>
            </div>
          )}

          {page === null && location.pathname !== '/' && (
            <section className="app-page">
              <div className="page-header">
                <div className="page-title-block">
                  <p className="eyebrow">404</p>
                  <h1>Page not found</h1>
                  <p>The requested finance screen does not exist.</p>
                </div>
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => handlePageChange('dashboard')}
                >
                  Return to dashboard
                </button>
              </div>
            </section>
          )}
          {page === 'dashboard' && <DashboardPage />}
          {page === 'transactions' && <TransactionsPage key={JSON.stringify(new URLSearchParams(location.search).get('batch'))} />}
          {page === 'wealth' && <WealthPage onOpenInvestments={() => handlePageChange('investments')} onOpenOwed={() => handlePageChange('owed')} />}
          {page === 'investments' && <InvestmentsPage />}
          {page === 'owed' && <OwedPage />}
          {page === 'more' && (
            <AppMobileMorePage
              isAuthEnabled={isAuthEnabled}
              onOpenCategories={() => handlePageChange('categories')}
              onOpenExport={() => handlePageChange('export')}
              onOpenImport={() => handlePageChange('import')}
              onOpenInvestments={() => handlePageChange('investments')}
              onOpenSettings={() => handlePageChange('settings')}
              onSignOut={handleLogout}
            />
          )}
          {page === 'import' && <ImportPage />}
          {page === 'categories' && <CategoriesPage />}
          {page === 'export' && <ExportPage />}
          {page === 'settings' && (
            <SettingsPage
              key={`${presentation.preferences.language}-${presentation.preferences.locale}-${presentation.preferences.currency}-${presentation.preferences.time_zone}-${presentation.preferences.date_format}-${presentation.preferences.monthly_investment_goal_eur}-${presentation.preferences.monthly_trip_savings_goal_eur}`}
              isAuthEnabled={isAuthEnabled}
              displayName={displayName}
              accountEmail={user?.email ?? ''}
              onOpenImport={() => handlePageChange('import')}
              onOpenExport={() => handlePageChange('export')}
              onOpenCategories={() => handlePageChange('categories')}
              onSignOut={handleLogout}
              preferences={presentation.preferences}
              preferencesError={presentation.error}
              preferencesLoading={presentation.isLoading}
              onSavePreferences={presentation.save}
              onDeleteAccount={handleDeleteAccount}
            />
          )}
        </main>

        <AppMobileNav currentPage={page} onPageChange={handlePageChange} />
      </div>
    </PeriodProvider>
  )
}

export default function App() {
  const { pathname } = useLocation()
  const isOnline = useOnlineStatus()
  const pageData = useSyncExternalStore(
    subscribeToPageData,
    () => readPageDataStatus(pathname),
    () => emptyPageDataStatus,
  )
  const serverUnavailable = useVaultAvailability(isOnline, pageData.hasConnectionFailure ? pageData : null)

  return (
    <OnlineContext.Provider value={isOnline && !serverUnavailable}>
      <AppContent isOnline={isOnline} serverUnavailable={serverUnavailable} pageData={pageData} />
    </OnlineContext.Provider>
  )
}
