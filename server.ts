import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import { requireFirebaseAuth, type AuthenticatedRequest } from './server/firebaseAuth.ts';
import {
  acquireDedupLock,
  analyzeDecisionWithContext,
  checkUserRateLimit,
  classifyGeminiError,
  DEFAULT_TEXT_MODEL,
  detectKnowledgeConflicts,
  enrichMemoryContent,
  GeminiServiceError,
  generateEmbedding,
  getGeminiMetrics,
  releaseDedupLock,
  streamGroundedChat,
  summarizeDocumentText,
  SUPPORTED_TEXT_MODELS,
  validateTextModel,
} from './server/gemini.ts';
import { parseUploadedDocument } from './server/documentParser.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers (iframe-compatible)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max
    files: 1,
  },
});

const contextItemSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.enum(['memory', 'document', 'decision', 'project']),
  title: z.string().min(1).max(240),
  content: z.string().max(15000),
  category: z.string().max(100).optional(),
  status: z.string().max(60).optional(),
  updatedAt: z.string().max(80).optional(),
  author: z.string().max(120).optional(),
});

const embedSchema = z.object({
  text: z.string().min(1).max(12000),
});

const chatStreamSchema = z.object({
  model: z.string().optional(),
  organizationName: z.string().min(1).max(140),
  prompt: z.string().min(1).max(8000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      }),
    )
    .max(20)
    .default([]),
  contextItems: z.array(contextItemSchema).max(25).default([]),
});

const conflictDetectSchema = z.object({
  model: z.string().optional(),
  items: z.array(contextItemSchema).min(2).max(40),
});

const decisionAnalyzeSchema = z.object({
  model: z.string().optional(),
  decision: z.object({
    title: z.string().min(1).max(200),
    context: z.string().max(10000).default(''),
    decision: z.string().min(1).max(10000),
    rationale: z.string().max(10000).default(''),
    consequences: z.string().max(5000).default(''),
    impact: z.string().max(40).default('medium'),
    status: z.string().max(40).default('proposed'),
  }),
  relatedContext: z.array(contextItemSchema).max(15).default([]),
});

const memoryEnrichSchema = z.object({
  model: z.string().optional(),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(25000),
});

function sendApiError(res: express.Response, err: unknown, model: string = DEFAULT_TEXT_MODEL) {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Invalid request payload.',
      issues: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    });
    return;
  }
  const classified = err instanceof GeminiServiceError ? err : classifyGeminiError(err, model);
  if (classified.retryAfterSeconds) {
    res.setHeader('Retry-After', String(classified.retryAfterSeconds));
  }
  res.status(classified.status).json({
    code: classified.code,
    message: classified.message,
    retryAfterSeconds: classified.retryAfterSeconds,
  });
}

// ==================== PUBLIC HEALTH ENDPOINT ====================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'ECHOMEMORY API',
    models: SUPPORTED_TEXT_MODELS,
    defaultModel: DEFAULT_TEXT_MODEL,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
  });
});

// ==================== PROTECTED AI & DOCUMENT ROUTES ====================

app.get('/api/ai/metrics', requireFirebaseAuth, (_req, res) => {
  res.json(getGeminiMetrics());
});

app.post('/api/ai/embed', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const rate = checkUserRateLimit(uid);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Too many requests. Please wait ${rate.retryAfterSeconds}s before retrying.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  try {
    const body = embedSchema.parse(req.body);
    const embedding = await generateEmbedding(body.text);
    res.json({ embedding, dimensions: embedding.length });
  } catch (err) {
    sendApiError(res, err, 'gemini-embedding-2');
  }
});

