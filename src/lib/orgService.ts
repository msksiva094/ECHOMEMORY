import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  toMillis,
  type CitationRef,
  Conflict,
  Decision,
  DecisionHistory,
  DocumentRecord,
  InviteCode,
  Memory,
  MemoryVersion,
  OrgMember,
  OrgRole,
  Organization,
  Project,
  SupportedModelId,
  ThemeMode,
  UserProfile,
} from '../types/models';

export function generateId(prefix: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `${prefix}_${suffix}`;
}

export function generateInviteCodeString(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 1) {
    raw += chars[bytes[i] % chars.length];
  }
  return `ECHO-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function slugify(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return clean.length >= 2 ? clean : `org-${Math.floor(1000 + Math.random() * 9000)}`;
}

function sanitizeTags(tags: string[]): string[] {
  return Array.from(
    new Set(
      tags
        .map((t) => t.trim().slice(0, 60))
        .filter(Boolean),
    ),
  ).slice(0, 10);
}

function sanitizeIdArray(ids: string[], max = 15): string[] {
  return Array.from(
    new Set(ids.filter((id) => typeof id === 'string' && /^[a-zA-Z0-9_\-]{1,128}$/.test(id))),
  ).slice(0, max);
}

// ==================== USER PROFILE ====================

export async function ensureUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const userRef = doc(db, 'users', params.uid);
  const path = `users/${params.uid}`;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const newProfile = {
      uid: params.uid,
      email: params.email.slice(0, 254),
      displayName: (params.displayName || params.email.split('@')[0] || 'User').slice(0, 120),
      jobTitle: '',
      department: '',
      activeOrgId: '',
      orgIds: [] as string[],
      theme: (document.documentElement.classList.contains('dark') ? 'dark' : 'light') as ThemeMode,
      defaultModel: 'gemini-4-hydrogen' as SupportedModelId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newProfile);
    const createdSnap = await getDoc(userRef);
    return createdSnap.data() as UserProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'jobTitle' | 'department' | 'activeOrgId' | 'orgIds' | 'theme' | 'defaultModel'>>,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) payload.displayName = updates.displayName.trim().slice(0, 120) || 'User';
    if (updates.jobTitle !== undefined) payload.jobTitle = updates.jobTitle.trim().slice(0, 120);
    if (updates.department !== undefined) payload.department = updates.department.trim().slice(0, 120);
    if (updates.activeOrgId !== undefined) payload.activeOrgId = updates.activeOrgId;
    if (updates.orgIds !== undefined) payload.orgIds = sanitizeIdArray(updates.orgIds, 25);
    if (updates.theme !== undefined) payload.theme = updates.theme;
    if (updates.defaultModel !== undefined) payload.defaultModel = updates.defaultModel;

    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ==================== ACTIVITY & NOTIFICATIONS ====================

export async function logActivity(params: {
  orgId: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: 'memory' | 'document' | 'decision' | 'conflict' | 'project' | 'member' | 'organization' | 'chat';
  entityId: string;
  entityTitle: string;
  details: string;
}): Promise<void> {
  const actId = generateId('act');
  const path = `organizations/${params.orgId}/activities/${actId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'activities', actId), {
      orgId: params.orgId,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 120) || 'Member',
      action: params.action.slice(0, 80),
      entityType: params.entityType,
      entityId: params.entityId,
      entityTitle: params.entityTitle.slice(0, 200),
      details: params.details.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Activity log write skipped:', err);
  }
}

export async function createNotification(params: {
  orgId: string;
  userId: string;
  type: 'conflict' | 'decision' | 'document' | 'memory' | 'member' | 'system';
  title: string;
  message: string;
  entityType: string;
  entityId: string;
}): Promise<void> {
  const notifId = generateId('ntf');
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'notifications', notifId), {
      orgId: params.orgId,
      userId: params.userId,
      type: params.type,
      title: params.title.slice(0, 200),
      message: params.message.slice(0, 1000),
      entityType: params.entityType.slice(0, 40),
      entityId: params.entityId,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification write skipped:', err);
  }
}

