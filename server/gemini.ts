import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';

export const SUPPORTED_TEXT_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash',
    description: 'Balanced enterprise intelligence, reasoning, and fast response latency (free-tier compatible).',
    default: true,
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    description: 'Ultra-low-latency model optimized for high-throughput retrieval and summaries (free-tier compatible).',
    default: false,
  },
] as const;

export type SupportedTextModel = (typeof SUPPORTED_TEXT_MODELS)[number]['id'];
export const DEFAULT_TEXT_MODEL: SupportedTextModel = 'gemini-4-hydrogen';
export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const EMBEDDING_DIMENSIONS = 256;

const ALLOWED_MODELS = new Set<string>(SUPPORTED_TEXT_MODELS.map((m) => m.id));

export function validateTextModel(requested?: string): SupportedTextModel {
  if (!requested) return DEFAULT_TEXT_MODEL;
  if (ALLOWED_MODELS.has(requested)) {
    return requested as SupportedTextModel;
  }
  return DEFAULT_TEXT_MODEL;
}

// ==================== RELIABILITY: METRICS, RATE LIMITING, DEDUP, BACKOFF ====================

interface ModelMetric {
  requests: number;
  successes: number;
  failures: number;
  avgLatencyMs: number;
}

interface RecentApiError {
  timestamp: string;
  code: string;
  model: string;
  message: string;
}

const metrics = {
  startedAt: new Date().toISOString(),
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  rateLimitedCount: 0,
  duplicateBlockedCount: 0,
  retriesPerformed: 0,
  quotaExhaustedCount: 0,
  totalLatencyMs: 0,
  byModel: {} as Record<string, ModelMetric>,
  recentErrors: [] as RecentApiError[],
};

function recordModelMetric(model: string, ok: boolean, latencyMs: number) {
  if (!metrics.byModel[model]) {
    metrics.byModel[model] = { requests: 0, successes: 0, failures: 0, avgLatencyMs: 0 };
  }
  const entry = metrics.byModel[model];
  entry.requests += 1;
  if (ok) entry.successes += 1;
  else entry.failures += 1;
  entry.avgLatencyMs = Math.round(((entry.avgLatencyMs * (entry.requests - 1)) + latencyMs) / entry.requests);
}

function recordError(code: string, model: string, message: string) {
  metrics.recentErrors.unshift({
    timestamp: new Date().toISOString(),
    code,
    model,
    message: message.slice(0, 220),
  });
  if (metrics.recentErrors.length > 15) {
    metrics.recentErrors.length = 15;
  }
}

export function getGeminiMetrics() {
  return {
    ...metrics,
    averageLatencyMs: metrics.totalRequests > 0 ? Math.round(metrics.totalLatencyMs / metrics.totalRequests) : 0,
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    supportedModels: SUPPORTED_TEXT_MODELS,
    embeddingModel: EMBEDDING_MODEL,
  };
}

// Per-user sliding-window rate limiter (25 AI requests per 60s window)
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 25;
const userTimestamps = new Map<string, number[]>();

