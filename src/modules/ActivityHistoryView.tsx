import React, { useMemo, useState } from 'react';
import { ArrowUpRight, History, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDateTime, type ActivityLog, type NavModuleId } from '../types/models';

const ENTITY_TYPES: ('all' | ActivityLog['entityType'])[] = [
  'all',
  'memory',
  'document',
  'decision',
  'conflict',
  'project',
  'member',
  'organization',
];

export function ActivityHistoryView() {
  const { activities, navigateToEntity } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ActivityLog['entityType']>('all');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((a) => {
      if (typeFilter !== 'all' && a.entityType !== typeFilter) return false;
      if (!q) return true;
      return (
        a.actorName.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.entityTitle.toLowerCase().includes(q) ||
        a.details.toLowerCase().includes(q)
      );
    });
  }, [activities, searchQuery, typeFilter]);

  const jumpTo = (act: ActivityLog) => {
    const map: Partial<Record<ActivityLog['entityType'], NavModuleId>> = {
      memory: 'memory',
      document: 'documents',
      decision: 'decisions',
      conflict: 'conflicts',
      project: 'projects',
      member: 'users',
      organization: 'organization',
    };
    const mod = map[act.entityType];
    if (mod) navigateToEntity(mod, act.entityId || null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Activity History</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Immutable audit trail of organizational memory mutations, uploads, decisions, and access changes.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter audit log by member, action, or entity..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg overflow-x-auto">
          {ENTITY_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                typeFilter === t
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <History className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <p className="text-xs text-slate-500 dark:text-slate-400">No activity records match your filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4 text-right">Jump</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((act) => (
                  <tr key={act.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateTime(act.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {act.actorName}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {act.action.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                      <span className="capitalize text-slate-400">{act.entityType}: </span>
                      {act.entityTitle}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {act.details}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {act.entityId && (
                        <button
                          type="button"
                          onClick={() => jumpTo(act)}
                          className="p-1 rounded text-slate-400 hover:text-indigo-600"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
