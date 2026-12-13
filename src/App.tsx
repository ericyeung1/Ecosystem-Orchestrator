import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  FlaskConical,
  LayoutDashboard,
  LineChart,
  LogOut,
  RefreshCw,
  Shield,
  Smartphone,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { StratLabCard } from './components/StratLabCard.tsx';
import { TerminalCard } from './components/TerminalCard.tsx';
import {
  buildStratLabDeepLink,
  buildTerminalDeepLink,
  fetchEcoSummary,
  parseStratLabSummary,
  parseTerminalSummary,
} from './lib/summaryClient.ts';
import type {
  AuthUser,
  PortalConfig,
  SessionRecord,
  StratLabSummary,
  SummaryFetchState,
  TerminalSummary,
} from './types.ts';

type PortalTab = 'overview' | 'terminal' | 'stratlab' | 'sessions';

export default function App() {
  const [config, setConfig] = useState<PortalConfig | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<PortalTab>('overview');

  const [terminalState, setTerminalState] = useState<SummaryFetchState<TerminalSummary>>({
    status: 'loading',
  });
  const [stratlabState, setStratlabState] = useState<SummaryFetchState<StratLabSummary>>({
    status: 'loading',
  });
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [currentSid, setCurrentSid] = useState<string | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const searchParams = new URLSearchParams(window.location.search);
  const returnToParam = searchParams.get('returnTo');
  const isLoginRoute = window.location.pathname === '/auth/login';

  const loadTerminalSummary = useCallback(async (terminalUrl: string) => {
    setTerminalState({ status: 'loading' });
    const result = await fetchEcoSummary(terminalUrl, parseTerminalSummary);
    setTerminalState(result);
  }, []);

  const loadStratLabSummary = useCallback(async (stratlabUrl: string) => {
    setStratlabState({ status: 'loading' });
    const result = await fetchEcoSummary(stratlabUrl, parseStratLabSummary);
    setStratlabState(result);
  }, []);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await fetch('/api/sessions', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setCurrentSid(data.currentSid || null);
      }
    } catch {
      // Fail soft
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const initializePortal = useCallback(async () => {
    setBootLoading(true);
    try {
      const [cfgRes, meRes] = await Promise.all([
        fetch('/api/portal/config', { credentials: 'include' }),
        fetch('/auth/me', { credentials: 'include' }),
      ]);

      if (cfgRes.ok) {
        const cfgData = (await cfgRes.json()) as PortalConfig;
        setConfig(cfgData);
        if (meRes.ok) {
          const meData = (await meRes.json()) as AuthUser;
          setUser(meData);
          loadTerminalSummary(cfgData.terminalPublicUrl);
          loadStratLabSummary(cfgData.stratlabPublicUrl);
        } else {
          setUser(null);
        }
      }
    } catch {
      // Keep graceful error state if config unreachable
    } finally {
      setBootLoading(false);
    }
  }, [loadTerminalSummary, loadStratLabSummary]);

  useEffect(() => {
    initializePortal();
  }, [initializePortal]);

  useEffect(() => {
    if (user && activeTab === 'sessions') {
      loadSessions();
    }
  }, [user, activeTab, loadSessions]);

  const handleAuthenticated = (authedUser: AuthUser, redirectTo: string) => {
    if (redirectTo && redirectTo !== '/' && /^https?:\/\//i.test(redirectTo)) {
      window.location.assign(redirectTo);
      return;
    }
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    setUser(authedUser);
    if (config) {
      setConfig({ ...config, bootstrapRequired: false });
      loadTerminalSummary(config.terminalPublicUrl);
      loadStratLabSummary(config.stratlabPublicUrl);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } finally {
      setUser(null);
      setActiveTab('overview');
    }
  };

  const handleRefreshAll = () => {
    if (!config) return;
    loadTerminalSummary(config.terminalPublicUrl);
    loadStratLabSummary(config.stratlabPublicUrl);
    if (activeTab === 'sessions') {
      loadSessions();
    }
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#0b0e14] text-[#d1d4dc] flex items-center justify-center p-6">
        <div className="text-sm text-[#787b86]">Loading Ecosystem Shell...</div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="min-h-screen bg-[#0b0e14] text-[#d1d4dc] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h1 className="text-lg font-semibold">Shell Service Unavailable</h1>
        <p className="text-sm text-[#787b86] max-w-sm">
          Could not load portal configuration. Verify the Shell backend is running and retry.
        </p>
        <button
          type="button"
          onClick={initializePortal}
          className="eco-touch rounded-[8px] bg-[#2962ff] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e53e5] cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!user || isLoginRoute) {
    return (
      <>
        <AuthScreen
          config={config}
          returnTo={returnToParam}
          onAuthenticated={handleAuthenticated}
        />
        <OfflineIndicator />
      </>
    );
  }

  const quickLaunchItems = [
    {
      title: 'Terminal Charts',
      description: 'Live market charts, alerts, and order book workspace',
      href: buildTerminalDeepLink(config.terminalPublicUrl),
      icon: LineChart,
    },
    {
      title: 'Strategies',
      description: 'Draft, configure, and review quantitative strategies',
      href: buildStratLabDeepLink(config.stratlabPublicUrl, 'strategies'),
      icon: FlaskConical,
    },
    {
      title: 'Backtest Runs',
      description: 'Inspect performance, drawdowns, and validation metrics',
      href: buildStratLabDeepLink(config.stratlabPublicUrl, 'backtests'),
      icon: BarChart3,
    },
    {
      title: 'Trade Journal',
      description: 'Review synced paper fills and execution slippage',
      href: buildStratLabDeepLink(config.stratlabPublicUrl, 'journal'),
      icon: BookOpen,
    },
  ];

  return (
    <div className="min-h-screen bg-[#0b0e14] text-[#d1d4dc] flex flex-col">
      {/* Strict 3-zone Top Bar Contract (compact 52px on mobile to honor <= 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-[52px] sm:h-16 border-b border-[#2a2e39] bg-[#0b0e14]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="text-base font-semibold tracking-tight text-[#d1d4dc] whitespace-nowrap shrink-0"
          >
            Ecosystem Shell
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden sm:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                ['overview', 'Overview'],
                ['terminal', 'Terminal'],
                ['stratlab', 'StratLab'],
                ['sessions', 'Sessions'],
              ] as Array<[PortalTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                  activeTab === tabId
                    ? 'text-white border-b-2 border-[#2962ff]'
                    : 'text-[#787b86] hover:text-[#d1d4dc]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: App Switcher + Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleRefreshAll}
              aria-label="Refresh partner summaries"
              className="eco-touch hidden md:inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] bg-[#131722] px-3 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <eco-app-switcher
              current="shell"
              shell-url={window.location.origin}
              terminal-url={config.terminalPublicUrl}
              stratlab-url={config.stratlabPublicUrl}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pt-6 pb-24 sm:pb-12">
        {/* Portal Page Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#2a2e39]">
          <div>
            <p className="text-xs text-[#787b86]">
              Signed in as {user.name} · {user.sub} · Contract v{config.contractVersion}
            </p>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[#d1d4dc]">
              {activeTab === 'overview' && 'Home Portal'}
              {activeTab === 'terminal' && 'Terminal Summary'}
              {activeTab === 'stratlab' && 'StratLab-Pro Summary'}
              {activeTab === 'sessions' && 'SSO Sessions'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleRefreshAll}
              className="eco-touch md:hidden inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] bg-[#131722] px-3.5 py-2 text-xs font-medium text-[#d1d4dc] hover:border-[#ef5350]/50 hover:text-[#ef5350] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log out</span>
            </button>
          </div>
        </div>

        {/* Overview View */}
        {activeTab === 'overview' && (
          <div className="mt-6 space-y-8">
            {/* Primary 2-column balanced summary grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
              <TerminalCard
                terminalUrl={config.terminalPublicUrl}
                state={terminalState}
                onRetry={() => loadTerminalSummary(config.terminalPublicUrl)}
              />
              <StratLabCard
                stratlabUrl={config.stratlabPublicUrl}
                state={stratlabState}
                onRetry={() => loadStratLabSummary(config.stratlabPublicUrl)}
              />
            </div>

            {/* Quick Launch Section */}
            <section aria-labelledby="quick-launch-heading">
              <h2 id="quick-launch-heading" className="text-sm font-semibold text-[#d1d4dc] mb-3">
                Quick Launch
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {quickLaunchItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <a
                      key={item.title}
                      href={item.href}
                      className="eco-card eco-touch group flex flex-col justify-between p-4 hover:border-[#3e4659] transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <Icon className="h-4 w-4 text-[#2962ff]" aria-hidden="true" />
                        <ArrowUpRight
                          className="h-4 w-4 text-[#787b86] group-hover:text-[#d1d4dc] transition-colors"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="mt-4">
                        <div className="text-sm font-semibold text-[#d1d4dc]">{item.title}</div>
                        <p className="mt-1 text-xs text-[#787b86] leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            </section>

            {/* Mobile PWA & iOS Web Push Guidance */}
            <section
              aria-labelledby="mobile-pwa-heading"
              className="eco-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5">
                <Smartphone className="h-5 w-5 text-[#2962ff] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 id="mobile-pwa-heading" className="text-sm font-semibold text-[#d1d4dc]">
                    Mobile App &amp; iOS Web Push Alerts
                  </h2>
                  <p className="mt-1 text-xs text-[#787b86] leading-relaxed max-w-2xl">
                    Install Ecosystem Shell to your Home Screen for standalone access. On iPhone and iPad, Safari requires tapping Share and choosing Add to Home Screen before Web Push alert subscriptions can be activated.
                  </p>
                </div>
              </div>
              <div className="shrink-0">
                <PWAInstallButton />
              </div>
            </section>
          </div>
        )}

        {/* Dedicated Terminal Tab */}
        {activeTab === 'terminal' && (
          <div className="mt-6 max-w-3xl">
            <TerminalCard
              terminalUrl={config.terminalPublicUrl}
              state={terminalState}
              onRetry={() => loadTerminalSummary(config.terminalPublicUrl)}
            />
          </div>
        )}

        {/* Dedicated StratLab Tab */}
        {activeTab === 'stratlab' && (
          <div className="mt-6 max-w-3xl">
            <StratLabCard
              stratlabUrl={config.stratlabPublicUrl}
              state={stratlabState}
              onRetry={() => loadStratLabSummary(config.stratlabPublicUrl)}
            />
          </div>
        )}

        {/* Sessions View */}
        {activeTab === 'sessions' && (
          <section className="mt-6 eco-card p-5 sm:p-6">
            <div className="flex items-center justify-between pb-4 border-b border-[#2a2e39]">
              <div>
                <h2 className="text-base font-semibold text-[#d1d4dc]">Recent SSO Sessions</h2>
                <p className="mt-1 text-xs text-[#787b86]">
                  Issued Ed25519 tokens for {user.sub} across Terminal and StratLab-Pro
                </p>
              </div>
              <button
                type="button"
                onClick={loadSessions}
                className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] px-3 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reload
              </button>
            </div>

            {sessionsLoading ? (
              <p className="py-8 text-center text-xs text-[#787b86]">Loading session log...</p>
            ) : sessions.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#787b86]">No sessions recorded yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#2a2e39] text-xs font-medium text-[#787b86]">
                      <th className="py-2 pr-4 font-medium">Session ID</th>
                      <th className="py-2 px-4 font-medium">Issued</th>
                      <th className="py-2 px-4 font-medium">Expires</th>
                      <th className="py-2 pl-4 text-right font-medium">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2a2e39]/60 text-xs">
                    {sessions.map((s) => {
                      const isCurrent = s.sid === currentSid;
                      const isRevoked = Boolean(s.revokedAt);
                      return (
                        <tr key={s.sid}>
                          <td className="py-3 pr-4 font-mono text-[#d1d4dc]">
                            {s.sid.slice(0, 8)}…{isCurrent ? ' (current)' : ''}
                          </td>
                          <td className="py-3 px-4 text-[#787b86] eco-tabular whitespace-nowrap">
                            {new Date(s.createdAt).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-[#787b86] eco-tabular whitespace-nowrap">
                            {new Date(s.expiresAt).toLocaleDateString()}
                          </td>
                          <td
                            className={`py-3 pl-4 text-right font-medium whitespace-nowrap ${
                              isRevoked ? 'text-[#787b86]' : 'text-[#26a69a]'
                            }`}
                          >
                            {isRevoked ? 'Revoked' : 'Active'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Mobile Bottom Navigation (56px + safe-area-inset-bottom per ECOSYSTEM_CONTRACTS.md §7A) */}
      <nav
        aria-label="Mobile navigation"
        className="eco-mobile-nav sm:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#2a2e39] bg-[#131722]/95 backdrop-blur-sm"
      >
        <div className="grid h-[56px] grid-cols-4 items-center">
          {(
            [
              ['overview', 'Home', LayoutDashboard],
              ['terminal', 'Terminal', LineChart],
              ['stratlab', 'StratLab', FlaskConical],
              ['sessions', 'Sessions', Shield],
            ] as Array<[PortalTab, string, React.ComponentType<{ className?: string }>]>
          ).map(([tabId, label, Icon]) => {
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`eco-touch flex flex-col items-center justify-center gap-1 h-full text-[11px] font-medium cursor-pointer ${
                  active ? 'text-[#2962ff]' : 'text-[#787b86]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