export function checkUserRateLimit(userId: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const list = (userTimestamps.get(userId) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (list.length >= MAX_REQUESTS_PER_WINDOW) {
    metrics.rateLimitedCount += 1;
    const oldest = list[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    userTimestamps.set(userId, list);
    return { allowed: false, retryAfterSeconds };
  }
  list.push(now);
  userTimestamps.set(userId, list);
  return { allowed: true, retryAfterSeconds: 0 };
}

// Duplicate concurrent request guard
const inFlightRequests = new Map<string, number>();

export function acquireDedupLock(userId: string, scope: string, payloadKey: string): string | null {
  const hash = crypto.createHash('sha256').update(`${userId}:${scope}:${payloadKey}`).digest('hex').slice(0, 24);
  const now = Date.now();
  const existing = inFlightRequests.get(hash);
  if (existing && now - existing < 15_000) {
    metrics.duplicateBlockedCount += 1;
    return null;
  }
  inFlightRequests.set(hash, now);
  return hash;
}

export function releaseDedupLock(lockKey: string | null) {
  if (lockKey) {
    inFlightRequests.delete(lockKey);
  }
}

export class GeminiServiceError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      503,
      'API_KEY_MISSING',
      'Gemini API key is not configured on the server. Configure GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseRetryAfter(err: unknown): number | undefined {
  const errObj = err as { headers?: Record<string, string>; message?: string };
  const headerVal = errObj?.headers?.['retry-after'] ?? errObj?.headers?.['Retry-After'];
  if (headerVal) {
    const parsed = Number(headerVal);
    if (!Number.isNaN(parsed) && parsed > 0) return Math.min(parsed, 120);
  }
  const msg = errObj?.message ?? '';
  const match = msg.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
  if (match) {
    return Math.min(Math.ceil(Number(match[1])), 120);
  }
  return undefined;
}

export function classifyGeminiError(err: unknown, model: string): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;

  const raw = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; statusCode?: number })?.status
    ?? (err as { statusCode?: number })?.statusCode
    ?? 500;
  const retryAfter = parseRetryAfter(err);

  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    metrics.quotaExhaustedCount += 1;
    return new GeminiServiceError(
      429,
      'QUOTA_EXHAUSTED',
      'Gemini API rate limit or free-tier quota has been reached. Please wait a moment and try again, or review your API key quota in Settings > Secrets.',
      retryAfter ?? 30,
    );
  }

  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
    return new GeminiServiceError(
      403,
      'API_KEY_INVALID',
      'The configured Gemini API key was rejected. Please verify your API key in Settings > Secrets.',
    );
  }

  if (status === 404 || /NOT_FOUND/i.test(raw)) {
    return new GeminiServiceError(
      404,
      'MODEL_NOT_FOUND',
      `The selected Gemini model (${model}) is currently unavailable. Please switch to Gemini 4 Flash in Settings.`,
    );
  }

  if (status === 503 || /UNAVAILABLE|overloaded|deadline/i.test(raw)) {
    return new GeminiServiceError(
      503,
      'UPSTREAM_UNAVAILABLE',
      'Gemini service is temporarily busy. Please try again shortly.',
      retryAfter ?? 5,
    );
  }

  return new GeminiServiceError(
    502,
    'GEMINI_ERROR',
    'The AI service could not complete your request. Please try again.',
  );
}

async function withExponentialBackoff<T>(
  model: string,
  fn: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  const start = Date.now();
  metrics.totalRequests += 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await fn();
      const elapsed = Date.now() - start;
      metrics.successfulRequests += 1;
      metrics.totalLatencyMs += elapsed;
      recordModelMetric(model, true, elapsed);
      return result;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status ?? 0;
      const raw = err instanceof Error ? err.message : String(err);
      const isQuotaDaily = /daily|free tier|billing|quota exceeded/i.test(raw);
      const isTransient = (status === 429 && !isQuotaDaily) || status === 503 || status === 500 || /UNAVAILABLE|ECONNRESET|ETIMEDOUT/i.test(raw);

      if (!isTransient || attempt === maxAttempts) {
        const classified = classifyGeminiError(err, model);
        const elapsed = Date.now() - start;
        metrics.failedRequests += 1;
        metrics.totalLatencyMs += elapsed;
        recordModelMetric(model, false, elapsed);
        recordError(classified.code, model, classified.message);
        throw classified;
      }

      metrics.retriesPerformed += 1;
      const retryAfterSec = parseRetryAfter(err);
      const delayMs = retryAfterSec
        ? Math.min(retryAfterSec * 1000, 6000)
        : Math.min(600 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250), 5000);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw classifyGeminiError(lastError, model);
}

// ==================== AI CAPABILITIES ====================

export async function generateEmbedding(text: string): Promise<number[]> {
  const cleanText = text.trim().slice(0, 8000);
  if (!cleanText) return [];

  return withExponentialBackoff(EMBEDDING_MODEL, async () => {
    const ai = getClient();
    const result = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: cleanText,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });
    const values = result.embeddings?.[0]?.values ?? [];
    return values.slice(0, EMBEDDING_DIMENSIONS);
  });
}

