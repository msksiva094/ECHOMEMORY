import type {
  CitationRef,
  Decision,
  DocumentRecord,
  Memory,
  Project,
} from '../types/models';
import { formatTimestamp } from '../types/models';
import type { RetrievalContextPayload } from './api';

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'when',
  'where', 'which', 'about', 'into', 'your', 'our', 'are', 'was', 'were', 'has',
  'had', 'how', 'why', 'can', 'does', 'did', 'will', 'should', 'could', 'would',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function keywordScore(query: string, title: string, body: string, tags: string[] = []): number {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0;

  const lowerTitle = title.toLowerCase();
  const lowerBody = body.toLowerCase();
  const lowerTags = tags.join(' ').toLowerCase();

  let score = 0;
  if (lowerTitle.includes(query.toLowerCase().trim())) score += 4;

  for (const tok of qTokens) {
    if (lowerTitle.includes(tok)) score += 2.2;
    if (lowerTags.includes(tok)) score += 1.8;
    if (lowerBody.includes(tok)) score += 1.0;
  }

  return score / Math.max(1, qTokens.length);
}

export interface RankedKnowledgeItem {
  id: string;
  type: 'memory' | 'document' | 'decision' | 'project';
  title: string;
  snippet: string;
  fullContent: string;
  category?: string;
  status?: string;
  author?: string;
  updatedAt: string;
  score: number;
  semanticScore: number;
  keywordScore: number;
}

