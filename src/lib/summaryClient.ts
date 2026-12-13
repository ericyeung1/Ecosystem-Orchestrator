import type { StratLabSummary, SummaryFetchState, TerminalSummary } from '../types.ts';

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function parseTerminalSummary(raw: unknown): TerminalSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.service !== 'terminal' || typeof obj.generatedAt !== 'string') return null;
  if (!Array.isArray(obj.watchlist)) return null;
  if (
    !isFiniteNum(obj.activeAlerts) ||
    !isFiniteNum(obj.triggeredAlerts24h) ||
    !isFiniteNum(obj.openPaperPositions) ||
    !isFiniteNum(obj.paperDayPnl) ||
    typeof obj.paperCurrency !== 'string'
  ) {
    return null;
  }

  const watchlist = obj.watchlist
    .slice(0, 10)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      instrumentId: String(item.instrumentId || ''),
      displaySymbol: String(item.displaySymbol || ''),
      last: Number(item.last),
      changePct: Number(item.changePct),
    }))
    .filter(
      (item) =>
        item.instrumentId.length > 0 &&
        item.displaySymbol.length > 0 &&
        Number.isFinite(item.last) &&
        Number.isFinite(item.changePct),
    );

  return {
    service: 'terminal',
    generatedAt: obj.generatedAt,
    watchlist,
    activeAlerts: obj.activeAlerts,
    triggeredAlerts24h: obj.triggeredAlerts24h,
    openPaperPositions: obj.openPaperPositions,
    paperDayPnl: obj.paperDayPnl,
    paperCurrency: obj.paperCurrency,
  };
}

export function parseStratLabSummary(raw: unknown): StratLabSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.service !== 'stratlab' || typeof obj.generatedAt !== 'string') return null;
  if (!Array.isArray(obj.recentBacktests)) return null;
  if (
    !isFiniteNum(obj.runningJobs) ||
    !isFiniteNum(obj.fillsLast7d) ||
    !isFiniteNum(obj.driftWarnings)
  ) {
    return null;
  }

  const recentBacktests = obj.recentBacktests
    .slice(0, 5)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || ''),
      strategyName: String(item.strategyName || ''),
      cagrPct: Number(item.cagrPct),
      maxDrawdownPct: Number(item.maxDrawdownPct),
      finishedAt: String(item.finishedAt || ''),
    }))
    .filter(
      (item) =>
        item.id.length > 0 &&
        item.strategyName.length > 0 &&
        Number.isFinite(item.cagrPct) &&
        Number.isFinite(item.maxDrawdownPct),
    );

  return {
    service: 'stratlab',
    generatedAt: obj.generatedAt,
    recentBacktests,
    runningJobs: obj.runningJobs,
    fillsLast7d: obj.fillsLast7d,
    driftWarnings: obj.driftWarnings,
  };
}

export async function fetchEcoSummary<T>(
  baseUrl: string,
  parser: (raw: unknown) => T | null,
  options?: { timeoutMs?: number; fetchImpl?: typeof fetch },
): Promise<SummaryFetchState<T>> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const fetchFn = options?.fetchImpl ?? fetch;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`${cleanBase}/api/eco/summary`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (res.status === 401) {
      return {
        status: 'unauthorized',
        message: 'Sign-in required to view live summary data.',
      };
    }

    if (!res.ok) {
      return {
        status: 'unavailable',
        message: `Service returned HTTP ${res.status}.`,
      };
    }

    const body: unknown = await res.json();
    const parsed = parser(body);
    if (!parsed) {
      return {
        status: 'unavailable',
        message: 'Received an unexpected summary payload.',
      };
    }

    return { status: 'ok', data: parsed };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      status: 'unavailable',
      message: isAbort
        ? 'Request timed out while contacting service.'
        : 'Service is currently unreachable or offline.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildTerminalDeepLink(
  terminalPublicUrl: string,
  params?: { instrumentId?: string; tf?: string; strategyId?: string; backtestId?: string },
): string {
  const base = terminalPublicUrl.replace(/\/+$/, '');
  const url = new URL(`${base}/workspace`);
  if (params?.instrumentId) url.searchParams.set('instrumentId', params.instrumentId);
  if (params?.tf) url.searchParams.set('tf', params.tf);
  if (params?.strategyId) url.searchParams.set('strategyId', params.strategyId);
  if (params?.backtestId) url.searchParams.set('backtestId', params.backtestId);
  return url.toString();
}

export type StratLabPage =
  | 'datasets'
  | 'strategies'
  | 'backtests'
  | 'optimization'
  | 'validation'
  | 'portfolio'
  | 'risk'
  | 'blotter'
  | 'smart-money'
  | 'journal'
  | 'ai'
  | 'settings';

export function buildStratLabDeepLink(
  stratlabPublicUrl: string,
  page: StratLabPage,
  params?: { strategyId?: string; backtestId?: string; symbol?: string; snapshotId?: string },
): string {
  const base = stratlabPublicUrl.replace(/\/+$/, '');
  const url = new URL(`${base}/research/${page}`);
  if (params?.strategyId) url.searchParams.set('strategyId', params.strategyId);
  if (params?.backtestId) url.searchParams.set('backtestId', params.backtestId);
  if (params?.symbol) url.searchParams.set('symbol', params.symbol);
  if (params?.snapshotId) url.searchParams.set('snapshotId', params.snapshotId);
  return url.toString();
}