export async function markNotificationRead(orgId: string, notificationId: string): Promise<void> {
  const path = `organizations/${orgId}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteNotification(orgId: string, notificationId: string): Promise<void> {
  const path = `organizations/${orgId}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'notifications', notificationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== ORGANIZATIONS & INVITATIONS ====================

export async function createOrganization(params: {
  name: string;
  industry: string;
  description: string;
  user: UserProfile;
}): Promise<Organization> {
  const orgId = generateId('org');
  const slug = slugify(params.name);
  const path = `organizations/${orgId}`;

  try {
    const batch = writeBatch(db);
    const orgDoc = {
      id: orgId,
      name: params.name.trim().slice(0, 120),
      slug,
      description: params.description.trim().slice(0, 1000),
      industry: params.industry.trim().slice(0, 100) || 'Technology',
      ownerId: params.user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const memberDoc = {
      userId: params.user.uid,
      orgId,
      displayName: params.user.displayName.slice(0, 120),
      role: 'admin' as OrgRole,
      department: params.user.department.slice(0, 120) || 'Leadership',
      jobTitle: params.user.jobTitle.slice(0, 120) || 'Organization Admin',
      status: 'active' as const,
      inviteCode: '',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const nextOrgIds = sanitizeIdArray([...params.user.orgIds, orgId], 25);

    batch.set(doc(db, 'organizations', orgId), orgDoc);
    batch.set(doc(db, 'organizations', orgId, 'members', params.user.uid), memberDoc);
    batch.update(doc(db, 'users', params.user.uid), {
      activeOrgId: orgId,
      orgIds: nextOrgIds,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await logActivity({
      orgId,
      actorId: params.user.uid,
      actorName: params.user.displayName,
      action: 'created_organization',
      entityType: 'organization',
      entityId: orgId,
      entityTitle: orgDoc.name,
      details: `Initialized ECHOMEMORY workspace for ${orgDoc.name}.`,
    });

    const snap = await getDoc(doc(db, 'organizations', orgId));
    return snap.data() as Organization;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOrganization(
  orgId: string,
  updates: { name: string; industry: string; description: string },
  actor: { uid: string; name: string },
): Promise<void> {
  const path = `organizations/${orgId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      name: updates.name.trim().slice(0, 120),
      industry: updates.industry.trim().slice(0, 100),
      description: updates.description.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      orgId,
      actorId: actor.uid,
      actorName: actor.name,
      action: 'updated_organization',
      entityType: 'organization',
      entityId: orgId,
      entityTitle: updates.name.trim(),
      details: 'Updated organization profile metadata.',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createInviteCode(params: {
  orgId: string;
  orgName: string;
  role: OrgRole;
  label: string;
  actor: { uid: string; name: string };
}): Promise<InviteCode> {
  const code = generateInviteCodeString();
  const path = `inviteCodes/${code}`;
  try {
    const payload = {
      code,
      orgId: params.orgId,
      orgName: params.orgName.slice(0, 120),
      role: params.role,
      label: params.label.trim().slice(0, 160),
      status: 'pending' as const,
      createdBy: params.actor.uid,
      createdByName: params.actor.name.slice(0, 120),
      acceptedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'inviteCodes', code), payload);
    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'created_invite',
      entityType: 'member',
      entityId: code,
      entityTitle: `Invite (${params.role})`,
      details: `Generated invitation code for role ${params.role}${params.label ? ` (${params.label})` : ''}.`,
    });
    const snap = await getDoc(doc(db, 'inviteCodes', code));
    return snap.data() as InviteCode;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function revokeInviteCode(code: string): Promise<void> {
  const path = `inviteCodes/${code}`;
  try {
    await updateDoc(doc(db, 'inviteCodes', code), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listOrgInvites(orgId: string): Promise<InviteCode[]> {
  const path = 'inviteCodes';
  try {
    const q = query(collection(db, 'inviteCodes'), where('orgId', '==', orgId), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as InviteCode)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function joinOrganizationWithCode(params: {
  code: string;
  user: UserProfile;
}): Promise<string> {
  const cleanCode = params.code.trim().toUpperCase();
  if (!/^[a-zA-Z0-9_\-]{8,64}$/.test(cleanCode)) {
    throw new Error('Invalid invitation code format.');
  }

  const inviteRef = doc(db, 'inviteCodes', cleanCode);
  let inviteData: InviteCode;
  try {
    const snap = await getDoc(inviteRef);
    if (!snap.exists()) {
      throw new Error('Invitation code not found. Verify the code and try again.');
    }
    inviteData = snap.data() as InviteCode;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Invitation code')) throw err;
    handleFirestoreError(err, OperationType.GET, `inviteCodes/${cleanCode}`);
  }

  if (inviteData.status !== 'pending') {
    throw new Error(`This invitation code has already been ${inviteData.status}.`);
  }

  const orgId = inviteData.orgId;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgId, 'members', params.user.uid), {
      userId: params.user.uid,
      orgId,
      displayName: params.user.displayName.slice(0, 120),
      role: inviteData.role,
      department: params.user.department.slice(0, 120) || 'General',
      jobTitle: params.user.jobTitle.slice(0, 120) || 'Team Member',
      status: 'active',
      inviteCode: cleanCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(inviteRef, {
      status: 'accepted',
      acceptedBy: params.user.uid,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', params.user.uid), {
      activeOrgId: orgId,
      orgIds: sanitizeIdArray([...params.user.orgIds, orgId], 25),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    await logActivity({
      orgId,
      actorId: params.user.uid,
      actorName: params.user.displayName,
      action: 'joined_organization',
      entityType: 'member',
      entityId: params.user.uid,
      entityTitle: params.user.displayName,
      details: `Joined ${inviteData.orgName} as ${inviteData.role}.`,
    });

    return orgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `organizations/${orgId}/members/${params.user.uid}`);
  }
}

export async function updateMemberRoleOrStatus(params: {
  orgId: string;
  memberId: string;
  role: OrgRole;
  status: 'active' | 'suspended';
  department: string;
  jobTitle: string;
  actor: { uid: string; name: string };
  targetName: string;
}): Promise<void> {
  const path = `organizations/${params.orgId}/members/${params.memberId}`;
  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'members', params.memberId), {
      role: params.role,
      status: params.status,
      department: params.department.trim().slice(0, 120),
      jobTitle: params.jobTitle.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'updated_member',
      entityType: 'member',
      entityId: params.memberId,
      entityTitle: params.targetName,
      details: `Set role to ${params.role} and status to ${params.status}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateOwnOrgMemberProfile(params: {
  orgId: string;
  userId: string;
  displayName: string;
  department: string;
  jobTitle: string;
}): Promise<void> {
  const path = `organizations/${params.orgId}/members/${params.userId}`;
  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'members', params.userId), {
      displayName: params.displayName.trim().slice(0, 120) || 'Member',
      department: params.department.trim().slice(0, 120),
      jobTitle: params.jobTitle.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ==================== PROJECTS ====================

export async function createProject(params: {
  orgId: string;
  name: string;
  code: string;
  description: string;
  status: Project['status'];
  leadId: string;
  leadName: string;
  tags: string[];
  actor: { uid: string; name: string };
}): Promise<string> {
  const projectId = generateId('prj');
  const path = `organizations/${params.orgId}/projects/${projectId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'projects', projectId), {
      orgId: params.orgId,
      name: params.name.trim().slice(0, 140),
      code: params.code.trim().toUpperCase().slice(0, 24),
      description: params.description.trim().slice(0, 2000),
      status: params.status,
      leadId: params.leadId,
      leadName: params.leadName.slice(0, 120),
      tags: sanitizeTags(params.tags),
      createdBy: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'created_project',
      entityType: 'project',
      entityId: projectId,
      entityTitle: params.name.trim(),
      details: `Created project ${params.code.trim().toUpperCase()} (${params.status}).`,
    });
    return projectId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateProject(params: {
  orgId: string;
  projectId: string;
  name: string;
  code: string;
  description: string;
  status: Project['status'];
  leadId: string;
  leadName: string;
  tags: string[];
  actor: { uid: string; name: string };
}): Promise<void> {
  const path = `organizations/${params.orgId}/projects/${params.projectId}`;
  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'projects', params.projectId), {
      name: params.name.trim().slice(0, 140),
      code: params.code.trim().toUpperCase().slice(0, 24),
      description: params.description.trim().slice(0, 2000),
      status: params.status,
      leadId: params.leadId,
      leadName: params.leadName.slice(0, 120),
      tags: sanitizeTags(params.tags),
      updatedAt: serverTimestamp(),
    });
    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'updated_project',
      entityType: 'project',
      entityId: params.projectId,
      entityTitle: params.name.trim(),
      details: `Updated project status to ${params.status}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProject(orgId: string, projectId: string, name: string, actor: { uid: string; name: string }): Promise<void> {
  const path = `organizations/${orgId}/projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'projects', projectId));
    await logActivity({
      orgId,
      actorId: actor.uid,
      actorName: actor.name,
      action: 'deleted_project',
      entityType: 'project',
      entityId: projectId,
      entityTitle: name,
      details: `Deleted project ${name}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== MEMORIES & VERSIONS ====================

export async function createMemory(params: {
  orgId: string;
  title: string;
  content: string;
  summary: string;
  category: string;
  tags: string[];
  importance: number;
  projectId: string;
  sourceType: Memory['sourceType'];
  sourceRef: string;
  relatedMemoryIds: string[];
  relatedDocumentIds: string[];
  relatedDecisionIds: string[];
  embedding: number[];
  actor: { uid: string; name: string };
}): Promise<string> {
  const memoryId = generateId('mem');
  const verId = generateId('ver');
  const path = `organizations/${params.orgId}/memories/${memoryId}`;
  const cleanTitle = params.title.trim().slice(0, 200);
  const cleanContent = params.content.trim().slice(0, 25000);
  const cleanCat = params.category.trim().slice(0, 80) || 'General';
  const cleanImp = Math.min(5, Math.max(1, Math.round(params.importance)));

  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'memories', memoryId), {
      orgId: params.orgId,
      title: cleanTitle,
      content: cleanContent,
      summary: params.summary.trim().slice(0, 1000),
      category: cleanCat,
      tags: sanitizeTags(params.tags),
      importance: cleanImp,
      projectId: params.projectId || '',
      sourceType: params.sourceType,
      sourceRef: params.sourceRef.trim().slice(0, 240),
      relatedMemoryIds: sanitizeIdArray(params.relatedMemoryIds),
      relatedDocumentIds: sanitizeIdArray(params.relatedDocumentIds),
      relatedDecisionIds: sanitizeIdArray(params.relatedDecisionIds),
      embedding: params.embedding.slice(0, 256),
      version: 1,
      createdBy: params.actor.uid,
      createdByName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'organizations', params.orgId, 'memories', memoryId, 'versions', verId), {
      orgId: params.orgId,
      memoryId,
      version: 1,
      title: cleanTitle,
      content: cleanContent,
      category: cleanCat,
      importance: cleanImp,
      changeNote: 'Initial creation',
      editedBy: params.actor.uid,
      editedByName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'created_memory',
      entityType: 'memory',
      entityId: memoryId,
      entityTitle: cleanTitle,
      details: `Recorded memory in ${cleanCat} (Importance ${cleanImp}/5).`,
    });

    return memoryId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMemory(params: {
  orgId: string;
  memoryId: string;
  currentVersion: number;
  title: string;
  content: string;
  summary: string;
  category: string;
  tags: string[];
  importance: number;
  projectId: string;
  sourceType: Memory['sourceType'];
  sourceRef: string;
  relatedMemoryIds: string[];
  relatedDocumentIds: string[];
  relatedDecisionIds: string[];
  embedding: number[];
  changeNote: string;
  actor: { uid: string; name: string };
}): Promise<void> {
  const nextVersion = params.currentVersion + 1;
  const verId = generateId('ver');
  const path = `organizations/${params.orgId}/memories/${params.memoryId}`;
  const cleanTitle = params.title.trim().slice(0, 200);
  const cleanContent = params.content.trim().slice(0, 25000);
  const cleanCat = params.category.trim().slice(0, 80) || 'General';
  const cleanImp = Math.min(5, Math.max(1, Math.round(params.importance)));

  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'memories', params.memoryId), {
      title: cleanTitle,
      content: cleanContent,
      summary: params.summary.trim().slice(0, 1000),
      category: cleanCat,
      tags: sanitizeTags(params.tags),
      importance: cleanImp,
      projectId: params.projectId || '',
      sourceType: params.sourceType,
      sourceRef: params.sourceRef.trim().slice(0, 240),
      relatedMemoryIds: sanitizeIdArray(params.relatedMemoryIds),
      relatedDocumentIds: sanitizeIdArray(params.relatedDocumentIds),
      relatedDecisionIds: sanitizeIdArray(params.relatedDecisionIds),
      embedding: params.embedding.slice(0, 256),
      version: nextVersion,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'organizations', params.orgId, 'memories', params.memoryId, 'versions', verId), {
      orgId: params.orgId,
      memoryId: params.memoryId,
      version: nextVersion,
      title: cleanTitle,
      content: cleanContent,
      category: cleanCat,
      importance: cleanImp,
      changeNote: params.changeNote.trim().slice(0, 500) || `Updated to version ${nextVersion}`,
      editedBy: params.actor.uid,
      editedByName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'updated_memory',
      entityType: 'memory',
      entityId: params.memoryId,
      entityTitle: cleanTitle,
      details: `Updated memory to v${nextVersion}: ${params.changeNote || 'Content revised'}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listMemoryVersions(orgId: string, memoryId: string): Promise<MemoryVersion[]> {
  const path = `organizations/${orgId}/memories/${memoryId}/versions`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, 'memories', memoryId, 'versions'),
      where('orgId', '==', orgId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MemoryVersion, 'id'>) }))
      .sort((a, b) => b.version - a.version);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteMemory(orgId: string, memoryId: string, title: string, actor: { uid: string; name: string }): Promise<void> {
  const path = `organizations/${orgId}/memories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'memories', memoryId));
    await logActivity({
      orgId,
      actorId: actor.uid,
      actorName: actor.name,
      action: 'deleted_memory',
      entityType: 'memory',
      entityId: memoryId,
      entityTitle: title,
      details: `Removed memory "${title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== DOCUMENTS ====================

export async function createDocumentRecord(params: {
  orgId: string;
  title: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt';
  fileSize: number;
  category: string;
  projectId: string;
  tags: string[];
  status: 'processing' | 'indexed' | 'error';
  extractedText: string;
  summary: string;
  chunkCount: number;
  wordCount: number;
  errorMessage: string;
  embedding: number[];
  actor: { uid: string; name: string };
}): Promise<string> {
  const docId = generateId('doc');
  const path = `organizations/${params.orgId}/documents/${docId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'documents', docId), {
      orgId: params.orgId,
      title: params.title.trim().slice(0, 200),
      fileName: params.fileName.trim().slice(0, 255),
      fileType: params.fileType,
      fileSize: Math.max(0, Math.round(params.fileSize)),
      category: params.category.trim().slice(0, 80) || 'General',
      projectId: params.projectId || '',
      tags: sanitizeTags(params.tags),
      status: params.status,
      extractedText: params.extractedText.slice(0, 120000),
      summary: params.summary.slice(0, 2000),
      chunkCount: Math.max(0, Math.round(params.chunkCount)),
      wordCount: Math.max(0, Math.round(params.wordCount)),
      errorMessage: params.errorMessage.slice(0, 500),
      embedding: params.embedding.slice(0, 256),
      uploadedBy: params.actor.uid,
      uploadedByName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'uploaded_document',
      entityType: 'document',
      entityId: docId,
      entityTitle: params.title.trim(),
      details: `Uploaded ${params.fileType.toUpperCase()} document (${params.wordCount.toLocaleString()} words, status: ${params.status}).`,
    });

    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDocumentIndexing(params: {
  orgId: string;
  documentId: string;
  status: 'processing' | 'indexed' | 'error';
  extractedText: string;
  summary: string;
  chunkCount: number;
  wordCount: number;
  errorMessage: string;
  embedding: number[];
}): Promise<void> {
  const path = `organizations/${params.orgId}/documents/${params.documentId}`;
  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'documents', params.documentId), {
      status: params.status,
      extractedText: params.extractedText.slice(0, 120000),
      summary: params.summary.slice(0, 2000),
      chunkCount: Math.max(0, Math.round(params.chunkCount)),
      wordCount: Math.max(0, Math.round(params.wordCount)),
      errorMessage: params.errorMessage.slice(0, 500),
      embedding: params.embedding.slice(0, 256),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateDocumentMetadata(params: {
  orgId: string;
  documentId: string;
  title: string;
  category: string;
  projectId: string;
  tags: string[];
}): Promise<void> {
  const path = `organizations/${params.orgId}/documents/${params.documentId}`;
  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'documents', params.documentId), {
      title: params.title.trim().slice(0, 200),
      category: params.category.trim().slice(0, 80) || 'General',
      projectId: params.projectId || '',
      tags: sanitizeTags(params.tags),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDocumentRecord(
  orgId: string,
  documentId: string,
  title: string,
  actor: { uid: string; name: string },
): Promise<void> {
  const path = `organizations/${orgId}/documents/${documentId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'documents', documentId));
    await logActivity({
      orgId,
      actorId: actor.uid,
      actorName: actor.name,
      action: 'deleted_document',
      entityType: 'document',
      entityId: documentId,
      entityTitle: title,
      details: `Deleted document "${title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== DECISIONS & HISTORY ====================

export async function createDecision(params: {
  orgId: string;
  title: string;
  context: string;
  decision: string;
  rationale: string;
  consequences: string;
  status: Decision['status'];
  impact: Decision['impact'];
  ownerId: string;
  ownerName: string;
  projectId: string;
  relatedDocumentIds: string[];
  relatedMemoryIds: string[];
  tags: string[];
  embedding: number[];
  actor: { uid: string; name: string };
}): Promise<string> {
  const decId = generateId('dec');
  const histId = generateId('hst');
  const path = `organizations/${params.orgId}/decisions/${decId}`;

  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'decisions', decId), {
      orgId: params.orgId,
      title: params.title.trim().slice(0, 200),
      context: params.context.trim().slice(0, 10000),
      decision: params.decision.trim().slice(0, 10000),
      rationale: params.rationale.trim().slice(0, 10000),
      consequences: params.consequences.trim().slice(0, 5000),
      status: params.status,
      impact: params.impact,
      ownerId: params.ownerId,
      ownerName: params.ownerName.slice(0, 120),
      projectId: params.projectId || '',
      relatedDocumentIds: sanitizeIdArray(params.relatedDocumentIds),
      relatedMemoryIds: sanitizeIdArray(params.relatedMemoryIds),
      aiAnalysis: '',
      tags: sanitizeTags(params.tags),
      embedding: params.embedding.slice(0, 256),
      createdBy: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'organizations', params.orgId, 'decisions', decId, 'history', histId), {
      orgId: params.orgId,
      decisionId: decId,
      action: 'created',
      previousStatus: '',
      newStatus: params.status,
      note: `Decision logged with ${params.impact} impact.`,
      actorId: params.actor.uid,
      actorName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'created_decision',
      entityType: 'decision',
      entityId: decId,
      entityTitle: params.title.trim(),
      details: `Logged decision (${params.status}, ${params.impact} impact).`,
    });

    if (params.ownerId !== params.actor.uid) {
      await createNotification({
        orgId: params.orgId,
        userId: params.ownerId,
        type: 'decision',
        title: 'Assigned Decision Ownership',
        message: `${params.actor.name} assigned you as owner of "${params.title.trim()}".`,
        entityType: 'decision',
        entityId: decId,
      });
    }

    return decId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateDecision(params: {
  orgId: string;
  decisionId: string;
  previousStatus: Decision['status'];
  title: string;
  context: string;
  decision: string;
  rationale: string;
  consequences: string;
  status: Decision['status'];
  impact: Decision['impact'];
  ownerId: string;
  ownerName: string;
  projectId: string;
  relatedDocumentIds: string[];
  relatedMemoryIds: string[];
  aiAnalysis: string;
  tags: string[];
  embedding: number[];
  changeNote: string;
  actor: { uid: string; name: string };
}): Promise<void> {
  const histId = generateId('hst');
  const path = `organizations/${params.orgId}/decisions/${params.decisionId}`;

  try {
    await updateDoc(doc(db, 'organizations', params.orgId, 'decisions', params.decisionId), {
      title: params.title.trim().slice(0, 200),
      context: params.context.trim().slice(0, 10000),
      decision: params.decision.trim().slice(0, 10000),
      rationale: params.rationale.trim().slice(0, 10000),
      consequences: params.consequences.trim().slice(0, 5000),
      status: params.status,
      impact: params.impact,
      ownerId: params.ownerId,
      ownerName: params.ownerName.slice(0, 120),
      projectId: params.projectId || '',
      relatedDocumentIds: sanitizeIdArray(params.relatedDocumentIds),
      relatedMemoryIds: sanitizeIdArray(params.relatedMemoryIds),
      aiAnalysis: params.aiAnalysis.slice(0, 10000),
      tags: sanitizeTags(params.tags),
      embedding: params.embedding.slice(0, 256),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'organizations', params.orgId, 'decisions', params.decisionId, 'history', histId), {
      orgId: params.orgId,
      decisionId: params.decisionId,
      action: params.previousStatus !== params.status ? 'status_changed' : 'updated',
      previousStatus: params.previousStatus,
      newStatus: params.status,
      note: params.changeNote.trim().slice(0, 1000) || `Status set to ${params.status}.`,
      actorId: params.actor.uid,
      actorName: params.actor.name.slice(0, 120),
      createdAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'updated_decision',
      entityType: 'decision',
      entityId: params.decisionId,
      entityTitle: params.title.trim(),
      details: `Updated decision (${params.previousStatus} -> ${params.status}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveDecisionAnalysis(orgId: string, decisionId: string, aiAnalysis: string): Promise<void> {
  const path = `organizations/${orgId}/decisions/${decisionId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'decisions', decisionId), {
      aiAnalysis: aiAnalysis.slice(0, 10000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listDecisionHistory(orgId: string, decisionId: string): Promise<DecisionHistory[]> {
  const path = `organizations/${orgId}/decisions/${decisionId}/history`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, 'decisions', decisionId, 'history'),
      where('orgId', '==', orgId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DecisionHistory, 'id'>) }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteDecision(orgId: string, decisionId: string, title: string, actor: { uid: string; name: string }): Promise<void> {
  const path = `organizations/${orgId}/decisions/${decisionId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'decisions', decisionId));
    await logActivity({
      orgId,
      actorId: actor.uid,
      actorName: actor.name,
      action: 'deleted_decision',
      entityType: 'decision',
      entityId: decisionId,
      entityTitle: title,
      details: `Deleted decision "${title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CONFLICTS ====================

export async function createConflict(params: {
  orgId: string;
  title: string;
  description: string;
  severity: Conflict['severity'];
  sourceAType: Conflict['sourceAType'];
  sourceAId: string;
  sourceATitle: string;
  statementA: string;
  sourceATimestamp: string;
  sourceBType: Conflict['sourceBType'];
  sourceBId: string;
  sourceBTitle: string;
  statementB: string;
  sourceBTimestamp: string;
  aiExplanation: string;
  actor: { uid: string; name: string };
}): Promise<string> {
  const conflictId = generateId('cnf');
  const path = `organizations/${params.orgId}/conflicts/${conflictId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'conflicts', conflictId), {
      orgId: params.orgId,
      title: params.title.trim().slice(0, 200),
      description: params.description.trim().slice(0, 3000),
      severity: params.severity,
      status: 'open',
      sourceAType: params.sourceAType,
      sourceAId: params.sourceAId,
      sourceATitle: params.sourceATitle.slice(0, 200),
      statementA: params.statementA.slice(0, 2000),
      sourceATimestamp: params.sourceATimestamp.slice(0, 64),
      sourceBType: params.sourceBType,
      sourceBId: params.sourceBId,
      sourceBTitle: params.sourceBTitle.slice(0, 200),
      statementB: params.statementB.slice(0, 2000),
      sourceBTimestamp: params.sourceBTimestamp.slice(0, 64),
      aiExplanation: params.aiExplanation.slice(0, 3000),
      resolutionNote: '',
      resolvedBy: '',
      resolvedByName: '',
      resolvedAt: null,
      createdBy: params.actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: 'detected_conflict',
      entityType: 'conflict',
      entityId: conflictId,
      entityTitle: params.title.trim(),
      details: `Flagged ${params.severity} conflict between "${params.sourceATitle}" and "${params.sourceBTitle}".`,
    });

    await createNotification({
      orgId: params.orgId,
      userId: params.actor.uid,
      type: 'conflict',
      title: `Conflict Detected (${params.severity})`,
      message: `${params.title.trim()} — between ${params.sourceATitle} and ${params.sourceBTitle}.`,
      entityType: 'conflict',
      entityId: conflictId,
    });

    return conflictId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateConflictStatus(params: {
  orgId: string;
  conflictId: string;
  title: string;
  status: Conflict['status'];
  resolutionNote: string;
  actor: { uid: string; name: string };
}): Promise<void> {
  const path = `organizations/${params.orgId}/conflicts/${params.conflictId}`;
  try {
    if (params.status === 'resolved' || params.status === 'dismissed') {
      await updateDoc(doc(db, 'organizations', params.orgId, 'conflicts', params.conflictId), {
        status: params.status,
        resolutionNote: params.resolutionNote.trim().slice(0, 3000),
        resolvedBy: params.actor.uid,
        resolvedByName: params.actor.name.slice(0, 120),
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (params.status === 'investigating') {
      await updateDoc(doc(db, 'organizations', params.orgId, 'conflicts', params.conflictId), {
        status: 'investigating',
        resolutionNote: params.resolutionNote.trim().slice(0, 3000),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Reopening requires manager/admin per rules
      await updateDoc(doc(db, 'organizations', params.orgId, 'conflicts', params.conflictId), {
        status: 'open',
        resolutionNote: params.resolutionNote.trim().slice(0, 3000),
        resolvedBy: '',
        resolvedByName: '',
        resolvedAt: null,
        updatedAt: serverTimestamp(),
      });
    }

    await logActivity({
      orgId: params.orgId,
      actorId: params.actor.uid,
      actorName: params.actor.name,
      action: `conflict_${params.status}`,
      entityType: 'conflict',
      entityId: params.conflictId,
      entityTitle: params.title,
      details: `Marked conflict as ${params.status}${params.resolutionNote ? `: ${params.resolutionNote.slice(0, 160)}` : ''}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteConflict(orgId: string, conflictId: string): Promise<void> {
  const path = `organizations/${orgId}/conflicts/${conflictId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'conflicts', conflictId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ==================== CHAT SESSIONS & MESSAGES ====================

export async function createChatSession(params: {
  orgId: string;
  userId: string;
  title: string;
  model: SupportedModelId;
}): Promise<string> {
  const sessionId = generateId('cht');
  const path = `organizations/${params.orgId}/chatSessions/${sessionId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'chatSessions', sessionId), {
      orgId: params.orgId,
      userId: params.userId,
      title: params.title.trim().slice(0, 200) || 'New Conversation',
      model: params.model,
      messageCount: 0,
      lastMessagePreview: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return sessionId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateChatSessionMeta(params: {
  orgId: string;
  sessionId: string;
  title?: string;
  model?: SupportedModelId;
  messageCount: number;
  lastMessagePreview: string;
}): Promise<void> {
  const path = `organizations/${params.orgId}/chatSessions/${params.sessionId}`;
  try {
    const payload: Record<string, unknown> = {
      messageCount: params.messageCount,
      lastMessagePreview: params.lastMessagePreview.slice(0, 300),
      updatedAt: serverTimestamp(),
    };
    if (params.title) payload.title = params.title.trim().slice(0, 200);
    if (params.model) payload.model = params.model;
    await updateDoc(doc(db, 'organizations', params.orgId, 'chatSessions', params.sessionId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addChatMessage(params: {
  orgId: string;
  sessionId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  citations: CitationRef[];
}): Promise<string> {
  const messageId = generateId('msg');
  const path = `organizations/${params.orgId}/chatSessions/${params.sessionId}/messages/${messageId}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'chatSessions', params.sessionId, 'messages', messageId), {
      orgId: params.orgId,
      sessionId: params.sessionId,
      userId: params.userId,
      role: params.role,
      content: params.content.slice(0, 40000),
      model: params.model.slice(0, 80),
      citations: params.citations.slice(0, 20),
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteChatMessage(orgId: string, sessionId: string, messageId: string): Promise<void> {
  const path = `organizations/${orgId}/chatSessions/${sessionId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'chatSessions', sessionId, 'messages', messageId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteChatSession(orgId: string, sessionId: string): Promise<void> {
  const path = `organizations/${orgId}/chatSessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'chatSessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