export function retrieveOrganizationalContext(params: {
  query: string;
  queryEmbedding?: number[];
  memories: Memory[];
  documents: DocumentRecord[];
  decisions: Decision[];
  projects: Project[];
  topK?: number;
  fallbackWhenUnmatched?: boolean;
}): RankedKnowledgeItem[] {
  const {
    query,
    queryEmbedding,
    memories,
    documents,
    decisions,
    projects,
    topK = 12,
    fallbackWhenUnmatched = true,
  } = params;
  const candidates: RankedKnowledgeItem[] = [];

  for (const m of memories) {
    const kw = keywordScore(query, m.title, `${m.summary} ${m.content}`, m.tags);
    const sem = queryEmbedding?.length && m.embedding?.length ? cosineSimilarity(queryEmbedding, m.embedding) : 0;
    const importanceBoost = (m.importance - 3) * 0.04;
    const score = sem > 0 ? sem * 0.65 + Math.min(kw / 4, 1) * 0.35 + importanceBoost : kw + importanceBoost;
    candidates.push({
      id: m.id,
      type: 'memory',
      title: m.title,
      snippet: m.summary || m.content.slice(0, 220),
      fullContent: `${m.summary ? `Summary: ${m.summary}\n` : ''}${m.content}`,
      category: m.category,
      author: m.createdByName,
      updatedAt: formatTimestamp(m.updatedAt ?? m.createdAt),
      score,
      semanticScore: sem,
      keywordScore: kw,
    });
  }

  for (const d of documents) {
    if (d.status !== 'indexed') continue;
    const kw = keywordScore(query, d.title, `${d.summary} ${d.extractedText.slice(0, 8000)}`, d.tags);
    const sem = queryEmbedding?.length && d.embedding?.length ? cosineSimilarity(queryEmbedding, d.embedding) : 0;
    const score = sem > 0 ? sem * 0.65 + Math.min(kw / 4, 1) * 0.35 : kw;
    candidates.push({
      id: d.id,
      type: 'document',
      title: d.title,
      snippet: d.summary || d.extractedText.slice(0, 220),
      fullContent: `File: ${d.fileName} (${d.fileType.toUpperCase()})\nSummary: ${d.summary}\nExtracted Content:\n${d.extractedText.slice(0, 4000)}`,
      category: d.category,
      status: d.status,
      author: d.uploadedByName,
      updatedAt: formatTimestamp(d.updatedAt ?? d.createdAt),
      score,
      semanticScore: sem,
      keywordScore: kw,
    });
  }

  for (const dec of decisions) {
    const combined = `${dec.context} ${dec.decision} ${dec.rationale} ${dec.consequences}`;
    const kw = keywordScore(query, dec.title, combined, dec.tags);
    const sem = queryEmbedding?.length && dec.embedding?.length ? cosineSimilarity(queryEmbedding, dec.embedding) : 0;
    const score = sem > 0 ? sem * 0.65 + Math.min(kw / 4, 1) * 0.35 : kw;
    candidates.push({
      id: dec.id,
      type: 'decision',
      title: dec.title,
      snippet: dec.decision.slice(0, 220),
      fullContent: `Status: ${dec.status} | Impact: ${dec.impact} | Owner: ${dec.ownerName}\nContext: ${dec.context}\nDecision: ${dec.decision}\nRationale: ${dec.rationale}\nConsequences: ${dec.consequences}`,
      status: dec.status,
      author: dec.ownerName,
      updatedAt: formatTimestamp(dec.updatedAt ?? dec.createdAt),
      score,
      semanticScore: sem,
      keywordScore: kw,
    });
  }

  for (const p of projects) {
    const kw = keywordScore(query, `${p.code} ${p.name}`, p.description, p.tags);
    const score = kw * 0.8;
    candidates.push({
      id: p.id,
      type: 'project',
      title: `${p.code}: ${p.name}`,
      snippet: p.description.slice(0, 220),
      fullContent: `Project Code: ${p.code} | Status: ${p.status} | Lead: ${p.leadName}\nDescription: ${p.description}`,
      status: p.status,
      author: p.leadName,
      updatedAt: formatTimestamp(p.updatedAt ?? p.createdAt),
      score,
      semanticScore: 0,
      keywordScore: kw,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  // If query is broad (e.g. "summarize our org"), optionally pass top records so AI Assistant has ground truth
  const matched = candidates.filter((c) => c.score > 0.15);
  if (matched.length > 0) return matched.slice(0, topK);
  return fallbackWhenUnmatched ? candidates.slice(0, Math.min(8, topK)) : [];
}

export function toRetrievalPayload(items: RankedKnowledgeItem[]): RetrievalContextPayload[] {
  return items.map((item) => ({
    id: item.id,
    type: item.type,
    title: item.title,
    content: item.fullContent,
    category: item.category,
    status: item.status,
    updatedAt: item.updatedAt,
    author: item.author,
  }));
}

/**
 * Extracts strictly verified citations from assistant markdown text formatted as [SRC:type:id|Title].
 * Any citation whose (type, id) does not exist in validSources is dropped to prevent hallucinated references.
 */
export function extractVerifiedCitations(
  responseText: string,
  validSources: RetrievalContextPayload[],
): { cleanText: string; citations: CitationRef[] } {
  const validMap = new Map(validSources.map((s) => [`${s.type}:${s.id}`, s]));
  const seen = new Set<string>();
  const citations: CitationRef[] = [];

  const regex = /\[SRC:(memory|document|decision|project):([a-zA-Z0-9_\-]+)\|([^\]]+)\]/g;
  const cleanText = responseText.replace(regex, (_match, rawType: string, id: string) => {
    const key = `${rawType}:${id}`;
    const verified = validMap.get(key);
    if (!verified) return '';
    if (!seen.has(key)) {
      seen.add(key);
      citations.push({
        type: verified.type,
        id: verified.id,
        title: verified.title,
      });
    }
    const idx = citations.findIndex((c) => c.type === verified.type && c.id === verified.id) + 1;
    return `**[${idx}]**`;
  });

  return { cleanText, citations: citations.slice(0, 20) };
}

export function findDuplicateMemories(
  title: string,
  content: string,
  existingMemories: Memory[],
  excludeId?: string,
): { memory: Memory; similarity: number }[] {
  const inputTokens = new Set(tokenize(`${title} ${content}`));
  if (inputTokens.size === 0) return [];

  const matches: { memory: Memory; similarity: number }[] = [];
  for (const mem of existingMemories) {
    if (excludeId && mem.id === excludeId) continue;
    const memTokens = new Set(tokenize(`${mem.title} ${mem.content}`));
    if (memTokens.size === 0) continue;

    let intersection = 0;
    inputTokens.forEach((t) => {
      if (memTokens.has(t)) intersection += 1;
    });
    const union = new Set([...inputTokens, ...memTokens]).size;
    const jaccard = union > 0 ? intersection / union : 0;

    const titleExact = mem.title.trim().toLowerCase() === title.trim().toLowerCase() ? 0.5 : 0;
    const similarity = Math.min(1, jaccard + titleExact);

    if (similarity >= 0.42) {
      matches.push({ memory: mem, similarity });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}
