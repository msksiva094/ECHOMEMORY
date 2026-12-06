# ECHOMEMORY Security Specification (Phase 0)

## 1. Data Invariants

1. **Strict Organization Tenant Isolation**: Every organizational subcollection (`/organizations/{orgId}/*`) enforces the Master Gate (`isOrgMember(orgId)` checking `members/{uid}.status == 'active'`). Revoking or suspending membership synchronously revokes access to all subcollections.
2. **PII Isolation**: User email addresses reside solely in `/users/{userId}`, readable only by `request.auth.uid == userId` or the verified bootstrapped admin. Organization member directories store only non-PII collaboration fields (`displayName`, `role`, `department`, `jobTitle`, `status`).
3. **Anti-Privilege Escalation**: Users cannot assign themselves `admin` or `manager` roles on an existing organization. Creating a new org requires an atomic batch where `getAfter(/organizations/{orgId}).data.ownerId == request.auth.uid`. Joining an existing org requires a valid `pending` document in `/inviteCodes/{code}` matching `orgId` and `role`.
4. **Immutable Audit Trails & Temporal Integrity**: `MemoryVersion`, `DecisionHistory`, and `ActivityLog` documents are append-only (no client update/delete). All `createdAt`, `updatedAt`, and `joinedAt` timestamps must strictly equal `request.time`.
5. **Private Chat Isolation**: AI Assistant sessions and messages under `/organizations/{orgId}/chatSessions/{sessionId}` are restricted to `resource.data.userId == request.auth.uid` AND active org membership.
6. **Terminal State Protection**: Once an `InviteCode` transitions to `accepted` or `revoked`, no non-admin update is permitted. Once a `Conflict` is `resolved` or `dismissed`, only an org admin/manager can re-open or override it.
7. **Verified Identity Mandate**: All write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Class | Target Path | Malicious Payload / Action | Expected Result |
|---|--------------|-------------|----------------------------|-----------------|
| 1 | Cross-Tenant Read | `/organizations/orgB/memories/mem1` | Authenticated member of `orgA` attempts `get` on `orgB` | `PERMISSION_DENIED` |
| 2 | PII Snooping | `/users/victimUid` | Authenticated attacker calls `get` on another user's profile | `PERMISSION_DENIED` |
| 3 | Self-Admin Escalation | `/organizations/orgA/members/attackerUid` | Member updates own doc `{ role: "admin" }` | `PERMISSION_DENIED` |
| 4 | Uninvited Org Join | `/organizations/orgB/members/attackerUid` | Attacker creates member doc with fake `inviteCode: "FAKE1234"` | `PERMISSION_DENIED` |
| 5 | Shadow Field Injection | `/organizations/orgA/memories/mem1` | Member creates memory with extra ghost field `isSystemVerified: true` | `PERMISSION_DENIED` |
| 6 | Author Identity Spoofing | `/organizations/orgA/memories/mem2` | Member creates memory with `createdBy: "victimUid"` | `PERMISSION_DENIED` |
| 7 | Timestamp Forgery | `/organizations/orgA/decisions/dec1` | Member creates decision with client backdated `createdAt` | `PERMISSION_DENIED` |
| 8 | Path ID Poisoning | `/organizations/orgA/memories/<200-char-invalid-id>` | Member creates doc with invalid characters / >128 char ID | `PERMISSION_DENIED` |
| 9 | Unbounded Array DoS | `/organizations/orgA/memories/mem3` | Member writes 50 tags (exceeding max 10) or 2000-dim embedding | `PERMISSION_DENIED` |
| 10 | Email Spoofing (Unverified) | `/organizations/orgA/projects/proj1` | Caller with admin email string but `email_verified: false` writes | `PERMISSION_DENIED` |
| 11 | Audit Log Tampering | `/organizations/orgA/activities/act1` | Member attempts `update` or `delete` on activity audit log | `PERMISSION_DENIED` |
| 12 | Private Chat Snooping | `/organizations/orgA/chatSessions/otherSession` | Org A colleague attempts `get` or `list` on another member's chat | `PERMISSION_DENIED` |
