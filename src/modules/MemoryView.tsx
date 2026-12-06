import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Edit3,
  History,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { enrichMemoryWithAI, generateTextEmbedding } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import {
  createMemory,
  deleteMemory,
  listMemoryVersions,
  updateMemory,
} from '../lib/orgService';
import { cosineSimilarity, findDuplicateMemories, keywordScore } from '../lib/retrieval';
import { formatDateTime, formatTimestamp, type Memory, type MemoryVersion } from '../types/models';

const CATEGORIES = [
  'Architecture',
  'Engineering',
  'Product',
  'Security',
  'Operations',
  'Strategy',
  'HR & People',
  'Finance',
  'Compliance',
  'Customer',
  'General',
];

const SOURCE_TYPES: { value: Memory['sourceType']; label: string }[] = [
  { value: 'manual', label: 'Manual Entry' },
  { value: 'meeting', label: 'Meeting Notes' },
  { value: 'document', label: 'Document Insight' },
  { value: 'decision', label: 'Decision Outcome' },
  { value: 'ai_extracted', label: 'AI Extracted' },
];

export function MemoryView() {
  const {
    activeOrg,
    userProfile,
    currentRole,
    memories,
    documents,
    decisions,
    projects,
    focusedEntityId,
    clearFocusedEntity,
    navigateToEntity,
    selectedModel,
    pushToast,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [importanceFilter, setImportanceFilter] = useState(0);
  const [semanticEmbedding, setSemanticEmbedding] = useState<number[] | null>(null);
  const [semanticSearching, setSemanticSearching] = useState(false);

  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [versions, setVersions] = useState<MemoryVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState('Architecture');
  const [tagsInput, setTagsInput] = useState('');
  const [importance, setImportance] = useState(3);
  const [projectId, setProjectId] = useState('');
  const [sourceType, setSourceType] = useState<Memory['sourceType']>('manual');
  const [sourceRef, setSourceRef] = useState('');
  const [relatedMemoryIds, setRelatedMemoryIds] = useState<string[]>([]);
  const [relatedDocumentIds, setRelatedDocumentIds] = useState<string[]>([]);
  const [relatedDecisionIds, setRelatedDecisionIds] = useState<string[]>([]);
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);

  useEffect(() => {
    if (focusedEntityId) {
      setSelectedMemoryId(focusedEntityId);
      clearFocusedEntity();
    }
  }, [focusedEntityId, clearFocusedEntity]);

  const selectedMemory = useMemo(
    () => memories.find((m) => m.id === selectedMemoryId) ?? null,
    [memories, selectedMemoryId],
  );

  useEffect(() => {
    if (!activeOrg || !selectedMemory) {
      setVersions([]);
      return;
    }
    let active = true;
    setLoadingVersions(true);
    listMemoryVersions(activeOrg.id, selectedMemory.id)
      .then((list) => {
        if (active) setVersions(list);
      })
      .catch(() => {
        if (active) setVersions([]);
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [activeOrg, selectedMemory]);

  const duplicateCandidates = useMemo(() => {
    if (!modalOpen || title.trim().length < 3) return [];
    return findDuplicateMemories(title, content, memories, editingMemory?.id);
  }, [modalOpen, title, content, memories, editingMemory]);

  const filteredMemories = useMemo(() => {
    let list = memories.filter((m) => {
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (importanceFilter > 0 && m.importance < importanceFilter) return false;
      return true;
    });

    if (searchQuery.trim()) {
      const q = searchQuery.trim();
      list = list
        .map((m) => {
          const kw = keywordScore(q, m.title, `${m.summary} ${m.content}`, m.tags);
          const sem = semanticEmbedding?.length && m.embedding?.length
            ? cosineSimilarity(semanticEmbedding, m.embedding)
            : 0;
          const score = sem > 0 ? sem * 0.65 + Math.min(kw / 4, 1) * 0.35 : kw;
          return { memory: m, score };
        })
        .filter((item) => item.score > (semanticEmbedding ? 0.25 : 0.05))
        .sort((a, b) => b.score - a.score)
        .map((item) => item.memory);
    }

    return list;
  }, [memories, categoryFilter, importanceFilter, searchQuery, semanticEmbedding]);

  const handleSemanticSearch = async () => {
    if (!searchQuery.trim()) {
      setSemanticEmbedding(null);
      return;
    }
    setSemanticSearching(true);
    try {
      const vec = await generateTextEmbedding(searchQuery.trim());
      setSemanticEmbedding(vec);
      pushToast('info', 'Ranked memories using Gemini semantic similarity.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSemanticSearching(false);
    }
  };

  const openCreateModal = () => {
    setEditingMemory(null);
    setTitle('');
    setContent('');
    setSummary('');
    setCategory('Architecture');
    setTagsInput('');
    setImportance(3);
    setProjectId('');
    setSourceType('manual');
    setSourceRef('');
    setRelatedMemoryIds([]);
    setRelatedDocumentIds([]);
    setRelatedDecisionIds([]);
    setChangeNote('');
    setModalOpen(true);
  };

  const openEditModal = (mem: Memory) => {
    setEditingMemory(mem);
    setTitle(mem.title);
    setContent(mem.content);
    setSummary(mem.summary);
    setCategory(mem.category);
    setTagsInput(mem.tags.join(', '));
    setImportance(mem.importance);
    setProjectId(mem.projectId);
    setSourceType(mem.sourceType);
    setSourceRef(mem.sourceRef);
    setRelatedMemoryIds(mem.relatedMemoryIds);
    setRelatedDocumentIds(mem.relatedDocumentIds);
    setRelatedDecisionIds(mem.relatedDecisionIds);
    setChangeNote('');
    setModalOpen(true);
  };

  const handleAiEnrich = async () => {
    if (!title.trim() || !content.trim()) {
      pushToast('error', 'Enter a title and content first to enrich with Gemini.');
      return;
    }
    setEnriching(true);
    try {
      const result = await enrichMemoryWithAI({
        title: title.trim(),
        content: content.trim(),
        model: selectedModel,
      });
      setSummary(result.summary);
      if (result.tags.length > 0) setTagsInput(result.tags.join(', '));
      setImportance(result.importance);
      if (CATEGORIES.includes(result.category)) setCategory(result.category);
      pushToast('success', 'Enriched summary, tags, and importance via Gemini.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setEnriching(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !userProfile) return;
    setSaving(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      let embedding: number[] = editingMemory?.embedding ?? [];
      try {
        embedding = await generateTextEmbedding(`${title.trim()}\n${summary.trim()}\n${content.trim().slice(0, 3000)}`);
      } catch {
        // Proceed cleanly without embedding if quota reached
      }

      if (editingMemory) {
        await updateMemory({
          orgId: activeOrg.id,
          memoryId: editingMemory.id,
          currentVersion: editingMemory.version,
          title,
          content,
          summary,
          category,
          tags,
          importance,
          projectId,
          sourceType,
          sourceRef,
          relatedMemoryIds,
          relatedDocumentIds,
          relatedDecisionIds,
          embedding,
          changeNote,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        pushToast('success', `Memory updated to v${editingMemory.version + 1}.`);
      } else {
        const newId = await createMemory({
          orgId: activeOrg.id,
          title,
          content,
          summary,
          category,
          tags,
          importance,
          projectId,
          sourceType,
          sourceRef,
          relatedMemoryIds,
          relatedDocumentIds,
          relatedDecisionIds,
          embedding,
          actor: { uid: userProfile.uid, name: userProfile.displayName },
        });
        setSelectedMemoryId(newId);
        pushToast('success', 'Organizational memory saved and indexed.');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (mem: Memory) => {
    if (!activeOrg || !userProfile) return;
    try {
      await deleteMemory(activeOrg.id, mem.id, mem.title, {
        uid: userProfile.uid,
        name: userProfile.displayName,
      });
      if (selectedMemoryId === mem.id) setSelectedMemoryId(null);
      pushToast('success', 'Memory deleted.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const toggleRelation = (id: string, list: string[], setter: React.Dispatch<React.SetStateAction<string[]>>) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(0, 15));
  };

  const canDelete = (mem: Memory) =>
    currentRole === 'admin' || currentRole === 'manager' || mem.createdBy === userProfile?.uid;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Organizational Memory
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Structured institutional knowledge with semantic retrieval, versioning, and relational links.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New memory
        </button>
      </div>

      {/* Search & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) setSemanticEmbedding(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSemanticSearch();
            }}
            placeholder="Search memories by keyword, tag, or concept..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={semanticSearching || !searchQuery.trim()}
            onClick={() => void handleSemanticSearch()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {semanticSearching ? 'Embedding...' : 'Semantic rank'}
          </button>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={importanceFilter}
            onChange={(e) => setImportanceFilter(Number(e.target.value))}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300"
          >
            <option value={0}>Any importance</option>
            <option value={5}>Critical (5/5)</option>
            <option value={4}>High (4+/5)</option>
            <option value={3}>Standard (3+/5)</option>
          </select>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Memory List */}
        <div className={`${selectedMemory ? 'xl:col-span-7' : 'xl:col-span-12'} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden`}>
          {filteredMemories.length === 0 ? (
            <div className="p-12 text-center">
              <Brain className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
                {memories.length === 0 ? 'No organizational memories recorded yet' : 'No memories match your filters'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-5">
                Record architectural principles, customer commitments, operational playbooks, or meeting takeaways so
                your team and AI assistant can recall them accurately.
              </p>
              {memories.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Record first memory
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredMemories.map((mem) => {
                const isSelected = mem.id === selectedMemoryId;
                const project = projects.find((p) => p.id === mem.projectId);
                return (
                  <div
                    key={mem.id}
                    onClick={() => setSelectedMemoryId(mem.id)}
                    className={`p-5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                          {mem.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{mem.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">Importance {mem.importance}/5</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">v{mem.version}</span>
                          {project && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{project.code}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(mem.updatedAt ?? mem.createdAt)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => openEditModal(mem)}
                          title="Edit memory"
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete(mem) && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(mem)}
                            title="Delete memory"
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {mem.summary || mem.content}
                    </p>

                    {mem.tags.length > 0 && (
                      <div className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono">
                        {mem.tags.map((t) => `#${t}`).join('  ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Memory Inspector & Version History */}
        {selectedMemory && (
          <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {selectedMemory.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {selectedMemory.category} · Importance {selectedMemory.importance}/5 · v{selectedMemory.version} · By{' '}
                  {selectedMemory.createdByName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMemoryId(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedMemory.summary && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">Executive summary</h3>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {selectedMemory.summary}
                </p>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">Full memory content</h3>
              <div className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 max-h-72 overflow-y-auto">
                {selectedMemory.content}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-slate-400 block">Source tracking</span>
                <span className="text-slate-700 dark:text-slate-300 font-medium capitalize">
                  {selectedMemory.sourceType.replace('_', ' ')}
                  {selectedMemory.sourceRef ? ` — ${selectedMemory.sourceRef}` : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Semantic vector</span>
                <span className="text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                  {selectedMemory.embedding?.length ? `${selectedMemory.embedding.length}d indexed` : 'Keyword only'}
                </span>
              </div>
            </div>

            {/* Linked Relationships */}
            {(selectedMemory.relatedMemoryIds.length > 0 ||
              selectedMemory.relatedDocumentIds.length > 0 ||
              selectedMemory.relatedDecisionIds.length > 0) && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  Linked organizational records
                </h3>
                <div className="space-y-1.5">
                  {selectedMemory.relatedMemoryIds.map((id) => {
                    const target = memories.find((m) => m.id === id);
                    if (!target) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedMemoryId(id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        Memory: {target.title}
                      </button>
                    );
                  })}
                  {selectedMemory.relatedDocumentIds.map((id) => {
                    const target = documents.find((d) => d.id === id);
                    if (!target) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => navigateToEntity('documents', id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        Document: {target.title}
                      </button>
                    );
                  })}
                  {selectedMemory.relatedDecisionIds.map((id) => {
                    const target = decisions.find((d) => d.id === id);
                    if (!target) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => navigateToEntity('decisions', id)}
                        className="block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        Decision: {target.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Version History */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-3">
                <History className="w-3.5 h-3.5" />
                Version history
              </h3>
              {loadingVersions ? (
                <p className="text-xs text-slate-400">Loading versions...</p>
              ) : versions.length === 0 ? (
                <p className="text-xs text-slate-400">Initial revision recorded.</p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto">
                  {versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="text-xs pb-2.5 border-b border-slate-100 dark:border-slate-800/80 last:border-none"
                    >
                      <div className="flex items-center justify-between text-slate-700 dark:text-slate-200 font-medium">
                        <span className="font-mono tabular-nums">Version {ver.version}</span>
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {formatDateTime(ver.createdAt)}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {ver.changeNote} · {ver.editedByName}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => openEditModal(selectedMemory)}
                className="flex-1 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
              >
                Edit memory
              </button>
              {canDelete(selectedMemory) && (
                <button
                  type="button"
                  onClick={() => void handleDelete(selectedMemory)}
                  className="px-4 py-2 text-xs font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors"
                >
                  Delete
                </button>
              )}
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
                {editingMemory ? `Edit Memory (v${editingMemory.version} → v${editingMemory.version + 1})` : 'Record Organizational Memory'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {duplicateCandidates.length > 0 && (
              <div className="mb-5 p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-center gap-1.5 font-semibold mb-1">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Possible duplicate memories detected
                </div>
                <ul className="space-y-1 pl-5 list-disc">
                  {duplicateCandidates.map((dup) => (
                    <li key={dup.memory.id}>
                      {dup.memory.title} ({Math.round(dup.similarity * 100)}% overlap)
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Production Database Failover SLA & Runbook Policy"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Knowledge content
                  </label>
                  <button
                    type="button"
                    disabled={enriching || !title.trim() || !content.trim()}
                    onClick={() => void handleAiEnrich()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    {enriching ? 'Analyzing with Gemini...' : 'Auto-summarize & tag'}
                  </button>
                </div>
                <textarea
                  rows={5}
                  required
                  maxLength={25000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Capture the verified facts, rationale, metrics, or institutional context..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Executive summary (optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="1-2 sentence takeaway for rapid retrieval"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Importance (1–5)
                  </label>
                  <select
                    value={importance}
                    onChange={(e) => setImportance(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value={5}>5 — Critical institutional fact</option>
                    <option value={4}>4 — High strategic value</option>
                    <option value={3}>3 — Standard reference</option>
                    <option value={2}>2 — Supporting context</option>
                    <option value={1}>1 — Routine note</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Project
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Organization-wide</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Source type
                  </label>
                  <select
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value as Memory['sourceType'])}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {SOURCE_TYPES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Source reference
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={sourceRef}
                    onChange={(e) => setSourceRef(e.target.value)}
                    placeholder="e.g., Q4 Architecture Review, RFC-18"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Tags (comma-separated, max 10)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="sla, database, security, onboarding"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Relationship Linkers */}
              {(documents.length > 0 || decisions.length > 0 || memories.some((m) => m.id !== editingMemory?.id)) && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Link related organizational records (populates Knowledge Graph)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {memories.some((m) => m.id !== editingMemory?.id) && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                        <div className="text-[11px] font-medium text-slate-400">Memories</div>
                        {memories
                          .filter((m) => m.id !== editingMemory?.id)
                          .slice(0, 12)
                          .map((m) => (
                            <label key={m.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={relatedMemoryIds.includes(m.id)}
                                onChange={() => toggleRelation(m.id, relatedMemoryIds, setRelatedMemoryIds)}
                              />
                              <span className="truncate">{m.title}</span>
                            </label>
                          ))}
                      </div>
                    )}
                    {documents.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                        <div className="text-[11px] font-medium text-slate-400">Documents</div>
                        {documents.slice(0, 12).map((d) => (
                          <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={relatedDocumentIds.includes(d.id)}
                              onChange={() => toggleRelation(d.id, relatedDocumentIds, setRelatedDocumentIds)}
                            />
                            <span className="truncate">{d.title}</span>
                          </label>
                        ))}
                      </div>
                    )}
                    {decisions.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 max-h-28 overflow-y-auto space-y-1">
                        <div className="text-[11px] font-medium text-slate-400">Decisions</div>
                        {decisions.slice(0, 12).map((dec) => (
                          <label key={dec.id} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={relatedDecisionIds.includes(dec.id)}
                              onChange={() => toggleRelation(dec.id, relatedDecisionIds, setRelatedDecisionIds)}
                            />
                            <span className="truncate">{dec.title}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {editingMemory && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Revision note
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="What changed in this revision?"
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg"
                >
                  {saving ? 'Saving & indexing...' : editingMemory ? 'Save revision' : 'Save memory'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
