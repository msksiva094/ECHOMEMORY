import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  Brain,
  Building2,
  ChevronDown,
  FileText,
  FolderKanban,
  GitBranch,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { NavModuleId } from '../types/models';

interface NavGroup {
  label: string;
  items: {
    id: NavModuleId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'assistant', label: 'AI Assistant', icon: Bot },
      { id: 'search', label: 'Global Search', icon: Search },
      { id: 'graph', label: 'Knowledge Graph', icon: Network },
    ],
  },
  {
    label: 'Knowledge Base',
    items: [
      { id: 'memory', label: 'Org Memory', icon: Brain },
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'decisions', label: 'Decisions', icon: GitBranch },
      { id: 'conflicts', label: 'Conflicts', icon: AlertTriangle },
      { id: 'projects', label: 'Projects', icon: FolderKanban },
    ],
  },
  {
    label: 'Governance',
    items: [
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'activity', label: 'Activity History', icon: History },
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'users', label: 'Users & Roles', icon: Users },
      { id: 'organization', label: 'Organization', icon: Building2 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const MODULE_TITLES: Record<NavModuleId, string> = {
  dashboard: 'Dashboard',
  assistant: 'AI Assistant',
  memory: 'Organizational Memory',
  documents: 'Document Management',
  decisions: 'Decision Management',
  conflicts: 'Conflict Detection',
  graph: 'Knowledge Graph',
  search: 'Global Search',
  projects: 'Projects',
  analytics: 'Analytics & API Health',
  notifications: 'Notifications',
  users: 'User Management',
  organization: 'Organization Management',
  settings: 'Settings',
  activity: 'Activity History',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    activeOrg,
    organizations,
    userProfile,
    currentRole,
    activeModule,
    setActiveModule,
    switchOrganization,
    conflicts,
    notifications,
    theme,
    toggleTheme,
    logout,
    toasts,
    dismissToast,
  } = useApp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);

  const openConflictsCount = conflicts.filter((c) => c.status === 'open' || c.status === 'investigating').length;
  const unreadNotifsCount = notifications.filter((n) => !n.read).length;

  const handleSelectNav = (id: NavModuleId) => {
    setActiveModule(id);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand + Org Switcher */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-display font-bold text-white text-xs shrink-0">
              EM
            </div>
            <span className="font-display font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              ECHOMEMORY
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setOrgMenuOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors text-left"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeOrg?.name ?? 'Workspace'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
                {currentRole} · {activeOrg?.industry ?? 'Enterprise'}
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {orgMenuOpen && (
            <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg py-1">
              {organizations.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => {
                    setOrgMenuOpen(false);
                    if (org.id !== activeOrg?.id) void switchOrganization(org.id);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between ${
                    org.id === activeOrg?.id
                      ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{org.name}</span>
                </button>
              ))}
              <div className="border-t border-slate-200 dark:border-slate-800 mt-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOrgMenuOpen(false);
                    handleSelectNav('organization');
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Manage or create organization
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                const count =
                  item.id === 'conflicts'
                    ? openConflictsCount
                    : item.id === 'notifications'
                      ? unreadNotifsCount
                      : 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-indigo-600 text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400 dark:text-slate-500'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {count > 0 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          active
                            ? 'text-indigo-100'
                            : item.id === 'conflicts'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-indigo-600 dark:text-indigo-400 font-semibold'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
              {userProfile?.displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {userProfile?.email}
            </div>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top Breadcrumb Bar */}
        <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 truncate max-w-[180px]">
                {activeOrg?.name}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {MODULE_TITLES[activeModule]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveModule('search')}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search knowledge</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModule('assistant')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Switch light or dark theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Live Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 sm:max-w-sm sm:w-full z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 rounded-lg border text-xs shadow-lg ${
                toast.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  : toast.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
            >
              <span className="leading-relaxed">{toast.text}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-current opacity-60 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
