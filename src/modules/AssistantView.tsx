import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowUpRight,
  Bot,
  Check,
  Copy,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  StopCircle,
  Trash2,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useApp } from '../context/AppContext';
import { db, parseFriendlyError } from '../lib/firebase';
import { generateTextEmbedding, streamAssistantChat } from '../lib/api';
import {
  addChatMessage,
  createChatSession,
  deleteChatMessage,
  deleteChatSession,
  updateChatSessionMeta,
} from '../lib/orgService';
import {
  extractVerifiedCitations,
  retrieveOrganizationalContext,
  toRetrievalPayload,
} from '../lib/retrieval';
import {
  formatDateTime,
  toMillis,
  type ChatMessage,
  type ChatSession,
  type CitationRef,
  type SupportedModelId,
} from '../types/models';

export function AssistantView() {
  const {
    activeOrg,
    userProfile,
    memories,
    documents,
    decisions,
    projects,
    selectedModel,
    setSelectedModel,
    navigateToEntity,
    pushToast,
  } = useApp();

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionSearch, setSessionSearch] = useState('');

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [retrievedCount, setRetrievedCount] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const orgId = activeOrg?.id ?? '';
  const uid = userProfile?.uid ?? '';

  // Subscribe to user's private chat sessions inside activeOrg
  useEffect(() => {
    if (!orgId || !uid) {
      setSessions([]);
      setActiveSessionId(null);
      return;
    }

    const q = query(
      collection(db, 'organizations', orgId, 'chatSessions'),
      where('orgId', '==', orgId),
      where('userId', '==', uid),
      limit(50),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatSession, 'id'>) }))
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setSessions(list);
      },
      (err) => {
        pushToast('error', parseFriendlyError(err));
      },
    );

    return unsub;
  }, [orgId, uid, pushToast]);

  // Subscribe to messages of activeSessionId
  useEffect(() => {
    if (!orgId || !uid || !activeSessionId) {
      setMessages([]);
      return;
    }

    const q = query(
      collection(db, 'organizations', orgId, 'chatSessions', activeSessionId, 'messages'),
      where('orgId', '==', orgId),
      where('userId', '==', uid),
      limit(120),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
          .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(list);
      },
      (err) => {
        pushToast('error', parseFriendlyError(err));
      },
    );

    return unsub;
  }, [orgId, uid, activeSessionId, pushToast]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || s.lastMessagePreview.toLowerCase().includes(q),
    );
  }, [sessions, sessionSearch]);

  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveSessionId(null);
    setMessages([]);
    setStreamingText('');
    setErrorBanner('');
    setRetrievedCount(null);
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (!orgId) return;
    try {
      await deleteChatSession(orgId, sessionId);
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
      }
      pushToast('success', 'Conversation deleted.');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  };

  const executePrompt = async (promptText: string, sessionIdOverride?: string, baseHistory?: ChatMessage[]) => {
    if (!activeOrg || !userProfile || !promptText.trim() || streaming) return;

    const trimmed = promptText.trim();
    setErrorBanner('');
    setStreaming(true);
    setStreamingText('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let sid = sessionIdOverride ?? activeSessionId;
      if (!sid) {
        sid = await createChatSession({
          orgId: activeOrg.id,
          userId: userProfile.uid,
          title: trimmed.slice(0, 72),
          model: selectedModel,
        });
        setActiveSessionId(sid);
      }

      const priorTurns = baseHistory ?? messages;

      // Save user message if not regenerating an already-saved prompt
      if (!baseHistory) {
        await addChatMessage({
          orgId: activeOrg.id,
          sessionId: sid,
          userId: userProfile.uid,
          role: 'user',
          content: trimmed,
          model: selectedModel,
          citations: [],
        });
      }

      // 1. Retrieve real organizational context using hybrid semantic + keyword ranking
      let queryVec: number[] | undefined;
      try {
        queryVec = await generateTextEmbedding(trimmed);
      } catch {
        // Fallback to keyword retrieval if embedding call fails/rate-limits
      }

      const ranked = retrieveOrganizationalContext({
        query: trimmed,
        queryEmbedding: queryVec,
        memories,
        documents,
        decisions,
        projects,
        topK: 12,
      });
      const payloadContext = toRetrievalPayload(ranked);
      setRetrievedCount(payloadContext.length);

      // 2. Stream grounded response from Express server (/api/ai/chat/stream)
      const result = await streamAssistantChat({
        model: selectedModel,
        organizationName: activeOrg.name,
        prompt: trimmed,
        history: priorTurns.slice(-10).map((m) => ({ role: m.role, content: m.content })),
        contextItems: payloadContext,
        signal: controller.signal,
        onChunk: (chunk) => {
          setStreamingText((prev) => prev + chunk);
        },
      });

      const { cleanText, citations } = extractVerifiedCitations(result.text, payloadContext);
      const finalContent = cleanText.trim() || 'No response was returned by the model.';

      await addChatMessage({
        orgId: activeOrg.id,
        sessionId: sid,
        userId: userProfile.uid,
        role: 'assistant',
        content: finalContent,
        model: result.model,
        citations,
      });

      await updateChatSessionMeta({
        orgId: activeOrg.id,
        sessionId: sid,
        model: selectedModel,
        messageCount: priorTurns.length + (baseHistory ? 1 : 2),
        lastMessagePreview: finalContent.replace(/[#*`]/g, '').slice(0, 140),
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setErrorBanner('Generation stopped by user.');
      } else {
        const msg = parseFriendlyError(err);
        setErrorBanner(msg);
      }
    } finally {
      setStreaming(false);
      setStreamingText('');
      abortRef.current = null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || streaming) return;
    const text = input;
    setInput('');
    await executePrompt(text);
  };

  const handleRegenerate = async () => {
    if (!activeSessionId || streaming || messages.length === 0) return;
    const lastMsg = messages[messages.length - 1];
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;

    const userIndex = messages.length - 1 - lastUserIdx;
    const userPrompt = messages[userIndex].content;

    if (lastMsg.role === 'assistant' && activeOrg) {
      await deleteChatMessage(activeOrg.id, activeSessionId, lastMsg.id).catch(() => {});
    }
    const historyBefore = messages.slice(0, userIndex);
    await executePrompt(userPrompt, activeSessionId, historyBefore);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      pushToast('error', 'Clipboard copy failed.');
    }
  };

  const jumpToCitation = (cit: CitationRef) => {
    if (cit.type === 'memory') navigateToEntity('memory', cit.id);
    else if (cit.type === 'document') navigateToEntity('documents', cit.id);
    else if (cit.type === 'decision') navigateToEntity('decisions', cit.id);
    else navigateToEntity('projects', cit.id);
  };

  const totalKnowledgeRecords =
    memories.length + documents.filter((d) => d.status === 'indexed').length + decisions.length;

  return (
    <div className="h-[calc(100vh-7.5rem)] min-h-[560px] grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Sessions Sidebar */}
      <div className="lg:col-span-4 xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            New conversation
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredSessions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No saved conversations yet.
            </div>
          ) : (
            filteredSessions.map((sess) => (
              <div
                key={sess.id}
                onClick={() => {
                  setActiveSessionId(sess.id);
                  setErrorBanner('');
                }}
                className={`p-3.5 cursor-pointer transition-colors flex items-start justify-between gap-2 ${
                  activeSessionId === sess.id
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {sess.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {sess.lastMessagePreview || 'Empty session'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteSession(sess.id);
                  }}
                  title="Delete conversation"
                  className="p-1 rounded text-slate-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right Active Chat Viewport */}
      <div className="lg:col-span-8 xl:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
        {/* Chat Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              ECHOMEMORY AI Assistant
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Grounded across {totalKnowledgeRecords} indexed records in {activeOrg?.name}
              {retrievedCount !== null ? ` · Retrieved ${retrievedCount} sources for last query` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ai-model-select" className="text-xs text-slate-500 dark:text-slate-400">
              Model
            </label>
            <select
              id="ai-model-select"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value as SupportedModelId)}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="gemini-4-hydrogen">Gemini 4 Flash (Default)</option>
              <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Fast)</option>
            </select>
          </div>
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 && !streaming ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 flex items-center justify-center mb-4">
                <Bot className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white mb-2">
                Ask anything about {activeOrg?.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
                ECHOMEMORY retrieves your organization’s actual memories, uploaded PDF/DOCX/TXT documents, and logged
                decisions before generating answers. Sources are strictly verified — nothing is fabricated.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {[
                  'Summarize our most critical organizational memories and policies.',
                  'Which decisions are currently approved or under review?',
                  'What key obligations appear in our uploaded documents?',
                  'Are there any potential gaps or open questions across our active projects?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void executePrompt(prompt)}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-700 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg, idx) => {
                const isLastAssistant = msg.role === 'assistant' && idx === messages.length - 1;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      ) : (
                        <div className="prose prose-sm dark:prose-invert max-w-none">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      )}

                      {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Verified Sources
                          </div>
                          <div className="flex flex-col gap-1">
                            {msg.citations.map((cit, cIdx) => (
                              <button
                                key={`${cit.type}_${cit.id}`}
                                type="button"
                                onClick={() => jumpToCitation(cit)}
                                className="inline-flex items-center gap-1.5 text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                              >
                                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                                  [{cIdx + 1}]
                                </span>
                                <span className="capitalize text-slate-500 dark:text-slate-400">{cit.type}:</span>
                                <span className="truncate">{cit.title}</span>
                                <ArrowUpRight className="w-3 h-3 shrink-0" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-3 px-1 text-[11px] text-slate-400">
                      <span className="font-mono tabular-nums">{formatDateTime(msg.createdAt)}</span>
                      {msg.role === 'assistant' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            {copiedId === msg.id ? 'Copied' : 'Copy'}
                          </button>
                          {isLastAssistant && !streaming && (
                            <button
                              type="button"
                              onClick={() => void handleRegenerate()}
                              className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Regenerate
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {streaming && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[85%] rounded-xl px-4 py-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100">
                    {streamingText ? (
                      <div className="prose prose-sm dark:prose-invert max-w-none">
                        <ReactMarkdown>{streamingText}</ReactMarkdown>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Retrieving organizational context and streaming response...
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Error / Quota Banner */}
        {errorBanner && (
          <div className="mx-5 mb-2 p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {errorBanner}
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-end gap-2">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit(e);
              }
            }}
            placeholder="Ask a question about your organization's documents, decisions, or memories..."
            className="flex-1 resize-none px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 max-h-32"
          />

          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
            >
              <StopCircle className="w-4 h-4" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
