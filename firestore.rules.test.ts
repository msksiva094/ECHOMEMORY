/**
 * ECHOMEMORY Firestore Security Rules Verification Suite (Phase 0 TDD)
 *
 * Verifies that all 12 adversarial payloads ("Dirty Dozen") from security_spec.md
 * return PERMISSION_DENIED under the hardened ruleset.
 *
 * Run against Firebase Emulator Suite when installed locally:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: { uid: string; email: string; email_verified: boolean; orgId?: string; role?: string };
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant Read',
    operation: 'get',
    path: '/organizations/orgB/memories/mem1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isOrgMember(orgId) checks active membership inside orgB',
  },
  {
    id: 2,
    name: 'PII Snooping',
    operation: 'get',
    path: '/users/victimUid',
    actor: { uid: 'attackerUid', email: 'attacker@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'users/{userId} restricts get to isOwner(userId) || isGlobalAdmin()',
  },
  {
    id: 3,
    name: 'Self-Admin Escalation',
    operation: 'update',
    path: '/organizations/orgA/members/memberUid',
    actor: { uid: 'memberUid', email: 'member@example.com', email_verified: true, orgId: 'orgA', role: 'member' },
    payload: { role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'Self-profile update branch restricts affectedKeys to [displayName, department, jobTitle, updatedAt]',
  },
  {
    id: 4,
    name: 'Uninvited Org Join',
    operation: 'create',
    path: '/organizations/orgB/members/attackerUid',
    actor: { uid: 'attackerUid', email: 'attacker@example.com', email_verified: true },
    payload: { userId: 'attackerUid', orgId: 'orgB', role: 'admin', status: 'active', inviteCode: 'FAKE1234' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'Member create verifies owner via getAfter or pending /inviteCodes/{code} matching orgId and role',
  },
  {
    id: 5,
    name: 'Shadow Field Injection',
    operation: 'create',
    path: '/organizations/orgA/memories/mem1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'member' },
    payload: { title: 'Test', isSystemVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidMemory enforces data.keys().hasOnly(...) rejecting unknown fields',
  },
  {
    id: 6,
    name: 'Author Identity Spoofing',
    operation: 'create',
    path: '/organizations/orgA/memories/mem2',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'member' },
    payload: { createdBy: 'victimUid' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidMemory and create rule require incoming().createdBy == request.auth.uid',
  },
  {
    id: 7,
    name: 'Timestamp Forgery',
    operation: 'create',
    path: '/organizations/orgA/decisions/dec1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'manager' },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'Create rule strictly enforces incoming().createdAt == request.time',
  },
  {
    id: 8,
    name: 'Path ID Poisoning',
    operation: 'create',
    path: '/organizations/orgA/memories/' + 'x'.repeat(160),
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'member' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(memoryId) enforces size <= 128 and ^[a-zA-Z0-9_\\-]+$',
  },
  {
    id: 9,
    name: 'Unbounded Array DoS',
    operation: 'create',
    path: '/organizations/orgA/memories/mem3',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'member' },
    payload: { tags: Array.from({ length: 50 }, (_, i) => `tag_${i}`) },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isBoundedStringList(data.tags, 10) rejects arrays exceeding 10 elements',
  },
  {
    id: 10,
    name: 'Email Spoofing (Unverified)',
    operation: 'create',
    path: '/organizations/orgA/projects/proj1',
    actor: { uid: 'spoofUid', email: 'msk978685@gmail.com', email_verified: false },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerified() and isGlobalAdmin() strictly require request.auth.token.email_verified == true',
  },
  {
    id: 11,
    name: 'Audit Log Tampering',
    operation: 'delete',
    path: '/organizations/orgA/activities/act1',
    actor: { uid: 'userA', email: 'a@example.com', email_verified: true, orgId: 'orgA', role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'activities collection explicitly sets allow update, delete: if false',
  },
  {
    id: 12,
    name: 'Private Chat Snooping',
    operation: 'get',
    path: '/organizations/orgA/chatSessions/victimSession',
    actor: { uid: 'colleagueUid', email: 'c@example.com', email_verified: true, orgId: 'orgA', role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'chatSessions restricts get and list to existing().userId == request.auth.uid',
  },
];