export interface ContextItem {
  id: string;
  type: 'memory' | 'document' | 'decision' | 'project';
  title: string;
  content: string;
  category?: string;
  status?: string;
  updatedAt?: string;
  author?: string;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function streamGroundedChat(params: {
  model: SupportedTextModel;
  organizationName: string;
  userPrompt: string;
  history: ChatHistoryTurn[];
  contextItems: ContextItem[];
  onChunk: (chunk: string) => void;
}): Promise<string> {
  const ai = getClient();
  const contextBlock = params.contextItems.length > 0
    ? params.contextItems
        .map(
          (item, index) =>
            `[SOURCE ${index + 1}]\nID: ${item.id}\nType: ${item.type}\nTitle: ${item.title}\nMetadata: ${[
              item.category ? `Category: ${item.category}` : '',
              item.status ? `Status: ${item.status}` : '',
              item.author ? `Author: ${item.author}` : '',
              item.updatedAt ? `Date: ${item.updatedAt}` : '',
            ]
              .filter(Boolean)
              .join(' | ')}\nContent:\n${item.content.slice(0, 4500)}`,
        )
        .join('\n\n---\n\n')
    : 'NO ORGANIZATIONAL RECORDS FOUND FOR THIS QUERY.';

  const systemInstruction = `You are ECHOMEMORY, an enterprise Organizational Memory Assistant for "${params.organizationName}".

STRICT GROUNDING RULES:
1. Answer questions about the organization strictly using the provided ORGANIZATIONAL CONTEXT below.
2. NEVER fabricate, guess, or invent documents, decisions, memories, dates, people, or citations.
3. If the provided organizational context does not contain enough information to answer a question about the organization, clearly state: "I could not find this information in ${params.organizationName}'s recorded memories, documents, or decisions." and suggest what record the user could add.
4. Whenever you reference a fact from a provided source, cite it inline using this exact tag format: [SRC:type:id|Title] (for example: [SRC:decision:dec_123|Adopt PostgreSQL]). Only cite IDs and titles that appear verbatim in the provided context.
5. Be concise, executive-ready, structured, and accurate. Use clean Markdown formatting (bullet points, bold emphasis, tables when helpful).

ORGANIZATIONAL CONTEXT:
${contextBlock}`;

  const contents = [
    ...params.history.slice(-10).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.content }],
    })),
    {
      role: 'user',
      parts: [{ text: params.userPrompt }],
    },
  ];

  return withExponentialBackoff(params.model, async () => {
    const stream = await ai.models.generateContentStream({
      model: params.model,
      contents,
      config: {
        systemInstruction,
      },
    });

    let fullText = '';
    for await (const chunk of stream) {
      const piece = chunk.text ?? '';
      if (piece) {
        fullText += piece;
        params.onChunk(piece);
      }
    }
    return fullText;
  });
}

export interface DetectedConflictResult {
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  sourceAType: 'memory' | 'document' | 'decision';
  sourceAId: string;
  sourceATitle: string;
  statementA: string;
  sourceBType: 'memory' | 'document' | 'decision';
  sourceBId: string;
  sourceBTitle: string;
  statementB: string;
  aiExplanation: string;
}

export async function detectKnowledgeConflicts(params: {
  model: SupportedTextModel;
  items: ContextItem[];
}): Promise<DetectedConflictResult[]> {
  if (params.items.length < 2) return [];

  const validLookup = new Map(params.items.map((item) => [`${item.type}:${item.id}`, item]));
  const corpus = params.items
    .slice(0, 40)
    .map(
      (item) =>
        `[${item.type.toUpperCase()} | ID: ${item.id} | Title: ${item.title} | Date: ${item.updatedAt ?? 'Unknown'}]\n${item.content.slice(0, 1500)}`,
    )
    .join('\n\n---\n\n');

  return withExponentialBackoff(params.model, async () => {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: params.model,
      contents: `Analyze the following organizational knowledge items and identify ONLY genuine, verifiable contradictions, conflicting policies, incompatible technical decisions, or mutually exclusive numbers/timelines between two distinct sources.

If there are NO genuine contradictions, return an empty array [].
Do NOT invent conflicts or cite IDs that are not present below. Every sourceAId and sourceBId MUST match an exact ID from the corpus.

CORPUS:
${corpus}`,
      config: {
        systemInstruction:
          'You are an enterprise knowledge integrity auditor. Output strictly valid JSON matching the schema. Never fabricate contradictions.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              severity: { type: Type.STRING, enum: ['low', 'medium', 'high', 'critical'] },
              sourceAType: { type: Type.STRING, enum: ['memory', 'document', 'decision'] },
              sourceAId: { type: Type.STRING },
              sourceATitle: { type: Type.STRING },
              statementA: { type: Type.STRING },
              sourceBType: { type: Type.STRING, enum: ['memory', 'document', 'decision'] },
              sourceBId: { type: Type.STRING },
              sourceBTitle: { type: Type.STRING },
              statementB: { type: Type.STRING },
              aiExplanation: { type: Type.STRING },
            },
            required: [
              'title',
              'description',
              'severity',
              'sourceAType',
              'sourceAId',
              'sourceATitle',
              'statementA',
              'sourceBType',
              'sourceBId',
              'sourceBTitle',
              'statementB',
              'aiExplanation',
            ],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '[]').trim()) as DetectedConflictResult[];
    // Strictly verify every returned conflict references real existing records (zero hallucination guard)
    return parsed.filter((c) => {
      if (c.sourceAId === c.sourceBId && c.sourceAType === c.sourceBType) return false;
      const a = validLookup.get(`${c.sourceAType}:${c.sourceAId}`);
      const b = validLookup.get(`${c.sourceBType}:${c.sourceBId}`);
      if (!a || !b) return false;
      c.sourceATitle = a.title;
      c.sourceBTitle = b.title;
      return true;
    });
  });
}

