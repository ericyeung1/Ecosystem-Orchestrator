export interface PortalConfig {
  shellUrl: string;
  terminalPublicUrl: string;
  stratlabPublicUrl: string;
  ownerSub: string;
  bootstrapRequired: boolean;
  contractVersion: string;
}

export interface AuthUser {
  sub: string;
  name: string;
  roles: ('owner' | 'viewer')[];
}

export interface SessionRecord {
  sid: string;
  sub: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  ip: string | null;
  userAgent: string | null;
}

export interface WatchlistItem {
  instrumentId: string;
  displaySymbol: string;
  last: number;
  changePct: number;
}

export interface TerminalSummary {
  service: 'terminal';
  generatedAt: string;
  watchlist: WatchlistItem[];
  activeAlerts: number;
  triggeredAlerts24h: number;
  openPaperPositions: number;
  paperDayPnl: number;
  paperCurrency: string;
}

export interface BacktestSummaryItem {
  id: string;
  strategyName: string;
  cagrPct: number;
  maxDrawdownPct: number;
  finishedAt: string;
}

export interface StratLabSummary {
  service: 'stratlab';
  generatedAt: string;
  recentBacktests: BacktestSummaryItem[];
  runningJobs: number;
  fillsLast7d: number;
  driftWarnings: number;
}

export type SummaryFetchState<T> =
  | { status: 'loading' }
  | { status: 'ok'; data: T }
  | { status: 'unauthorized'; message: string }
  | { status: 'unavailable'; message: string };

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'eco-app-switcher': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          current?: 'shell' | 'terminal' | 'stratlab';
          'shell-url'?: string;
          'terminal-url'?: string;
          'stratlab-url'?: string;
          align?: 'left' | 'right';
        },
        HTMLElement
      >;
    }
  }
}
