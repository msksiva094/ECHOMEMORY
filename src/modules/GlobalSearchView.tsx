import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Search, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateTextEmbedding } from '../lib/api';
import { parseFriendlyError } from '../lib/firebase';
import { retrieveOrganizationalContext } from '../lib/retrieval';
import type { NavModuleId } from '../types/models';

export function GlobalSearchView() {
  const { memories, documents, decisions, projects, navigateToEntity, pushToast } = useApp();

  const [queryText, setQueryText] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'memory' | 'document' | 'decision' | 'project'>('all');
  const [queryEmbedding, setQueryEmbedding] = useState<number[] | undefined>(undefined);
  const [semanticBusy, setSemanticBusy] = useState(false);

  const results = useMemo(() => {
    if (!queryText.trim()) return [];
    const ranked = retrieveOrganizationalContext({
      query: queryText.trim(),
      queryEmbedding,
      memories,
      documents,
      decisions,
      projects,
      topK: 40,
      fallbackWhenUnmatched: false,
    });
    return ranked.filter((item) => (typeFilter === 'all' ? true : item.type === typeFilter));
  }, [queryText, queryEmbedding, memories, documents, decisions, projects, typeFilter]);

  const runSemanticSearch = async () => {
    if (!queryText.trim()) return;
    setSemanticBusy(true);
    try {
      const vec = await generateTextEmbedding(queryText.trim());
      setQueryEmbedding(vec);
      pushToast('info', 'Results ranked using Gemini semantic embeddings.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    } finally {
      setSemanticBusy(false);
    }
  };

  const openResult = (type: 'memory' | 'document' | 'decision' | 'project', id: string) => {
    const map: Record<typeof type, NavModuleId> = {
      memory: 'memory',
      document: 'documents',
      decision: 'decisions',
      project: 'projects',
    };
    navigateToEntity(map[type], id);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Global Search</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Unified keyword and Gemini semantic search across all organizational memories, documents, decisions, and projects.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                if (!e.target.value.trim()) setQueryEmbedding(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runSemanticSearch();
              }}
              placeholder="Search policies, architecture decisions, uploaded PDFs, or concepts..."
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <button
            type="button"
            disabled={semanticBusy || !queryText.trim()}
            onClick={() => void runSemanticSearch()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {semanticBusy ? 'Embedding query...' : 'Semantic search'}
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg w-fit overflow-x-auto">
          {(['all', 'memory', 'document', 'decision', 'project'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                typeFilter === t
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t === 'all' ? 'All types' : `${t}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {!queryText.trim() ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
            Start typing to search across {memories.length} memories, {documents.length} documents, {decisions.length}{' '}
            decisions, and {projects.length} projects. Press Enter or click “Semantic search” for vector ranking.
          </div>
        ) : results.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching records found for “{queryText}”.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {results.map((item) => (
              <div
                key={`${item.type}_${item.id}`}
                onClick={() => openResult(item.type, item.id)}
                className="p-5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-xs text-indigo-600 dark:text-indigo-400 font-medium capitalize">
                      {item.type}
                      {item.category ? ` · ${item.category}` : ''}
                      {item.status ? ` · ${item.status.replace('_', ' ')}` : ''}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{item.title}</h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs text-slate-400">
                    {item.semanticScore > 0 && (
                      <span className="font-mono tabular-nums">
                        {Math.round(item.semanticScore * 100)}% semantic
                      </span>
                    )}
                    <ArrowUpRight className="w-4 h-4 text-slate-400" />
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                  {item.snippet}
                </p>
                <div className="mt-2 text-[11px] text-slate-400">
                  {item.author ? `By ${item.author} · ` : ''}
                  Updated {item.updatedAt}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
