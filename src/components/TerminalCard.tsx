import React from 'react';
import { ArrowUpRight, RefreshCw, AlertTriangle } from 'lucide-react';
import { buildTerminalDeepLink } from '../lib/summaryClient.ts';
import type { SummaryFetchState, TerminalSummary } from '../types.ts';

interface TerminalCardProps {
  terminalUrl: string;
  state: SummaryFetchState<TerminalSummary>;
  onRetry: () => void;
}

function formatPrice(val: number): string {
  if (val >= 1000) return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (val < 5) return val.toFixed(4);
  return val.toFixed(2);
}

function formatSignedCurrency(val: number, currency: string): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  const abs = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${abs} ${currency}`;
}

export const TerminalCard: React.FC<TerminalCardProps> = ({
  terminalUrl,
  state,
  onRetry,
}) => {
  const workspaceHref = buildTerminalDeepLink(terminalUrl);

  return (
    <section
      aria-labelledby="terminal-card-heading"
      data-testid="terminal-summary-card"
      className="eco-card flex flex-col justify-between p-5 sm:p-6"
    >
      <div>
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#2a2e39]">
          <div className="min-w-0">
            <h2 id="terminal-card-heading" className="text-base font-semibold text-[#d1d4dc]">
              Terminal
            </h2>
            <p className="mt-1 text-xs text-[#787b86]">
              Live Watchlist · Paper OMS · Alerts
            </p>
          </div>
          <a
            href={workspaceHref}
            className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] px-3 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Terminal</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        {state.status === 'loading' && (
          <div className="py-5 space-y-4" aria-busy="true" aria-label="Loading Terminal summary">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-4 border-b border-[#2a2e39]">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 w-20 rounded bg-[#1e2433]" />
                  <div className="h-6 w-24 rounded bg-[#1e2433]" />
                </div>
              ))}
            </div>
            <div className="space-y-2.5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-10 w-full rounded bg-[#1e2433]/60" />
              ))}
            </div>
          </div>
        )}

        {state.status === 'unauthorized' && (
          <div className="py-10 text-center space-y-3" data-testid="terminal-unauthorized">
            <AlertTriangle className="mx-auto h-6 w-6 text-[#787b86]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#d1d4dc]">Session not recognized by Terminal</p>
            <p className="text-xs text-[#787b86] max-w-sm mx-auto">{state.message}</p>
            <div className="pt-2 flex items-center justify-center gap-3">
              <a
                href={workspaceHref}
                className="eco-touch inline-flex items-center justify-center rounded-[8px] bg-[#2962ff] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e53e5]"
              >
                Open Terminal
              </a>
              <button
                type="button"
                onClick={onRetry}
                className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] px-3.5 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          </div>
        )}

        {state.status === 'unavailable' && (
          <div className="py-10 text-center space-y-3" data-testid="terminal-unavailable">
            <AlertTriangle className="mx-auto h-6 w-6 text-[#787b86]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#d1d4dc]">Terminal Unavailable / Offline</p>
            <p className="text-xs text-[#787b86] max-w-sm mx-auto">{state.message}</p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onRetry}
                className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] px-4 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry Connection
              </button>
            </div>
          </div>
        )}

        {state.status === 'ok' && (
          <div className="pt-5">
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 pb-5 border-b border-[#2a2e39]">
              <div>
                <dt className="text-xs text-[#787b86]">Paper Day P&amp;L</dt>
                <dd
                  className={`mt-1 text-lg font-semibold eco-tabular ${
                    state.data.paperDayPnl > 0
                      ? 'text-[#26a69a]'
                      : state.data.paperDayPnl < 0
                        ? 'text-[#ef5350]'
                        : 'text-[#d1d4dc]'
                  }`}
                >
                  {formatSignedCurrency(state.data.paperDayPnl, state.data.paperCurrency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#787b86]">Open Paper Positions</dt>
                <dd className="mt-1 text-lg font-semibold text-[#d1d4dc] eco-tabular">
                  {state.data.openPaperPositions}
                </dd>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <dt className="text-xs text-[#787b86]">Alerts</dt>
                <dd className="mt-1 text-lg font-semibold text-[#d1d4dc] eco-tabular">
                  {state.data.activeAlerts} active
                  <span className="text-xs font-normal text-[#787b86]">
                    {' '}· {state.data.triggeredAlerts24h} triggered 24h
                  </span>
                </dd>
              </div>
            </dl>

            <div className="mt-4">
              {state.data.watchlist.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#787b86]">
                  No instruments in watchlist yet. Add symbols in Terminal to monitor them here.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#2a2e39] text-xs font-medium text-[#787b86]">
                        <th className="py-2 pr-3 font-medium">Instrument</th>
                        <th className="py-2 px-3 text-right font-medium">Last</th>
                        <th className="py-2 pl-3 text-right font-medium">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2a2e39]/60 text-sm">
                      {state.data.watchlist.map((item) => {
                        const isUp = item.changePct > 0;
                        const isDown = item.changePct < 0;
                        const changeText = `${isUp ? '+' : ''}${item.changePct.toFixed(2)}%`;
                        return (
                          <tr key={item.instrumentId} className="hover:bg-[#192030] transition-colors">
                            <td className="py-2.5 pr-3">
                              <a
                                href={buildTerminalDeepLink(terminalUrl, {
                                  instrumentId: item.instrumentId,
                                })}
                                className="flex flex-col py-0.5 text-[#d1d4dc] hover:text-white"
                              >
                                <span className="font-medium leading-tight">{item.displaySymbol}</span>
                                <span className="text-xs text-[#787b86] truncate max-w-[180px]">
                                  {item.instrumentId}
                                </span>
                              </a>
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium text-[#d1d4dc] eco-tabular whitespace-nowrap">
                              {formatPrice(item.last)}
                            </td>
                            <td
                              className={`py-2.5 pl-3 text-right font-medium eco-tabular whitespace-nowrap ${
                                isUp
                                  ? 'text-[#26a69a]'
                                  : isDown
                                    ? 'text-[#ef5350]'
                                    : 'text-[#787b86]'
                              }`}
                            >
                              {changeText}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {state.status === 'ok' && (
        <div className="mt-4 pt-3 border-t border-[#2a2e39] flex items-center justify-between text-xs text-[#787b86]">
          <span>Paper trading mode only</span>
          <span className="eco-tabular">
            Updated {new Date(state.data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      )}
    </section>
  );
};
