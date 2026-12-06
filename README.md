# ECHOMEMORY

**Your Organization Never Forgets.**

ECHOMEMORY is an enterprise-grade Organizational Memory Platform built with React, TypeScript, Express.js, Firebase (Authentication & Cloud Firestore), and the Google Gemini API.

---

## Key Capabilities & Modules

1. **Dashboard** — Real-time organizational KPIs, 30-day knowledge growth chart, open conflict alerts, and live activity feed sourced directly from Cloud Firestore.
2. **AI Assistant** — Multi-session Gemini-powered workspace with SSE streaming responses, hybrid semantic + keyword retrieval across your organization's memories, documents, decisions, and projects, verified clickable citations, copy, regenerate, conversation search, and session deletion.
3. **Organizational Memory** — Create, edit, categorize, tag, score importance (1–5), link related records, detect near-duplicate memories, enrich with Gemini, and inspect full immutable version history.
4. **Document Management** — Upload PDF, DOCX, and TXT files (up to 10 MB) with live upload progress, real server-side text extraction (`unpdf`, `mammoth`), automatic Gemini summarization and 256-dim embedding indexing, full preview, and error-recovery retry.
5. **Decision Management** — Log architectural, product, and operational decisions with ownership, status workflow (`proposed`, `under_review`, `approved`, `superseded`, `rejected`), linked documents/memories, immutable decision history, and on-demand Gemini Decision Analysis.
6. **Conflict Detection** — Scan memories, documents, and decisions with Gemini to flag contradictions, compare conflicting statements and timestamps side by side, investigate, resolve, or dismiss conflicts with an audit trail.
7. **Knowledge Graph** — Interactive force-directed relationship map connecting Memories, Documents, Decisions, Projects, and Members with zoom, pan, node dragging, search, type filters, and an inspection drawer.
8. **Global Search** — Unified keyword and Gemini semantic search across Memories, Documents, Decisions, and Projects with relevance scoring and instant deep-linking.
9. **Projects** — Organize organizational initiatives with project leads, status tracking, tags, and linked knowledge inventories.
10. **Analytics** — Live category distribution, decision breakdown, activity velocity charts, and a real-time **Gemini API Reliability Monitor** (requests, success rate, retries, latency, rate limits, and recent errors).
11. **Notifications** — User-scoped notifications for decision ownership assignments and detected conflicts with unread filtering, mark-as-read, delete, and deep-link navigation.
12. **User Management** — Role-Based Access Control (`admin`, `manager`, `member`), member status management, and cryptographic invitation code generation/revocation.
13. **Organization Management** — Create multiple isolated organizations, switch active workspaces, edit organization profiles, or join an existing organization using an invitation code.
14. **Settings** — Manage user profile details, switch Light/Dark themes, select default Gemini model (`gemini-4-hydrogen` or `gemini-3.1-flash-lite`), and trigger password reset emails.
15. **Activity History** — Immutable, filterable organizational audit trail covering every create, update, delete, conflict resolution, and membership event.

---

## Architecture & Free-Tier Compatibility

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts, React Markdown.
- **Backend**: Node.js + Express.js (`server.ts`) running on port `3000`, serving Vite middleware in development and static `dist/` assets in production.
- **Database & Auth**: Cloud Firestore (dedicated database `ai-studio-d3e0f98d-89fb-4b52-86d7-ee3e9e5a6946` in project `centering-country-7cxst`) with strict organization-level isolation enforced by `firestore.rules`. Server-side endpoints verify Firebase ID tokens using Firebase Admin Auth (`verifyIdToken`) with zero extra IAM requirements.
- **AI Engine**: Centralized server-side `@google/genai` client (`server/gemini.ts`) using free-tier-compatible models (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-embedding-2`), per-user rate limiting, duplicate in-flight request protection, exponential backoff with `Retry-After` handling, and transparent error reporting (no fabricated answers or fake fallback text).

See also:
- [Database Structure & Security Documentation](./docs/DATABASE.md)
- [REST & Streaming API Reference](./docs/API.md)

---

## Local Installation & Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and supply your server-side `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```

3. **Firebase Authentication Providers**:
   - **Google Sign-In** is enabled automatically for the provisioned project.
   - To enable **Email/Password** registration, login, and password resets, open the Firebase Console for project `centering-country-7cxst`, navigate to **Authentication → Sign-in method**, and enable **Email/Password**.

4. **Start the development server** (Express API + Vite SPA on port `3000`):
   ```bash
   npm run dev
   ```

5. **Lint TypeScript & Security Rules**:
   ```bash
   npm run lint
   npm run lint:rules
   ```

6. **Production Build & Start**:
   ```bash
   npm run build
   npm start
   ```

---

## Free-Tier Notes & Operational Limits

- **Document Size**: Uploads are capped at **10 MB** per file and extracted text is indexed up to **120,000 characters** per document to remain well within Firestore's 1 MiB document size limit without requiring paid Cloud Storage buckets.
- **Embeddings**: Generated via `gemini-embedding-2` at 256 dimensions (`outputDimensionality: 256`) so semantic vectors fit cleanly inside Firestore documents for hybrid in-memory cosine similarity ranking.
- **Gemini Quota**: Free-tier Gemini API keys enforce requests-per-minute (RPM) and daily token quotas. ECHOMEMORY enforces per-user sliding-window throttling, blocks duplicate concurrent requests, retries transient `429`/`503` errors with exponential backoff, and surfaces clear quota notices rather than fabricating responses.
