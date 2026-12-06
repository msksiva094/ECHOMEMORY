import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Scale,
  ScanSearch,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { detectConflictsWithAI, type RetrievalContextPayload } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import { createConflict, deleteConflict, updateConflictStatus } from '../lib/orgService';
import { formatDateTime, formatTimestamp, type Conflict } from '../types/models';

function severityStyle(sev: Conflict['severity']): string {
  switch (sev) {
    case 'critical':
      return 'text-red-600 dark:text-red-400 font-semibold';
    case 'high':
      return 'text-amber-700 dark:text-amber-400 font-semibold';
    case 'medium':
      return 'text-indigo-600 dark:text-indigo-400 font-medium';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function ConflictsView() {
  const {
    activeOrg,
    userProfile,
    currentRole,
    memories,
    documents,
    decisions,
    conflicts,
    focusedEntityId,
    clearFocusedEntity,
    navigateToEntity,
    selectedModel,
    pushToast,
  } = useApp();

  const [statusFilter, setStatusFilter] = useState<'all' | Conflict['status']>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (focusedEntityId) {
      setSelectedId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const filteredConflicts = useMemo(() => {
    if (statusFilter === 'all') return conflicts;
    return conflicts.filter((c) => c.status === statusFilter);
  }, [conflicts, statusFilter]);

  const selectedConflict = useMemo(
    () => filteredConflicts.find((c) => c.id === selectedId) ?? filteredConflicts[0] ?? null,
    [filteredConflicts, selectedId],
  );

  useEffect(() => {
    setResolutionNote(selectedConflict?.resolutionNote ?? '');
  }, [selectedConflict?.id, selectedConflict?.resolutionNote]);

  const totalScannableItems = memories.length + documents.filter((d) => d.status === 'indexed').length + decisions.length;

  const handleRunConflictScan = async () => {
    if (!activeOrg || !userProfile) return;
    if (totalScannableItems < 2) {
      pushToast('info', 'Add at least 2 memories, documents, or decisions to run a conflict scan.');
      return;
    }

    setScanning(true);
    try {
      const items: RetrievalContextPayload[] = [
        ...memories.slice(0, 18).map((m) => ({
          id: m.id,
          type: 'memory' as const,
          title: m.title,
          content: `${m.summary ? `${m.summary}\n` : ''}${m.content}`,
          updatedAt: formatTimestamp(m.updatedAt ?? m.createdAt),
        })),
        ...documents
          .filter((d) => d.status === 'indexed')
          .slice(0, 10)
          .map((d) => ({
            id: d.id,
            type: 'document' as const,
            title: d.title,
            content: `${d.summary}\n${d.extractedText.slice(0, 1800)}`,
            updatedAt: formatTimestamp(d.updatedAt ?? d.createdAt),
          })),
        ...decisions.slice(0, 12).map((dec) => ({
          id: dec.id,
          type: 'decision' as const,
          title: dec.title,
          content: `Status: ${dec.status}\nDecision: ${dec.decision}\nRationale: ${dec.rationale}`,
          updatedAt: formatTimestamp(dec.updatedAt ?? dec.createdAt),
        })),
      ];

      const timestampLookup = new Map(items.map((i) => [`${i.type}:${i.id}`, i.updatedAt ?? 'Unknown']));
      const result = await detectConflictsWithAI({ model: selectedModel, items });

      // Skip already-logged source pairs so scans are idempotent
      const existingPairs = new Set(
        conflicts
          .filter((c) => c.status !== 'dismissed')
          .map((c) => [ `${c.sourceAType}:${c.sourceAId}`, `${c.sourceBType}:${c.sourceBId}` ].sort().join('||')),
      );

      let addedCount = 0;
      for (const found of result.conflicts) {
        const pairKey = [`${found.sourceAType}:${found.sourceAId}`, `${found.sourceBType}:${found.sourceBId}`]
          .sort()
          .join('||');
        if (existingPairs.has(pairKey)) continue;
        existingPairs.add(pairKey);

        const newId = await createConflict({
          orgId: activeOrg.id,
          title: found.title,
          description: found.description,
          severity: found.severity,
          sourceAType: found.sourceAType,
          sourceAId: found.sourceAId,
          sourceATitle: found.sourceATitle,
          statementA: found.statementA,
          sourceATimestamp: timestampLookup.get(`${found.sourceAType}:${found.sourceAId}`) ?? 'Unknown',
          sourceBType: found.sourceBType,
          sourceBId: found.sourceBId,
          sourceBTitle: found.sourceBTitle,
          statementB: found.statementB,
          sourceBTimestamp: timestampLookup.get(`${found.sourceBType}:${found.sourceBId}`) ?? 'Unknown',
          aiExplanation: found.aiExplanation,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        setSelectedId(newId);
        addedCount += 1;
      }

      if (addedCount > 0) {
        pushToast('success', `Scan complete: ${addedCount} new contradiction(s) flagged for review.`);
      } else {
        pushToast('info', `Scanned ${result.scannedCount} records — no new contradictions found.`);
      }
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setScanning(false);
    }
  };

  const handleStatusChange = async (conflict: Conflict, nextStatus: Conflict['status']) => {
    if (!activeOrg || !userProfile) return;
    if ((nextStatus === 'resolved' || nextStatus === 'dismissed') && !resolutionNote.trim()) {
      pushToast('error', 'Please enter a resolution note explaining how this contradiction was resolved.');
      return;
    }
    setUpdating(true);
    try {
      await updateConflictStatus({
        orgId: activeOrg.id,
        conflictId: conflict.id,
        title: conflict.title,
        status: nextStatus,
        resolutionNote,
        actor: { uid: userProfile.uid, name: userProfile.displayName },
      });
      pushToast('success', `Conflict marked as ${nextStatus}.`);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setUpdating(false);
    }
  };

  const handleDelete = async (conflict: Conflict) => {
    if (!activeOrg) return;
    try {
      await deleteConflict(activeOrg.id, conflict.id);
      if (selectedId === conflict.id) setSelectedId(null);
      pushToast('success', 'Conflict record removed.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const jumpToSource = (type: Conflict['sourceAType'], id: string) => {
    if (type === 'memory') navigateToEntity('memory', id);
    else if (type === 'document') navigateToEntity('documents', id);
    else navigateToEntity('decisions', id);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Conflict Detection
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Audit your organization’s memories, documents, and decisions for contradictions and track resolutions.
          </p>
        </div>

        <button
          type="button"
          disabled={scanning || totalScannableItems < 2}
          onClick={() => void handleRunConflictScan()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ScanSearch className={`w-4 h-4 ${scanning ? 'animate-pulse' : ''}`} />
          {scanning ? 'Scanning knowledge base...' : `Run Gemini scan (${totalScannableItems})`}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit overflow-x-auto">
        {(['all', 'open', 'investigating', 'resolved', 'dismissed'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
              statusFilter === st
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {filteredConflicts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <Scale className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
            {conflicts.length === 0 ? 'No knowledge conflicts detected' : `No ${statusFilter} conflicts`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Click “Run Gemini scan” to compare your organization’s memories, uploaded documents, and logged decisions
            for conflicting facts, dates, or policies.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Conflict List */}
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {filteredConflicts.map((c) => (
              <div
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                className={`p-4 cursor-pointer transition-colors ${
                  selectedConflict?.id === c.id
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">{c.title}</h3>
                  <span className={`text-xs capitalize shrink-0 ${severityStyle(c.severity)}`}>{c.severity}</span>
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span className="capitalize">{c.status}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatTimestamp(c.createdAt)}</span>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{c.description}</p>
              </div>
            ))}
          </div>

          {/* Side-by-Side Comparison & Resolution */}
          {selectedConflict && (
            <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-xs mb-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span className={`capitalize ${severityStyle(selectedConflict.severity)}`}>
                      {selectedConflict.severity} severity
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="capitalize text-slate-600 dark:text-slate-300">
                      Status: {selectedConflict.status}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {selectedConflict.title}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                    {selectedConflict.description}
                  </p>
                </div>
                {currentRole === 'admin' && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(selectedConflict)}
                    title="Delete conflict"
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Side-by-Side Statements */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Source A · {selectedConflict.sourceAType}
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpToSource(selectedConflict.sourceAType, selectedConflict.sourceAId)}
                      className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Open
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {selectedConflict.sourceATitle}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">{selectedConflict.sourceATimestamp}</div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                    “{selectedConflict.statementA}”
                  </p>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Source B · {selectedConflict.sourceBType}
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpToSource(selectedConflict.sourceBType, selectedConflict.sourceBId)}
                      className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Open
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {selectedConflict.sourceBTitle}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">{selectedConflict.sourceBTimestamp}</div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
                    “{selectedConflict.statementB}”
                  </p>
                </div>
              </div>

              {selectedConflict.aiExplanation && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Conflict analysis
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {selectedConflict.aiExplanation}
                  </p>
                </div>
              )}

              {/* Resolution Workflow */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Resolution &amp; audit trail
                </h3>

                {(selectedConflict.status === 'resolved' || selectedConflict.status === 'dismissed') && (
                  <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      {selectedConflict.status === 'resolved' ? 'Resolved' : 'Dismissed'} by{' '}
                      {selectedConflict.resolvedByName || 'Team member'} ·{' '}
                      {formatDateTime(selectedConflict.resolvedAt)}
                    </div>
                    <p>{selectedConflict.resolutionNote}</p>
                  </div>
                )}

                <textarea
                  rows={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  disabled={
                    (selectedConflict.status === 'resolved' || selectedConflict.status === 'dismissed') &&
                    currentRole === 'member'
                  }
                  placeholder="Document which source is authoritative and what action was taken..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                />

                <div className="flex flex-wrap items-center gap-2">
                  {selectedConflict.status === 'open' && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => void handleStatusChange(selectedConflict, 'investigating')}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Mark investigating
                    </button>
                  )}
                  {(selectedConflict.status === 'open' || selectedConflict.status === 'investigating') && (
                    <>
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleStatusChange(selectedConflict, 'resolved')}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                      >
                        Resolve conflict
                      </button>
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleStatusChange(selectedConflict, 'dismissed')}
                        className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                  {(selectedConflict.status === 'resolved' || selectedConflict.status === 'dismissed') &&
                    (currentRole === 'admin' || currentRole === 'manager') && (
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => void handleStatusChange(selectedConflict, 'open')}
                        className="px-3.5 py-2 text-xs font-medium text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/30"
                      >
                        Reopen conflict
                      </button>
                    )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
