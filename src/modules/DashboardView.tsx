import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Brain,
  FileText,
  FolderKanban,
  GitBranch,
  History,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDateTime, formatTimestamp, toIsoString } from '../types/models';

export function DashboardView() {
  const {
    activeOrg,
    memories,
    documents,
    decisions,
    conflicts,
    projects,
    activities,
    members,
    setActiveModule,
    navigateToEntity,
  } = useApp();

  const openConflicts = useMemo(
    () => conflicts.filter((c) => c.status === 'open' || c.status === 'investigating'),
    [conflicts],
  );
  const activeProjects = useMemo(
    () => projects.filter((p) => p.status === 'active' || p.status === 'planning'),
    [projects],
  );
  const indexedDocsCount = useMemo(
    () => documents.filter((d) => d.status === 'indexed').length,
    [documents],
  );

  // Build real cumulative knowledge growth series from actual Firestore createdAt dates
  const growthSeries = useMemo(() => {
    const allDated = [
      ...memories.map((m) => ({ date: toIsoString(m.createdAt).slice(0, 10), type: 'memory' })),
      ...documents.map((d) => ({ date: toIsoString(d.createdAt).slice(0, 10), type: 'document' })),
      ...decisions.map((d) => ({ date: toIsoString(d.createdAt).slice(0, 10), type: 'decision' })),
    ];

    if (allDated.length === 0) return [];

    const byDate = new Map<string, { date: string; memories: number; documents: number; decisions: number }>();
    for (const item of allDated) {
      if (!byDate.has(item.date)) {
        byDate.set(item.date, { date: item.date, memories: 0, documents: 0, decisions: 0 });
      }
      const bucket = byDate.get(item.date)!;
      if (item.type === 'memory') bucket.memories += 1;
      else if (item.type === 'document') bucket.documents += 1;
      else bucket.decisions += 1;
    }

    const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    let cumM = 0;
    let cumD = 0;
    let cumDec = 0;
    return sorted.map((row) => {
      cumM += row.memories;
      cumD += row.documents;
      cumDec += row.decisions;
      return {
        date: row.date.slice(5),
        total: cumM + cumD + cumDec,
        memories: cumM,
        documents: cumD,
        decisions: cumDec,
      };
    });
  }, [memories, documents, decisions]);

  const kpis = [
    {
      label: 'Total Memories',
      value: memories.length,
      detail: `${memories.filter((m) => m.importance >= 4).length} high importance`,
      icon: Brain,
      module: 'memory' as const,
    },
    {
      label: 'Indexed Documents',
      value: documents.length,
      detail: `${indexedDocsCount} searchable by AI`,
      icon: FileText,
      module: 'documents' as const,
    },
    {
      label: 'Logged Decisions',
      value: decisions.length,
      detail: `${decisions.filter((d) => d.status === 'approved').length} approved`,
      icon: GitBranch,
      module: 'decisions' as const,
    },
    {
      label: 'Open Conflicts',
      value: openConflicts.length,
      detail: `${conflicts.filter((c) => c.status === 'resolved').length} resolved`,
      icon: AlertTriangle,
      module: 'conflicts' as const,
      alert: openConflicts.length > 0,
    },
    {
      label: 'Active Projects',
      value: activeProjects.length,
      detail: `${members.filter((m) => m.status === 'active').length} active members`,
      icon: FolderKanban,
      module: 'projects' as const,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Workspace Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-white tracking-tight">
            {activeOrg?.name} Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {activeOrg?.description || 'Real-time institutional knowledge, decisions, and conflict governance.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveModule('memory')}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Add memory
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('documents')}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Upload document
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('assistant')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Bot className="w-3.5 h-3.5" />
            Query AI Assistant
          </button>
        </div>
      </div>

      {/* Real-time KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => setActiveModule(kpi.module)}
              className="text-left p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-700 rounded-xl transition-colors"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</span>
                <Icon
                  className={`w-4 h-4 ${
                    kpi.alert
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
              </div>
              <div className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-white">
                {kpi.value}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">{kpi.detail}</div>
            </button>
          );
        })}
      </div>

      {/* Growth Chart & Open Conflicts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Knowledge Growth
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cumulative memories, documents, and decisions recorded in Firestore
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveModule('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Full analytics
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {growthSeries.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Your knowledge timeline will appear here as records are created
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                ECHOMEMORY never displays fabricated metrics. Create your first memory, upload a document, or log a
                decision to start building your institutional baseline.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={growthSeries} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="echoTotalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.18} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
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
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Total Records"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#echoTotalGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Open Conflicts Panel */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Attention Required
            </h2>
            <button
              type="button"
              onClick={() => setActiveModule('conflicts')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              View all
            </button>
          </div>

          {openConflicts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Zero open conflicts</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
                Run a Gemini conflict scan whenever new policies or decisions are added.
              </p>
              <button
                type="button"
                onClick={() => setActiveModule('conflicts')}
                className="px-3 py-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-900 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
              >
                Open Conflict Detection
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {openConflicts.slice(0, 5).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigateToEntity('conflicts', c.id)}
                  className="w-full text-left py-3 first:pt-0 hover:opacity-80 transition-opacity"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">{c.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                    {c.severity} severity · {c.status} · {formatTimestamp(c.createdAt)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity & Latest Decisions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-slate-400" />
              Recent Activity
            </h2>
            <button
              type="button"
              onClick={() => setActiveModule('activity')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Full audit log
            </button>
          </div>

          {activities.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No workspace activity recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activities.slice(0, 8).map((act) => (
                <div key={act.id} className="py-3 first:pt-0 flex items-start justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{act.actorName}</span>{' '}
                    <span className="text-slate-500 dark:text-slate-400">{act.action.replace(/_/g, ' ')}</span>{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">{act.entityTitle}</span>
                    {act.details && (
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate">{act.details}</div>
                    )}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
                    {formatDateTime(act.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Decisions
            </h2>
            <button
              type="button"
              onClick={() => setActiveModule('decisions')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              All decisions
            </button>
          </div>

          {decisions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              No decisions logged yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {decisions.slice(0, 6).map((dec) => (
                <button
                  key={dec.id}
                  type="button"
                  onClick={() => navigateToEntity('decisions', dec.id)}
                  className="w-full text-left py-3 first:pt-0 hover:opacity-80 transition-opacity"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{dec.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                    {dec.status.replace('_', ' ')} · {dec.impact} impact · Owner: {dec.ownerName}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
