# ECHOMEMORY — Backend REST & Streaming API Reference

The Express.js backend (`server.ts`) runs on port `3000` and handles all server-side Gemini AI operations, document parsing, rate limiting, and reliability metrics.

---

## Authentication

All `/api/*` endpoints except `GET /api/health` require a valid Firebase ID token passed via the `Authorization` header:

```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
```

Tokens are verified server-side via Firebase Admin Auth (`server/firebaseAuth.ts`). Unauthenticated or invalid requests receive `401 Unauthorized`.

---

## Endpoints

### 1. Health Check
- **Method & Path**: `GET /api/health`
- **Auth**: Public
- **Response (`200 OK`)**:
  ```json
  {
    "status": "ok",
    "service": "ECHOMEMORY API",
    "models": [ ... ],
    "defaultModel": "gemini-4-hydrogen",
    "geminiConfigured": true
  }
  ```

### 2. Gemini API Reliability Metrics
- **Method & Path**: `GET /api/ai/metrics`
- **Auth**: Required
- **Response (`200 OK`)**: Returns live request totals, success/failure counts, retries performed, rate-limit hits, duplicate-blocked count, quota exhaustion count, average latency, per-model breakdown, and recent error log.

### 3. Generate Semantic Embedding
- **Method & Path**: `POST /api/ai/embed`
- **Auth**: Required
- **Body**:
  ```json
  { "text": "Content to embed (max 12,000 chars)" }
  ```
- **Response (`200 OK`)**:
  ```json
  { "embedding": [0.012, -0.044, ...], "dimensions": 256 }
  ```

### 4. Grounded AI Assistant Streaming Chat (SSE)
- **Method & Path**: `POST /api/ai/chat/stream`
- **Auth**: Required
- **Body**:
  ```json
  {
    "model": "gemini-4-hydrogen",
    "organizationName": "Acme Corp",
    "prompt": "What is our data retention policy?",
    "history": [{ "role": "user", "content": "..." }],
    "contextItems": [
      { "type": "document", "id": "doc_abc", "title": "Security Policy", "content": "...", "updatedAt": "..." }
    ]
  }
  ```
- **Response (`200 OK`, `text/event-stream`)**:
  - `event: meta\ndata: {"model":"gemini-4-hydrogen","contextCount":4}\n\n`
  - `event: chunk\ndata: {"text":"..."}\n\n`
  - `event: done\ndata: {"model":"gemini-4-hydrogen","characters":512}\n\n`
  - On error: `event: error\ndata: {"code":"QUOTA_EXHAUSTED","message":"...","retryAfterSeconds":30}\n\n`

### 5. AI Contradiction & Conflict Detection
- **Method & Path**: `POST /api/ai/conflicts/detect`
- **Auth**: Required
- **Body**:
  ```json
  {
    "model": "gemini-4-hydrogen",
    "items": [
      { "type": "memory", "id": "mem_1", "title": "...", "content": "...", "updatedAt": "..." }
    ]
  }
  ```
- **Response (`200 OK`)**:
  ```json
  { "conflicts": [ ... ], "model": "gemini-4-hydrogen", "scannedCount": 12 }
  ```

### 6. Decision Analysis
- **Method & Path**: `POST /api/ai/decisions/analyze`
- **Auth**: Required
- **Body**:
  ```json
  {
    "model": "gemini-4-hydrogen",
    "decision": { "title": "...", "context": "...", "decision": "...", "rationale": "...", "consequences": "...", "status": "proposed", "impact": "high" },
    "relatedContext": [ ... ]
  }
  ```
- **Response (`200 OK`)**:
  ```json
  { "analysis": "### 1. Alignment with Organizational Memory ...", "model": "gemini-4-hydrogen" }
  ```

### 7. Memory Enrichment (Summary, Category, Tags, Importance, Embedding)
- **Method & Path**: `POST /api/ai/memories/enrich`
- **Auth**: Required
- **Body**:
  ```json
  { "model": "gemini-3.1-flash-lite", "title": "...", "content": "..." }
  ```
- **Response (`200 OK`)**:
  ```json
  { "summary": "...", "category": "Engineering", "tags": ["architecture"], "importance": 4, "embedding": [ ... ], "model": "gemini-3.1-flash-lite" }
  ```

### 8. Document Upload, Extraction & Indexing
- **Method & Path**: `POST /api/documents/extract`
- **Auth**: Required (per-user rate limited)
- **Content-Type**: `multipart/form-data` with field `file` (`.pdf`, `.docx`, or `.txt`, max 10 MB) and optional `title` and `model`.
- **Response (`200 OK`)**:
  ```json
  {
    "title": "Security Policy",
    "fileName": "policy.pdf",
    "fileType": "pdf",
    "fileSize": 182400,
    "extractedText": "...",
    "summary": "...",
    "wordCount": 1420,
    "chunkCount": 6,
    "truncated": false,
    "embedding": [ ... ],
    "aiNotice": ""
  }
  ```

---

## Error Codes & Reliability Controls

| HTTP Status | Error Code | Behavior |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Invalid request payload or unsupported file format. |
| `401` | `UNAUTHORIZED` | Missing or invalid Firebase ID token. |
| `409` | `DUPLICATE_REQUEST` | Identical AI request is already running for this user. |
| `429` | `RATE_LIMITED` / `QUOTA_EXHAUSTED` | Per-user sliding-window throttle or upstream Gemini quota limit reached (includes `retryAfterSeconds`). |
| `503` | `MODEL_OVERLOADED` / `API_KEY_MISSING` | Transient upstream outage after backoff retries or unconfigured server API key. |
