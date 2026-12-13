import React from 'react';
import { ArrowUpRight, RefreshCw, AlertTriangle } from 'lucide-react';
import { buildStratLabDeepLink } from '../lib/summaryClient.ts';
import type { StratLabSummary, SummaryFetchState } from '../types.ts';

interface StratLabCardProps {
  stratlabUrl: string;
  state: SummaryFetchState<StratLabSummary>;
  onRetry: () => void;
}

function formatDateShort(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export const StratLabCard: React.FC<StratLabCardProps> = ({
  stratlabUrl,
  state,
  onRetry,
}) => {
  const strategiesHref = buildStratLabDeepLink(stratlabUrl, 'strategies');

  return (
    <section
      aria-labelledby="stratlab-card-heading"
      data-testid="stratlab-summary-card"
      className="eco-card flex flex-col justify-between p-5 sm:p-6"
    >
      <div>
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#2a2e39]">
          <div className="min-w-0">
            <h2 id="stratlab-card-heading" className="text-base font-semibold text-[#d1d4dc]">
              StratLab-Pro
            </h2>
            <p className="mt-1 text-xs text-[#787b86]">
              Backtests · Jobs · Trade Journal
            </p>
          </div>
          <a
            href={strategiesHref}
            className="eco-touch inline-flex items-center gap-1.5 rounded-[8px] border border-[#2a2e39] px-3 py-2 text-xs font-medium text-[#d1d4dc] hover:bg-[#1c2231] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open StratLab</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        {state.status === 'loading' && (
          <div className="py-5 space-y-4" aria-busy="true" aria-label="Loading StratLab summary">
            <div className="grid grid-cols-3 gap-4 pb-4 border-b border-[#2a2e39]">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 w-16 rounded bg-[#1e2433]" />
                  <div className="h-6 w-14 rounded bg-[#1e2433]" />
                </div>
              ))}
            </div>
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-11 w-full rounded bg-[#1e2433]/60" />
              ))}
            </div>
          </div>
        )}

        {state.status === 'unauthorized' && (
          <div className="py-10 text-center space-y-3" data-testid="stratlab-unauthorized">
            <AlertTriangle className="mx-auto h-6 w-6 text-[#787b86]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#d1d4dc]">Session not recognized by StratLab-Pro</p>
            <p className="text-xs text-[#787b86] max-w-sm mx-auto">{state.message}</p>
            <div className="pt-2 flex items-center justify-center gap-3">
              <a
                href={strategiesHref}
                className="eco-touch inline-flex items-center justify-center rounded-[8px] bg-[#2962ff] px-4 py-2 text-xs font-medium text-white hover:bg-[#1e53e5]"
              >
                Open StratLab-Pro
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
          <div className="py-10 text-center space-y-3" data-testid="stratlab-unavailable">
            <AlertTriangle className="mx-auto h-6 w-6 text-[#787b86]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#d1d4dc]">StratLab-Pro Unavailable / Offline</p>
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
            <dl className="grid grid-cols-3 gap-4 pb-5 border-b border-[#2a2e39]">
              <div>
                <dt className="text-xs text-[#787b86]">Running Jobs</dt>
                <dd className="mt-1 text-lg font-semibold text-[#d1d4dc] eco-tabular">
                  {state.data.runningJobs}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#787b86]">Fills (7d)</dt>
                <dd className="mt-1 text-lg font-semibold text-[#d1d4dc] eco-tabular">
                  {state.data.fillsLast7d}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#787b86]">Drift Warnings</dt>
                <dd
                  className={`mt-1 text-lg font-semibold eco-tabular ${
                    state.data.driftWarnings > 0 ? 'text-[#ef5350]' : 'text-[#26a69a]'
                  }`}
                >
                  {state.data.driftWarnings === 0
                    ? '0 clear'
                    : `${state.data.driftWarnings} flagged`}
                </dd>
              </div>
            </dl>

            <div className="mt-4">
              {state.data.recentBacktests.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#787b86]">
                  No completed backtests yet. Run a strategy evaluation in StratLab-Pro.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#2a2e39] text-xs font-medium text-[#787b86]">
                        <th className="py-2 pr-3 font-medium">Strategy</th>
                        <th className="py-2 px-3 text-right font-medium">CAGR</th>
                        <th className="py-2 pl-3 text-right font-medium">Max DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2a2e39]/60 text-sm">
                      {state.data.recentBacktests.map((bt) => {
                        const cagrUp = bt.cagrPct >= 0;
                        return (
                          <tr key={bt.id} className="hover:bg-[#192030] transition-colors">
                            <td className="py-2.5 pr-3">
                              <a
                                href={buildStratLabDeepLink(stratlabUrl, 'backtests', {
                                  backtestId: bt.id,
                                })}
                                className="flex flex-col py-0.5 text-[#d1d4dc] hover:text-white"
                              >
                                <span className="font-medium leading-tight truncate max-w-[200px]">
                                  {bt.strategyName}
                                </span>
                                <span className="text-xs text-[#787b86] eco-tabular">
                                  Run #{bt.id} · {formatDateShort(bt.finishedAt)}
                                </span>
                              </a>
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-medium eco-tabular whitespace-nowrap ${
                                cagrUp ? 'text-[#26a69a]' : 'text-[#ef5350]'
                              }`}
                            >
                              {cagrUp ? '+' : ''}
                              {bt.cagrPct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 pl-3 text-right font-medium text-[#ef5350] eco-tabular whitespace-nowrap">
                              {bt.maxDrawdownPct.toFixed(1)}%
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
          <a
            href={buildStratLabDeepLink(stratlabUrl, 'journal')}
            className="hover:text-[#d1d4dc] transition-colors"
          >
            View Trade Journal
          </a>
          <span className="eco-tabular">
            Updated {new Date(state.data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      )}
    </section>
  );
};