export async function analyzeDecisionWithContext(params: {
  model: SupportedTextModel;
  decision: {
    title: string;
    context: string;
    decision: string;
    rationale: string;
    consequences: string;
    impact: string;
    status: string;
  };
  relatedContext: ContextItem[];
}): Promise<string> {
  const relatedBlock = params.relatedContext.length > 0
    ? params.relatedContext
        .slice(0, 12)
        .map((c) => `- [${c.type.toUpperCase()}] ${c.title}: ${c.content.slice(0, 800)}`)
        .join('\n')
    : 'No directly related organizational records provided.';

  return withExponentialBackoff(params.model, async () => {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: params.model,
      contents: `Evaluate this organizational decision against existing organizational context.

DECISION UNDER REVIEW:
Title: ${params.decision.title}
Status: ${params.decision.status}
Impact Level: ${params.decision.impact}
Context: ${params.decision.context || 'Not specified'}
Decision: ${params.decision.decision}
Rationale: ${params.decision.rationale || 'Not specified'}
Known Consequences: ${params.decision.consequences || 'Not specified'}

RELATED ORGANIZATIONAL MEMORY & DOCUMENTS:
${relatedBlock}

Provide a structured executive review covering:
1. Alignment with Organizational Memory (cite only records shown above; if none contradict or confirm, state that clearly)
2. Key Operational & Strategic Risks
3. Missing Information or Blind Spots
4. Concrete Next Steps & Success Metrics`,
      config: {
        systemInstruction:
          'You are an Enterprise Architecture & Strategy Advisor for ECHOMEMORY. Be direct, objective, and never invent unprovided organizational facts.',
      },
    });

    return (response.text ?? '').trim();
  });
}

export async function enrichMemoryContent(params: {
  model: SupportedTextModel;
  title: string;
  content: string;
}): Promise<{ summary: string; tags: string[]; importance: number; category: string }> {
  return withExponentialBackoff(params.model, async () => {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: params.model,
      contents: `Summarize this organizational memory in 1-2 crisp sentences, suggest up to 5 lowercase tags, choose an appropriate category (Architecture, Engineering, Product, Security, Operations, Strategy, HR & People, Finance, Compliance, Customer), and rate organizational importance from 1 (routine note) to 5 (critical institutional knowledge).

Title: ${params.title}
Content: ${params.content.slice(0, 8000)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            importance: { type: Type.INTEGER },
            category: { type: Type.STRING },
          },
          required: ['summary', 'tags', 'importance', 'category'],
        },
      },
    });

    const data = JSON.parse((response.text ?? '{}').trim()) as {
      summary?: string;
      tags?: string[];
      importance?: number;
      category?: string;
    };

    return {
      summary: (data.summary ?? '').slice(0, 950),
      tags: (data.tags ?? []).slice(0, 6).map((t) => String(t).trim().toLowerCase().slice(0, 40)).filter(Boolean),
      importance: Math.min(5, Math.max(1, Math.round(Number(data.importance ?? 3)))),
      category: (data.category ?? 'General').slice(0, 75),
    };
  });
}

export async function summarizeDocumentText(params: {
  model: SupportedTextModel;
  title: string;
  extractedText: string;
}): Promise<string> {
  return withExponentialBackoff(params.model, async () => {
    const ai = getClient();
    const response = await ai.models.generateContent({
      model: params.model,
      contents: `Produce a concise executive summary (3-5 sentences) capturing the core policies, decisions, metrics, and obligations in this document. Do not invent facts outside the text.

Document Title: ${params.title}
Document Excerpt:
${params.extractedText.slice(0, 18000)}`,
    });

    return (response.text ?? '').trim().slice(0, 1950);
  });
}
