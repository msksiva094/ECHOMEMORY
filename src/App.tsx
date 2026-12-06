import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen, EmailVerificationGate } from './components/AuthScreen';
import { OrgOnboarding } from './components/OrgOnboarding';
import { AppShell } from './components/AppShell';
import { DashboardView } from './modules/DashboardView';
import { AssistantView } from './modules/AssistantView';
import { MemoryView } from './modules/MemoryView';
import { DocumentsView } from './modules/DocumentsView';
import { DecisionsView } from './modules/DecisionsView';
import { ConflictsView } from './modules/ConflictsView';
import { KnowledgeGraphView } from './modules/KnowledgeGraphView';
import { GlobalSearchView } from './modules/GlobalSearchView';
import { ProjectsView } from './modules/ProjectsView';
import { AnalyticsView } from './modules/AnalyticsView';
import { NotificationsView } from './modules/NotificationsView';
import { UsersView } from './modules/UsersView';
import { OrganizationView } from './modules/OrganizationView';
import { SettingsView } from './modules/SettingsView';
import { ActivityHistoryView } from './modules/ActivityHistoryView';

function WorkspaceRouter() {
  const { authReady, firebaseUser, emailVerified, activeOrg, activeModule } = useApp();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white font-display font-bold text-sm flex items-center justify-center mx-auto">
            EM
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Initializing ECHOMEMORY workspace...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (!emailVerified) {
    return <EmailVerificationGate user={firebaseUser} />;
  }

  if (!activeOrg) {
    return <OrgOnboarding />;
  }

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView />;
      case 'assistant':
        return <AssistantView />;
      case 'memory':
        return <MemoryView />;
      case 'documents':
        return <DocumentsView />;
      case 'decisions':
        return <DecisionsView />;
      case 'conflicts':
        return <ConflictsView />;
      case 'graph':
        return <KnowledgeGraphView />;
      case 'search':
        return <GlobalSearchView />;
      case 'projects':
        return <ProjectsView />;
      case 'analytics':
        return <AnalyticsView />;
      case 'notifications':
        return <NotificationsView />;
      case 'users':
        return <UsersView />;
      case 'organization':
        return <OrganizationView />;
      case 'settings':
        return <SettingsView />;
      case 'activity':
        return <ActivityHistoryView />;
      default:
        return <DashboardView />;
    }
  };

  return <AppShell>{renderModule()}</AppShell>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <WorkspaceRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
