import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchGeminiMetrics } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import type { GeminiMetricsResponse } from '../types/models';

export function AnalyticsView() {
  const { memories, documents, decisions, conflicts, projects, activities, pushToast } = useApp();
  const [apiMetrics, setApiMetrics] = useState<GeminiMetricsResponse | null>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  const loadMetrics = async () => {
    setLoadingMetrics(true);
    try {
      const data = await fetchGeminiMetrics();
      setApiMetrics(data);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setLoadingMetrics(false);
    }
  };

  useEffect(() => {
    void loadMetrics();
  }, []);

  const entityDistribution = useMemo(
    () => [
      { name: 'Memories', count: memories.length },
      { name: 'Documents', count: documents.length },
      { name: 'Decisions', count: decisions.length },
      { name: 'Projects', count: projects.length },
      { name: 'Conflicts', count: conflicts.length },
    ],
    [memories.length, documents.length, decisions.length, projects.length, conflicts.length],
  );

  const categoryDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    memories.forEach((m) => counts.set(m.category, (counts.get(m.category) ?? 0) + 1));
    documents.forEach((d) => counts.set(d.category, (counts.get(d.category) ?? 0) + 1));
    return Array.from(counts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [memories, documents]);

  const decisionBreakdown = useMemo(() => {
    const statuses = ['proposed', 'under_review', 'approved', 'superseded', 'rejected'] as const;
    return statuses.map((s) => ({
      status: s.replace('_', ' '),
      count: decisions.filter((d) => d.status === s).length,
    }));
  }, [decisions]);

  const totalIndexedWords = useMemo(
    () => documents.reduce((sum, d) => sum + (d.wordCount || 0), 0),
    [documents],
  );

  const vectorizedCount = useMemo(
    () =>
      memories.filter((m) => m.embedding?.length > 0).length +
      documents.filter((d) => d.embedding?.length > 0).length +
      decisions.filter((d) => d.embedding?.length > 0).length,
    [memories, documents, decisions],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Analytics &amp; Usage
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Live knowledge base metrics derived strictly from Firestore and server-side Gemini telemetry.
          </p>
        </div>
        <button
          type="button"
          disabled={loadingMetrics}
          onClick={() => void loadMetrics()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? 'animate-spin' : ''}`} />
          Refresh metrics
        </button>
      </div>

      {/* Summary Numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Indexed Document Words</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
            {totalIndexedWords.toLocaleString()}
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Semantic Embeddings Stored</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
            {vectorizedCount}
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Audit Events Logged</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
            {activities.length}
          </div>
        </div>
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="text-xs text-slate-500 dark:text-slate-400">Conflict Resolution Rate</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white mt-2">
            {conflicts.length === 0
              ? '—'
              : `${Math.round(
                  (conflicts.filter((c) => c.status === 'resolved' || c.status === 'dismissed').length /
                    conflicts.length) *
                    100,
                )}%`}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
            Knowledge Repository Composition
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
            Actual count of stored entities across modules
          </p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={entityDistribution} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.18} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Records" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1">
            Decision Lifecycle Breakdown
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
            Distribution of decisions by governance state
          </p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={decisionBreakdown} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.18} />
                <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#1e293b',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Decisions" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Category Table + Live Gemini API Reliability Monitor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
            Top Knowledge Categories
          </h2>
          {categoryDistribution.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No categorized memories or documents yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {categoryDistribution.map((row) => (
                <div key={row.category} className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-700 dark:text-slate-300">{row.category}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {row.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Gemini API Reliability Monitor
            </h2>
            <span className="text-xs font-mono text-slate-500">
              {apiMetrics?.apiKeyConfigured ? 'Server key configured' : 'API key missing'}
            </span>
          </div>

          {apiMetrics ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Requests</div>
                  <div className="font-mono tabular-nums text-lg font-semibold mt-0.5">{apiMetrics.totalRequests}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Avg Latency</div>
                  <div className="font-mono tabular-nums text-lg font-semibold mt-0.5">
                    {apiMetrics.averageLatencyMs}ms
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Backoff Retries</div>
                  <div className="font-mono tabular-nums text-lg font-semibold mt-0.5">
                    {apiMetrics.retriesPerformed}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Quota / 429s</div>
                  <div className="font-mono tabular-nums text-lg font-semibold mt-0.5">
                    {apiMetrics.quotaExhaustedCount + apiMetrics.rateLimitedCount}
                  </div>
                </div>
              </div>

              {Object.keys(apiMetrics.byModel).length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                        <th className="py-2">Model</th>
                        <th className="py-2 text-right">Calls</th>
                        <th className="py-2 text-right">Succeeded</th>
                        <th className="py-2 text-right">Avg Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {Object.entries(apiMetrics.byModel).map(([modelId, stat]) => (
                        <tr key={modelId}>
                          <td className="py-2 text-slate-700 dark:text-slate-200">{modelId}</td>
                          <td className="py-2 text-right">{stat.requests}</td>
                          <td className="py-2 text-right text-emerald-600 dark:text-emerald-400">{stat.successes}</td>
                          <td className="py-2 text-right">{stat.avgLatencyMs}ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {apiMetrics.recentErrors.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-medium text-slate-500 mb-1.5">Recent API Notices</div>
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {apiMetrics.recentErrors.slice(0, 4).map((e, i) => (
                      <div key={i} className="text-[11px] text-red-600 dark:text-red-400">
                        <span className="font-mono">[{e.code}]</span> {e.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">Loading server metrics...</p>
          )}
        </div>
      </div>
    </div>
  );
}