app.post('/api/ai/chat/stream', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const rate = checkUserRateLimit(uid);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Rate limit reached. Please retry in ${rate.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  let parsed: z.infer<typeof chatStreamSchema>;
  try {
    parsed = chatStreamSchema.parse(req.body);
  } catch (err) {
    sendApiError(res, err);
    return;
  }

  const model = validateTextModel(parsed.model);
  const lock = acquireDedupLock(uid, 'chat', `${parsed.organizationName}:${parsed.prompt}`);
  if (!lock) {
    res.status(409).json({
      code: 'DUPLICATE_REQUEST',
      message: 'An identical AI query is already in progress. Please wait for it to finish.',
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    sendEvent('meta', { model, sourcesCount: parsed.contextItems.length });
    const fullText = await streamGroundedChat({
      model,
      organizationName: parsed.organizationName,
      userPrompt: parsed.prompt,
      history: parsed.history,
      contextItems: parsed.contextItems,
      onChunk: (chunk) => {
        sendEvent('chunk', { text: chunk });
      },
    });
    sendEvent('done', { text: fullText, model });
  } catch (err) {
    const classified = classifyGeminiError(err, model);
    sendEvent('error', {
      code: classified.code,
      message: classified.message,
      retryAfterSeconds: classified.retryAfterSeconds,
    });
  } finally {
    releaseDedupLock(lock);
    res.end();
  }
});

app.post('/api/ai/conflicts/detect', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const rate = checkUserRateLimit(uid);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Rate limit reached. Please retry in ${rate.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  let parsed: z.infer<typeof conflictDetectSchema>;
  try {
    parsed = conflictDetectSchema.parse(req.body);
  } catch (err) {
    sendApiError(res, err);
    return;
  }

  const model = validateTextModel(parsed.model);
  const lock = acquireDedupLock(uid, 'conflicts', parsed.items.map((i) => i.id).sort().join(','));
  if (!lock) {
    res.status(409).json({
      code: 'DUPLICATE_REQUEST',
      message: 'A conflict scan is already running for this dataset.',
    });
    return;
  }

  try {
    const conflicts = await detectKnowledgeConflicts({ model, items: parsed.items });
    res.json({ conflicts, model, scannedCount: parsed.items.length });
  } catch (err) {
    sendApiError(res, err, model);
  } finally {
    releaseDedupLock(lock);
  }
});

app.post('/api/ai/decisions/analyze', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const rate = checkUserRateLimit(uid);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Rate limit reached. Please retry in ${rate.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  let parsed: z.infer<typeof decisionAnalyzeSchema>;
  try {
    parsed = decisionAnalyzeSchema.parse(req.body);
  } catch (err) {
    sendApiError(res, err);
    return;
  }

  const model = validateTextModel(parsed.model);
  const lock = acquireDedupLock(uid, 'decision', parsed.decision.title);
  if (!lock) {
    res.status(409).json({
      code: 'DUPLICATE_REQUEST',
      message: 'Decision analysis is already running.',
    });
    return;
  }

  try {
    const analysis = await analyzeDecisionWithContext({
      model,
      decision: parsed.decision,
      relatedContext: parsed.relatedContext,
    });
    res.json({ analysis, model });
  } catch (err) {
    sendApiError(res, err, model);
  } finally {
    releaseDedupLock(lock);
  }
});

app.post('/api/ai/memories/enrich', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const rate = checkUserRateLimit(uid);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Rate limit reached. Please retry in ${rate.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
    return;
  }

  let parsed: z.infer<typeof memoryEnrichSchema>;
  try {
    parsed = memoryEnrichSchema.parse(req.body);
  } catch (err) {
    sendApiError(res, err);
    return;
  }

  const model = validateTextModel(parsed.model);
  try {
    const [enriched, embedding] = await Promise.all([
      enrichMemoryContent({ model, title: parsed.title, content: parsed.content }),
      generateEmbedding(`${parsed.title}\n${parsed.content}`).catch(() => [] as number[]),
    ]);
    res.json({ ...enriched, embedding, model });
  } catch (err) {
    sendApiError(res, err, model);
  }
});

app.post('/api/documents/extract', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const limitCheck = checkUserRateLimit(uid);
  if (!limitCheck.allowed) {
    res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds ?? 15));
    res.status(429).json({
      code: 'RATE_LIMITED',
      message: `Too many requests. Please wait ${limitCheck.retryAfterSeconds ?? 15}s before uploading another document.`,
      retryAfterSeconds: limitCheck.retryAfterSeconds ?? 15,
    });
    return;
  }

  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
        ? 'File exceeds the 10 MB upload limit.'
        : uploadErr.message || 'File upload failed.';
      res.status(400).json({ code: 'UPLOAD_ERROR', message: msg });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ code: 'NO_FILE', message: 'Please attach a PDF, DOCX, or TXT file.' });
      return;
    }

    const requestedTitle = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 200)
      : path.basename(file.originalname, path.extname(file.originalname)).slice(0, 200);
    const model = validateTextModel(typeof req.body?.model === 'string' ? req.body.model : undefined);

    try {
      const parsed = await parseUploadedDocument(file.buffer, file.originalname, file.mimetype);

      // Enrich with Gemini summary + semantic embedding; degrade gracefully if quota is exhausted so indexing still succeeds
      let summary = '';
      let embedding: number[] = [];
      let aiNotice: string | undefined;

      try {
        summary = await summarizeDocumentText({
          model,
          title: requestedTitle,
          extractedText: parsed.extractedText,
        });
      } catch (aiErr) {
        const classified = classifyGeminiError(aiErr, model);
        aiNotice = classified.message;
        summary = parsed.extractedText.slice(0, 380) + (parsed.extractedText.length > 380 ? '...' : '');
      }

      try {
        embedding = await generateEmbedding(`${requestedTitle}\n${summary}\n${parsed.extractedText.slice(0, 4000)}`);
      } catch {
        embedding = [];
      }

      res.json({
        title: requestedTitle,
        fileName: file.originalname.slice(0, 255),
        fileType: parsed.fileType,
        fileSize: file.size,
        extractedText: parsed.extractedText,
        summary,
        wordCount: parsed.wordCount,
        chunkCount: parsed.chunkCount,
        truncated: parsed.truncated,
        embedding,
        aiNotice,
      });
    } catch (parseErr) {
      res.status(422).json({
        code: 'EXTRACTION_FAILED',
        message: parseErr instanceof Error ? parseErr.message : 'Failed to extract document text.',
      });
    }
  });
});

// Return structured JSON 404 for unknown /api/* routes before SPA fallback
app.all('/api/*', (_req, res) => {
  res.status(404).json({
    code: 'NOT_FOUND',
    message: 'API endpoint not found.',
  });
});

// ==================== VITE DEV / PRODUCTION STATIC SERVING ====================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ECHOMEMORY server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ECHOMEMORY server:', err);
  process.exit(1);
});
