# ECHOMEMORY — Database Architecture & Security Model

ECHOMEMORY persists all application data in **Cloud Firestore** with strict multi-tenant organization isolation, role-based access control (RBAC), and immutable audit/version trails.

The complete machine-readable schema lives in `/firebase-blueprint.json` and is enforced at runtime by `/firestore.rules`.

---

## Collection Hierarchy

```text
/users/{userId}                                          # Private user profiles (strict PII isolation)
/inviteCodes/{code}                                      # Cryptographic invitation codes (ECHO-XXXX-XXXX-XXXX)
/organizations/{orgId}                                   # Organization root document
  ├── /members/{memberId}                                # RBAC master source of truth (admin | manager | member)
  ├── /projects/{projectId}                              # Organizational initiatives
  ├── /memories/{memoryId}                               # Organizational memories + 256-dim embeddings
  │     └── /versions/{versionId}                        # Immutable memory version snapshots
  ├── /documents/{documentId}                            # Uploaded PDF/DOCX/TXT extracted text & embeddings
  ├── /decisions/{decisionId}                            # Decision records + linked entities + AI analysis
  │     └── /history/{historyId}                         # Immutable decision status/change log
  ├── /conflicts/{conflictId}                            # Detected contradictions & resolution records
  ├── /chatSessions/{sessionId}                          # Private per-user AI chat sessions
  │     └── /messages/{messageId}                        # Private per-user messages & verified citations
  ├── /notifications/{notificationId}                    # User-scoped notifications inside organization
  └── /activities/{activityId}                           # Immutable organizational audit log
```

---

## Role-Based Access Control (RBAC)

Membership and roles are stored strictly inside `/organizations/{orgId}/members/{uid}`:

| Role | Permissions |
| --- | --- |
| **Admin** | Full organization governance: edit organization profile, manage member roles/status (cannot demote/suspend the organization owner), generate/revoke/delete invite codes, delete conflicts, plus all Manager & Member permissions. |
| **Manager** | Generate & revoke invite codes, update/delete projects, memories, documents, decisions, and reopen or adjust conflicts, plus all Member permissions. |
| **Member** | Read all organization knowledge, create/edit memories, upload documents, log decisions, run conflict detection & resolve open conflicts, maintain private AI chat sessions, and edit own profile metadata. |

---

## Core Security Invariants (`firestore.rules`)

1. **Default-Deny Safety Net**: Top-level `match /{document=**} { allow read, write: if false; }`.
2. **Strict Tenant Isolation**: Every collection under `/organizations/{orgId}` verifies `isOrgMember(orgId)` (active membership document exists with `status == 'active'`) and `resource.data.orgId == orgId`.
3. **Private PII & Chat Isolation**:
   - `/users/{userId}` can only be read or updated by the owning authenticated user (`request.auth.uid == userId`).
   - `/organizations/{orgId}/chatSessions/{sessionId}` and nested `/messages` strictly enforce `userId == request.auth.uid` — even organization admins cannot read another member's private AI chats.
4. **Anti-Escalation & Atomic Join Verification**:
   - Users cannot self-assign `admin` or `manager` roles on `/members/{memberId}`.
   - Creating a member document requires either owning the newly created organization (verified atomically via `getAfter`) or redeeming a `pending` `/inviteCodes/{code}` whose `orgId` and `role` match the created membership.
5. **Schema Validation & Immutability**:
   - Every write enforces exact field allowlists (`hasAll` + `hasOnly`), string length bounds, bounded list sizes, valid enum states, and server-verified timestamps (`request.time`).
   - `/versions`, `/history`, and `/activities` explicitly disallow updates and deletes (`allow update, delete: if false;`).
6. **Verified Identity**: All writes require `request.auth.token.email_verified == true`.
