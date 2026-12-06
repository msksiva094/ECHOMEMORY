import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, parseFriendlyError } from '../lib/firebase';
import { ensureUserProfile, updateUserProfile } from '../lib/orgService';
import {
  toMillis,
  type ActivityLog,
  Conflict,
  Decision,
  DocumentRecord,
  Memory,
  NavModuleId,
  NotificationItem,
  OrgMember,
  OrgRole,
  Organization,
  Project,
  SupportedModelId,
  ThemeMode,
  UserProfile,
} from '../types/models';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AppContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  emailVerified: boolean;
  userProfile: UserProfile | null;
  organizations: Organization[];
  activeOrg: Organization | null;
  currentMember: OrgMember | null;
  currentRole: OrgRole;
  members: OrgMember[];
  projects: Project[];
  memories: Memory[];
  documents: DocumentRecord[];
  decisions: Decision[];
  conflicts: Conflict[];
  notifications: NotificationItem[];
  activities: ActivityLog[];
  dataLoading: boolean;
  activeModule: NavModuleId;
  focusedEntityId: string | null;
  theme: ThemeMode;
  selectedModel: SupportedModelId;
  toasts: ToastMessage[];
  setActiveModule: (module: NavModuleId) => void;
  navigateToEntity: (module: NavModuleId, entityId?: string | null) => void;
  clearFocusedEntity: () => void;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setSelectedModel: (model: SupportedModelId) => void;
  switchOrganization: (orgId: string) => Promise<void>;
  refreshUserAndOrgs: () => Promise<void>;
  logout: () => Promise<void>;
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [activeModule, setActiveModuleState] = useState<NavModuleId>('dashboard');
  const [focusedEntityId, setFocusedEntityId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );
  const [selectedModel, setSelectedModelState] = useState<SupportedModelId>('gemini-4-hydrogen');

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    if (mode === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('echomemory_theme', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      applyTheme(mode);
      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        void updateUserProfile(firebaseUser.uid, { theme: mode }).catch(() => {});
      }
    },
    [applyTheme, firebaseUser],
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  const setSelectedModel = useCallback(
    (model: SupportedModelId) => {
      setSelectedModelState(model);
      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        void updateUserProfile(firebaseUser.uid, { defaultModel: model }).catch(() => {});
      }
    },
    [firebaseUser],
  );

  const loadOrganizations = useCallback(async (orgIds: string[], preferredOrgId: string) => {
    if (!orgIds || orgIds.length === 0) {
      setOrganizations([]);
      setActiveOrgId('');
      return;
    }

    const loaded: Organization[] = [];
    for (const id of orgIds.slice(0, 25)) {
      try {
        const snap = await getDoc(doc(db, 'organizations', id));
        if (snap.exists()) {
          loaded.push(snap.data() as Organization);
        }
      } catch {
        // Skip orgs where membership was revoked
      }
    }

    setOrganizations(loaded);
    if (loaded.length === 0) {
      setActiveOrgId('');
      return;
    }

    const validActive = loaded.find((o) => o.id === preferredOrgId)?.id ?? loaded[0].id;
    setActiveOrgId(validActive);
  }, []);

  const refreshUserAndOrgs = useCallback(async () => {
    const user = auth.currentUser;
    setEmailVerified(Boolean(user?.emailVerified));
    if (!user || !user.emailVerified) {
      setUserProfile(null);
      setOrganizations([]);
      setActiveOrgId('');
      return;
    }
    try {
      const profile = await ensureUserProfile({
        uid: user.uid,
        email: user.email ?? '',
        displayName: user.displayName ?? user.email?.split('@')[0] ?? 'User',
      });
      setUserProfile(profile);
      if (profile.theme === 'dark' || profile.theme === 'light') {
        applyTheme(profile.theme);
      }
      if (profile.defaultModel === 'gemini-4-hydrogen' || profile.defaultModel === 'gemini-3.1-flash-lite') {
        setSelectedModelState(profile.defaultModel);
      }
      await loadOrganizations(profile.orgIds ?? [], profile.activeOrgId ?? '');
    } catch (err) {
      pushToast('error', parseFriendlyError(err));
    }
  }, [applyTheme, loadOrganizations, pushToast]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setEmailVerified(Boolean(user?.emailVerified));
      if (!user) {
        setUserProfile(null);
        setOrganizations([]);
        setActiveOrgId('');
        setMembers([]);
        setProjects([]);
        setMemories([]);
        setDocuments([]);
        setDecisions([]);
        setConflicts([]);
        setNotifications([]);
        setActivities([]);
        setAuthReady(true);
        return;
      }

      if (user.emailVerified) {
        try {
          const profile = await ensureUserProfile({
            uid: user.uid,
            email: user.email ?? '',
            displayName: user.displayName ?? user.email?.split('@')[0] ?? 'User',
          });
          setUserProfile(profile);
          if (profile.theme === 'dark' || profile.theme === 'light') {
            applyTheme(profile.theme);
          }
          if (profile.defaultModel === 'gemini-4-hydrogen' || profile.defaultModel === 'gemini-3.1-flash-lite') {
            setSelectedModelState(profile.defaultModel);
          }
          await loadOrganizations(profile.orgIds ?? [], profile.activeOrgId ?? '');
        } catch (err) {
          pushToast('error', parseFriendlyError(err));
        }
      }
      setAuthReady(true);
    });

    return unsubscribe;
  }, [applyTheme, loadOrganizations, pushToast]);

  // Real-time Firestore subscriptions strictly scoped to activeOrgId
  const uid = firebaseUser?.uid ?? '';

  useEffect(() => {
    if (!authReady || !uid || !emailVerified || !activeOrgId) {
      setMembers([]);
      setProjects([]);
      setMemories([]);
      setDocuments([]);
      setDecisions([]);
      setConflicts([]);
      setNotifications([]);
      setActivities([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubs: (() => void)[] = [];

    const onErr = (path: string) => (err: Error) => {
      console.error(`Subscription error on ${path}:`, err);
      pushToast('error', parseFriendlyError(err));
    };

    // 1. Organization Members
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'members'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setMembers(snap.docs.map((d) => d.data() as OrgMember));
        },
        onErr(`organizations/${activeOrgId}/members`),
      ),
    );

    // 2. Projects
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'projects'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setProjects(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Project, 'id'>) }))
              .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/projects`),
      ),
    );

    // 3. Organizational Memories
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'memories'),
          where('orgId', '==', activeOrgId),
          limit(150),
        ),
        (snap) => {
          setMemories(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Memory, 'id'>) }))
              .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
          );
          setDataLoading(false);
        },
        (err) => {
          setDataLoading(false);
          try {
            handleFirestoreError(err, OperationType.LIST, `organizations/${activeOrgId}/memories`);
          } catch (wrapped) {
            pushToast('error', parseFriendlyError(wrapped));
          }
        },
      ),
    );

    // 4. Documents
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'documents'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setDocuments(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<DocumentRecord, 'id'>) }))
              .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/documents`),
      ),
    );

    // 5. Decisions
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'decisions'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setDecisions(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Decision, 'id'>) }))
              .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/decisions`),
      ),
    );

    // 6. Conflicts
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'conflicts'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setConflicts(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Conflict, 'id'>) }))
              .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/conflicts`),
      ),
    );

    // 7. User-Scoped Notifications
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'notifications'),
          where('orgId', '==', activeOrgId),
          where('userId', '==', uid),
          limit(50),
        ),
        (snap) => {
          setNotifications(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/notifications`),
      ),
    );

    // 8. Activity Audit Log
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'organizations', activeOrgId, 'activities'),
          where('orgId', '==', activeOrgId),
          limit(100),
        ),
        (snap) => {
          setActivities(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }))
              .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt)),
          );
        },
        onErr(`organizations/${activeOrgId}/activities`),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, emailVerified, activeOrgId, pushToast]);

  const switchOrganization = useCallback(
    async (orgId: string) => {
      setActiveOrgId(orgId);
      setFocusedEntityId(null);
      if (firebaseUser?.uid) {
        try {
          await updateUserProfile(firebaseUser.uid, { activeOrgId: orgId });
          setUserProfile((prev) => (prev ? { ...prev, activeOrgId: orgId } : prev));
        } catch (err) {
          pushToast('error', parseFriendlyError(err));
        }
      }
    },
    [firebaseUser, pushToast],
  );

  const setActiveModule = useCallback((mod: NavModuleId) => {
    setActiveModuleState(mod);
    setFocusedEntityId(null);
  }, []);

  const navigateToEntity = useCallback((mod: NavModuleId, entityId?: string | null) => {
    setActiveModuleState(mod);
    setFocusedEntityId(entityId ?? null);
  }, []);

  const clearFocusedEntity = useCallback(() => setFocusedEntityId(null), []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setActiveModuleState('dashboard');
    setFocusedEntityId(null);
  }, []);

  const activeOrg = useMemo(
    () => organizations.find((o) => o.id === activeOrgId) ?? null,
    [organizations, activeOrgId],
  );

  const currentMember = useMemo(
    () => members.find((m) => m.userId === uid) ?? null,
    [members, uid],
  );

  const currentRole: OrgRole = currentMember?.role ?? 'member';

  const value: AppContextValue = {
    authReady,
    firebaseUser,
    emailVerified,
    userProfile,
    organizations,
    activeOrg,
    currentMember,
    currentRole,
    members,
    projects,
    memories,
    documents,
    decisions,
    conflicts,
    notifications,
    activities,
    dataLoading,
    activeModule,
    focusedEntityId,
    theme,
    selectedModel,
    toasts,
    setActiveModule,
    navigateToEntity,
    clearFocusedEntity,
    setTheme,
    toggleTheme,
    setSelectedModel,
    switchOrganization,
    refreshUserAndOrgs,
    logout,
    pushToast,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
