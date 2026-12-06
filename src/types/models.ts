import type { Timestamp } from 'firebase/firestore';

export type OrgRole = 'admin' | 'manager' | 'member';
export type ThemeMode = 'light' | 'dark';
export type SupportedModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export type NavModuleId =
  | 'dashboard'
  | 'assistant'
  | 'memory'
  | 'documents'
  | 'decisions'
  | 'conflicts'
  | 'graph'
  | 'search'
  | 'projects'
  | 'analytics'
  | 'notifications'
  | 'users'
  | 'organization'
  | 'settings'
  | 'activity';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  jobTitle: string;
  department: string;
  activeOrgId: string;
  orgIds: string[];
  theme: ThemeMode;
  defaultModel: SupportedModelId;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  description: string;
  industry: string;
  ownerId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface OrgMember {
  userId: string;
  orgId: string;
  displayName: string;
  role: OrgRole;
  department: string;
  jobTitle: string;
  status: 'active' | 'suspended';
  inviteCode: string;
  joinedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface InviteCode {
  code: string;
  orgId: string;
  orgName: string;
  role: OrgRole;
  label: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdBy: string;
  createdByName: string;
  acceptedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Project {
  id: string;
  orgId: string;
  name: string;
  code: string;
  description: string;
  status: 'active' | 'planning' | 'on_hold' | 'completed' | 'archived';
  leadId: string;
  leadName: string;
  tags: string[];
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Memory {
  id: string;
  orgId: string;
  title: string;
  content: string;
  summary: string;
  category: string;
  tags: string[];
  importance: number;
  projectId: string;
  sourceType: 'manual' | 'document' | 'decision' | 'meeting' | 'ai_extracted';
  sourceRef: string;
  relatedMemoryIds: string[];
  relatedDocumentIds: string[];
  relatedDecisionIds: string[];
  embedding: number[];
  version: number;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface MemoryVersion {
  id: string;
  orgId: string;
  memoryId: string;
  version: number;
  title: string;
  content: string;
  category: string;
  importance: number;
  changeNote: string;
  editedBy: string;
  editedByName: string;
  createdAt: Timestamp | null;
}

export interface DocumentRecord {
  id: string;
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
  uploadedBy: string;
  uploadedByName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Decision {
  id: string;
  orgId: string;
  title: string;
  context: string;
  decision: string;
  rationale: string;
  consequences: string;
  status: 'proposed' | 'under_review' | 'approved' | 'superseded' | 'rejected';
  impact: 'low' | 'medium' | 'high' | 'critical';
  ownerId: string;
  ownerName: string;
  projectId: string;
  relatedDocumentIds: string[];
  relatedMemoryIds: string[];
  aiAnalysis: string;
  tags: string[];
  embedding: number[];
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DecisionHistory {
  id: string;
  orgId: string;
  decisionId: string;
  action: string;
  previousStatus: string;
  newStatus: string;
  note: string;
  actorId: string;
  actorName: string;
  createdAt: Timestamp | null;
}

export interface Conflict {
  id: string;
  orgId: string;
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  sourceAType: 'memory' | 'document' | 'decision';
  sourceAId: string;
  sourceATitle: string;
  statementA: string;
  sourceATimestamp: string;
  sourceBType: 'memory' | 'document' | 'decision';
  sourceBId: string;
  sourceBTitle: string;
  statementB: string;
  sourceBTimestamp: string;
  aiExplanation: string;
  resolutionNote: string;
  resolvedBy: string;
  resolvedByName: string;
  resolvedAt: Timestamp | null;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CitationRef {
  type: 'memory' | 'document' | 'decision' | 'project';
  id: string;
  title: string;
}

export interface ChatSession {
  id: string;
  orgId: string;
  userId: string;
  title: string;
  model: SupportedModelId;
  messageCount: number;
  lastMessagePreview: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  orgId: string;
  sessionId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  citations: CitationRef[];
  createdAt: Timestamp | null;
}

export interface NotificationItem {
  id: string;
  orgId: string;
  userId: string;
  type: 'conflict' | 'decision' | 'document' | 'memory' | 'member' | 'system';
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  read: boolean;
  createdAt: Timestamp | null;
}

export interface ActivityLog {
  id: string;
  orgId: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: 'memory' | 'document' | 'decision' | 'conflict' | 'project' | 'member' | 'organization' | 'chat';
  entityId: string;
  entityTitle: string;
  details: string;
  createdAt: Timestamp | null;
}

export interface GeminiMetricsResponse {
  startedAt: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitedCount: number;
  duplicateBlockedCount: number;
  retriesPerformed: number;
  quotaExhaustedCount: number;
  averageLatencyMs: number;
  apiKeyConfigured: boolean;
  embeddingModel: string;
  supportedModels: { id: SupportedModelId; label: string; description: string; default: boolean }[];
  byModel: Record<string, { requests: number; successes: number; failures: number; avgLatencyMs: number }>;
  recentErrors: { timestamp: string; code: string; model: string; message: string }[];
}

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Just now';
  try {
    const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(String(ts));
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Unknown';
  }
}

export function formatDateTime(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Just now';
  try {
    const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(String(ts));
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Unknown';
  }
}

export function toIsoString(ts: Timestamp | null | undefined): string {
  if (!ts) return new Date().toISOString();
  try {
    return typeof ts.toDate === 'function' ? ts.toDate().toISOString() : new Date().toISOString();
  } catch {
    return new Date().toISOString();
  }
}

export function toMillis(ts: Timestamp | null | undefined): number {
  if (!ts) return Date.now();
  try {
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.toDate === 'function') return ts.toDate().getTime();
    const parsed = Date.parse(String(ts));
    return Number.isNaN(parsed) ? 0 : parsed;
  } catch {
    return 0;
  }
}
