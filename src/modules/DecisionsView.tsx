import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Edit3,
  GitBranch,
  History,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { analyzeDecisionWithAI, generateTextEmbedding } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import {
  createDecision,
  deleteDecision,
  listDecisionHistory,
  saveDecisionAnalysis,
  updateDecision,
} from '../lib/orgService';
import { retrieveOrganizationalContext, toRetrievalPayload } from '../lib/retrieval';
import { formatDateTime, formatTimestamp, type Decision, type DecisionHistory } from '../types/models';

const STATUS_OPTIONS: Decision['status'][] = [
  'proposed',
  'under_review',
  'approved',
  'superseded',
  'rejected',
];

const IMPACT_OPTIONS: Decision['impact'][] = ['low', 'medium', 'high', 'critical'];

function statusColor(status: Decision['status']): string {
  switch (status) {
    case 'approved':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'under_review':
      return 'text-amber-700 dark:text-amber-400';
    case 'rejected':
      return 'text-red-600 dark:text-red-400';
    case 'superseded':
      return 'text-slate-500 dark:text-slate-400';
    default:
      return 'text-indigo-600 dark:text-indigo-400';
  }
}

export function DecisionsView() {
  const {
    activeOrg,
    userProfile,
    currentRole,
    members,
    projects,
    memories,
    documents,
    decisions,
    focusedEntityId,
    clearFocusedEntity,
    navigateToEntity,
    selectedModel,
    pushToast,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<DecisionHistory[]>([]);
  const [analyzing, setAnalyzing] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Decision | null>(null);
  const [title, setTitle] = useState('');
  const [context, setContext] = useState('');
  const [decisionText, setDecisionText] = useState('');
  const [rationale, setRationale] = useState('');
  const [consequences, setConsequences] = useState('');
  const [status, setStatus] = useState<Decision['status']>('proposed');
  const [impact, setImpact] = useState<Decision['impact']>('medium');
  const [ownerId, setOwnerId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [relatedDocumentIds, setRelatedDocumentIds] = useState<string[]>([]);
  const [relatedMemoryIds, setRelatedMemoryIds] = useState<string[]>([]);
  const [tagsInput, setTagsInput] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (focusedEntityId) {
      setSelectedId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const selectedDecision = useMemo(
    () => decisions.find((d) => d.id === selectedId) ?? null,
    [decisions, selectedId],
  );

  useEffect(() => {
    if (!activeOrg || !selectedDecision) {
      setHistory([]);
      return;
    }
    let active = true;
    listDecisionHistory(activeOrg.id, selectedDecision.id)
      .then((h) => {
        if (active) setHistory(h);
      })
      .catch(() => {
        if (active) setHistory([]);
      });
    return () => {
      active = false;
    };
  }, [activeOrg, selectedDecision]);

  const filteredDecisions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decisions.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.decision.toLowerCase().includes(q) ||
        d.rationale.toLowerCase().includes(q) ||
        d.ownerName.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [decisions, searchQuery, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setContext('');
    setDecisionText('');
    setRationale('');
    setConsequences('');
    setStatus('proposed');
    setImpact('medium');
    setOwnerId(userProfile?.uid ?? '');
    setProjectId('');
    setRelatedDocumentIds([]);
    setRelatedMemoryIds([]);
    setTagsInput('');
    setChangeNote('');
    setModalOpen(true);
  };

  const openEdit = (d: Decision) => {
    setEditing(d);
    setTitle(d.title);
    setContext(d.context);
    setDecisionText(d.decision);
    setRationale(d.rationale);
    setConsequences(d.consequences);
    setStatus(d.status);
    setImpact(d.impact);
    setOwnerId(d.ownerId);
    setProjectId(d.projectId);
    setRelatedDocumentIds(d.relatedDocumentIds);
    setRelatedMemoryIds(d.relatedMemoryIds);
    setTagsInput(d.tags.join(', '));
    setChangeNote('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile) return;
    setSaving(true);
    try {
      const ownerObj = members.find((m) => m.userId === ownerId);
      const ownerName = ownerObj?.displayName ?? userProfile.displayName;
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      let embedding: number[] = editing?.embedding ?? [];
      try {
        embedding = await generateTextEmbedding(`${title}\n${decisionText}\n${rationale}`);
      } catch {
        // Proceed without vector if quota hit
      }

      if (editing) {
        await updateDecision({
          orgId: activeOrg.id,
          decisionId: editing.id,
          previousStatus: editing.status,
          title,
          context,
          decision: decisionText,
          rationale,
          consequences,
          status,
          impact,
          ownerId: ownerId || userProfile.uid,
          ownerName,
          projectId,
          relatedDocumentIds,
          relatedMemoryIds,
          aiAnalysis: editing.aiAnalysis,
          tags,
          embedding,
          changeNote,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        pushToast('success', 'Decision updated and logged in history.');
      } else {
        const id = await createDecision({
          orgId: activeOrg.id,
          title,
          context,
          decision: decisionText,
          rationale,
          consequences,
          status,
          impact,
          ownerId: ownerId || userProfile.uid,
          ownerName,
          projectId,
          relatedDocumentIds,
          relatedMemoryIds,
          tags,
          embedding,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        setSelectedId(id);
        pushToast('success', 'Decision recorded.');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyzeDecision = async (d: Decision) => {
    if (!activeOrg) return;
    setAnalyzing(true);
    try {
      const retrieved = retrieveOrganizationalContext({
        query: `${d.title} ${d.decision} ${d.context}`,
        memories,
        documents,
        decisions: decisions.filter((other) => other.id !== d.id),
        projects,
        topK: 10,
      });
      const res = await analyzeDecisionWithAI({
        model: selectedModel,
        decision: {
          title: d.title,
          context: d.context,
          decision: d.decision,
          rationale: d.rationale,
          consequences: d.consequences,
          impact: d.impact,
          status: d.status,
        },
        relatedContext: toRetrievalPayload(retrieved),
      });
      await saveDecisionAnalysis(activeOrg.id, d.id, res.analysis);
      pushToast('success', 'Gemini decision impact analysis saved.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDelete = async (d: Decision) => {
    if (!activeOrg || !userProfile) return;
    try {
      await deleteDecision(activeOrg.id, d.id, d.title, {
        uid: userProfile.uid,
        name: userProfile.displayName,
      });
      if (selectedId === d.id) setSelectedId(null);
      pushToast('success', 'Decision deleted.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const canModify = (d: Decision) =>
    currentRole === 'admin' ||
    currentRole === 'manager' ||
    d.ownerId === userProfile?.uid ||
    d.createdBy === userProfile?.uid;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Decision Management
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Track strategic and architectural decisions with ownership, lifecycle history, and AI risk analysis.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Log decision
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search decisions, rationale, or owners..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg overflow-x-auto">
          {['all', ...STATUS_OPTIONS].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className={`${selectedDecision ? 'xl:col-span-6' : 'xl:col-span-12'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden`}>
          {filteredDecisions.length === 0 ? (
            <div className="p-12 text-center">
              <GitBranch className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">
                {decisions.length === 0 ? 'No decisions logged yet' : 'No matching decisions'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
                Log key architectural, product, and executive decisions along with their rationale so teams never
                relitigate settled questions.
              </p>
              {decisions.length === 0 && (
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Log first decision
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredDecisions.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  className={`p-5 cursor-pointer transition-colors ${
                    selectedId === d.id
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{d.title}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-medium capitalize ${statusColor(d.status)}`}>
                          {d.status.replace('_', ' ')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{d.impact} impact</span>
                        <span aria-hidden="true">·</span>
                        <span>Owner: {d.ownerName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatTimestamp(d.updatedAt ?? d.createdAt)}</span>
                      </div>
                    </div>
                    {canModify(d) && (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openEdit(d)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(d)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {d.decision}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Decision Detail + AI Analysis */}
        {selectedDecision && (
          <div className="xl:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {selectedDecision.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <span className={`font-semibold capitalize ${statusColor(selectedDecision.status)}`}>
                    {selectedDecision.status.replace('_', ' ')}
                  </span>{' '}
                  · {selectedDecision.impact} impact · Owner: {selectedDecision.ownerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedDecision.context && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">Context</h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {selectedDecision.context}
                </p>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">Decision</h3>
              <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
                {selectedDecision.decision}
              </p>
            </div>

            {selectedDecision.rationale && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">Rationale</h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {selectedDecision.rationale}
                </p>
              </div>
            )}

            {selectedDecision.consequences && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Consequences &amp; trade-offs
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {selectedDecision.consequences}
                </p>
              </div>
            )}

            {/* Related Records */}
            {(selectedDecision.relatedDocumentIds.length > 0 || selectedDecision.relatedMemoryIds.length > 0) && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Related records</h3>
                {selectedDecision.relatedDocumentIds.map((id) => {
                  const target = documents.find((docItem) => docItem.id === id);
                  if (!target) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigateToEntity('documents', id)}
                      className="block text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Document: {target.title}
                    </button>
                  );
                })}
                {selectedDecision.relatedMemoryIds.map((id) => {
                  const target = memories.find((m) => m.id === id);
                  if (!target) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigateToEntity('memory', id)}
                      className="block text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Memory: {target.title}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Gemini Decision Analysis */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  Gemini decision analysis
                </h3>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyzeDecision(selectedDecision)}
                  className="px-3 py-1.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-950 disabled:opacity-50"
                >
                  {analyzing ? 'Analyzing...' : selectedDecision.aiAnalysis ? 'Re-run analysis' : 'Run AI analysis'}
                </button>
              </div>
              {selectedDecision.aiAnalysis ? (
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
                  <ReactMarkdown>{selectedDecision.aiAnalysis}</ReactMarkdown>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Run Gemini Decision Analysis to cross-check this decision against existing organizational memories
                  and documents for risks and blind spots.
                </p>
              )}
            </div>

            {/* History */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-3">
                <History className="w-3.5 h-3.5" />
                Decision history
              </h3>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="text-xs pb-2 border-b border-slate-100 dark:border-slate-800 last:border-none">
                    <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                      <span className="font-medium capitalize">
                        {h.action.replace('_', ' ')} {h.newStatus ? `→ ${h.newStatus.replace('_', ' ')}` : ''}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {formatDateTime(h.createdAt)}
                      </span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {h.note} · {h.actorName}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 mb-5">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {editing ? 'Update Decision' : 'Log Organizational Decision'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Standardize Cloud Identity on SSO + Hardware MFA"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Decision['status'])}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Impact</label>
                  <select
                    value={impact}
                    onChange={(e) => setImpact(e.target.value as Decision['impact'])}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {IMPACT_OPTIONS.map((imp) => (
                      <option key={imp} value={imp}>
                        {imp}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Owner</label>
                  <select
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {members.length > 0 ? (
                      members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.displayName}
                        </option>
                      ))
                    ) : userProfile ? (
                      <option value={userProfile.uid}>{userProfile.displayName}</option>
                    ) : null}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Project</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Organization-wide</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Decision statement
                </label>
                <textarea
                  rows={3}
                  required
                  value={decisionText}
                  onChange={(e) => setDecisionText(e.target.value)}
                  placeholder="State clearly what was decided..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Context</label>
                <textarea
                  rows={2}
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  placeholder="What problem or business driver prompted this decision?"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Rationale</label>
                  <textarea
                    rows={3}
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    placeholder="Why was this option chosen over alternatives?"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Consequences &amp; trade-offs
                  </label>
                  <textarea
                    rows={3}
                    value={consequences}
                    onChange={(e) => setConsequences(e.target.value)}
                    placeholder="What downstream obligations or risks does this introduce?"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {(documents.length > 0 || memories.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {documents.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                      <div className="text-[11px] font-medium text-slate-400">Related documents</div>
                      {documents.slice(0, 12).map((docItem) => (
                        <label key={docItem.id} className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={relatedDocumentIds.includes(docItem.id)}
                            onChange={() =>
                              setRelatedDocumentIds((prev) =>
                                prev.includes(docItem.id) ? prev.filter((x) => x !== docItem.id) : [...prev, docItem.id],
                              )
                            }
                          />
                          <span className="truncate">{docItem.title}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {memories.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                      <div className="text-[11px] font-medium text-slate-400">Related memories</div>
                      {memories.slice(0, 12).map((mem) => (
                        <label key={mem.id} className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={relatedMemoryIds.includes(mem.id)}
                            onChange={() =>
                              setRelatedMemoryIds((prev) =>
                                prev.includes(mem.id) ? prev.filter((x) => x !== mem.id) : [...prev, mem.id],
                              )
                            }
                          />
                          <span className="truncate">{mem.title}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="architecture, security, cloud"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {editing && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Audit note
                  </label>
                  <input
                    type="text"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="Reason for status or content update"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
                >
                  {saving ? 'Saving...' : editing ? 'Update decision' : 'Save decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
