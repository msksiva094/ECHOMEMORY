import { auth } from './firebase';
import type { GeminiMetricsResponse, SupportedModelId } from '../types/models';

export class ApiClientError extends Error {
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

async function getIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError(401, 'NOT_SIGNED_IN', 'Please sign in to continue.');
  }
  return user.getIdToken();
}

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = await getIdToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      body.code || 'API_ERROR',
      body.message || `Request failed with status ${res.status}`,
      body.retryAfterSeconds,
    );
  }
  return body as T;
}

export interface RetrievalContextPayload {
  id: string;
  type: 'memory' | 'document' | 'decision' | 'project';
  title: string;
  content: string;
  category?: string;
  status?: string;
  updatedAt?: string;
  author?: string;
}

export async function fetchGeminiMetrics(): Promise<GeminiMetricsResponse> {
  return apiJson<GeminiMetricsResponse>('/api/ai/metrics', { method: 'GET' });
}

export async function generateTextEmbedding(text: string): Promise<number[]> {
  const result = await apiJson<{ embedding: number[]; dimensions: number }>('/api/ai/embed', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  return result.embedding ?? [];
}

export async function enrichMemoryWithAI(params: {
  title: string;
  content: string;
  model?: SupportedModelId;
}): Promise<{
  summary: string;
  tags: string[];
  importance: number;
  category: string;
  embedding: number[];
}> {
  return apiJson('/api/ai/memories/enrich', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function analyzeDecisionWithAI(params: {
  model?: SupportedModelId;
  decision: {
    title: string;
    context: string;
    decision: string;
    rationale: string;
    consequences: string;
    impact: string;
    status: string;
  };
  relatedContext: RetrievalContextPayload[];
}): Promise<{ analysis: string; model: string }> {
  return apiJson('/api/ai/decisions/analyze', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export interface DetectedConflictDTO {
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

export async function detectConflictsWithAI(params: {
  model?: SupportedModelId;
  items: RetrievalContextPayload[];
}): Promise<{ conflicts: DetectedConflictDTO[]; model: string; scannedCount: number }> {
  return apiJson('/api/ai/conflicts/detect', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function streamAssistantChat(params: {
  model: SupportedModelId;
  organizationName: string;
  prompt: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  contextItems: RetrievalContextPayload[];
  signal?: AbortSignal;
  onChunk: (chunk: string) => void;
}): Promise<{ text: string; model: string }> {
  const token = await getIdToken();
  const res = await fetch('/api/ai/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      organizationName: params.organizationName,
      prompt: params.prompt,
      history: params.history,
      contextItems: params.contextItems,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new ApiClientError(
      res.status,
      errBody.code || 'STREAM_ERROR',
      errBody.message || `Assistant request failed (${res.status})`,
      errBody.retryAfterSeconds,
    );
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new ApiClientError(500, 'NO_STREAM', 'Streaming response body unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalText = '';
  let finalModel: string = params.model;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;

      const payload = JSON.parse(dataStr) as {
        text?: string;
        model?: string;
        code?: string;
        message?: string;
        retryAfterSeconds?: number;
      };

      if (eventType === 'chunk' && payload.text) {
        finalText += payload.text;
        params.onChunk(payload.text);
      } else if (eventType === 'done') {
        finalText = payload.text ?? finalText;
        finalModel = payload.model ?? finalModel;
      } else if (eventType === 'error') {
        throw new ApiClientError(
          payload.code === 'QUOTA_EXHAUSTED' ? 429 : 502,
          payload.code || 'GEMINI_ERROR',
          payload.message || 'AI Assistant encountered an error.',
          payload.retryAfterSeconds,
        );
      }
    }
  }

  return { text: finalText, model: finalModel };
}

export interface ExtractedDocumentResponse {
  title: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  extractedText: string;
  summary: string;
  wordCount: number;
  chunkCount: number;
  truncated: boolean;
  embedding: number[];
  aiNotice?: string;
}

export async function uploadAndExtractDocument(params: {
  file: File;
  title?: string;
  model?: SupportedModelId;
  onProgress?: (percent: number) => void;
}): Promise<ExtractedDocumentResponse> {
  const token = await getIdToken();
  const formData = new FormData();
  formData.append('file', params.file);
  if (params.title) formData.append('title', params.title);
  if (params.model) formData.append('model', params.model);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents/extract', true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && params.onProgress) {
        params.onProgress(Math.min(85, Math.round((ev.loaded / ev.total) * 85)));
      }
    };

    xhr.onload = () => {
      params.onProgress?.(100);
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as ExtractedDocumentResponse);
        } else {
          reject(
            new ApiClientError(
              xhr.status,
              parsed.code || 'UPLOAD_ERROR',
              parsed.message || `Document upload failed (${xhr.status})`,
              parsed.retryAfterSeconds,
            ),
          );
        }
      } catch {
        reject(new ApiClientError(xhr.status || 500, 'PARSE_ERROR', 'Unexpected server response during document extraction.'));
      }
    };

    xhr.onerror = () => {
      reject(new ApiClientError(0, 'NETWORK_ERROR', 'Network error while uploading document.'));
    };

    xhr.send(formData);
  });
}
