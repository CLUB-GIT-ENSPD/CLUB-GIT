import React, { useEffect } from 'react';
import { AppProvider, useApp, PUBLIC_ROUTES } from './context/AppContext';
import { VisitorShell } from './components/visitor/VisitorShell';
import { VisitorHomePage } from './components/visitor/VisitorHomePage';
import { VisitorShowcasePage } from './components/visitor/VisitorShowcasePage';
import { VisitorGamificationPage } from './components/visitor/VisitorGamificationPage';
import { LoginPage } from './components/auth/LoginPage';
import { RegisterPage } from './components/auth/RegisterPage';
import { AccountSetupPage } from './components/auth/AccountSetupPage';
import { AppShell } from './components/layout/AppShell';
import { HomeView } from './components/dashboard/HomeView';
import { ProjectsShowcase } from './components/public/ProjectsShowcase';
import { KanbanBoard } from './components/dashboard/KanbanBoard';
import { AttendanceQrManager } from './components/dashboard/AttendanceQrManager';
import { ForumView } from './components/dashboard/ForumView';
import { RankingAndRewardsView } from './components/dashboard/RankingAndRewardsView';
import { EventsSection } from './components/public/EventsSection';
import { InfractionsManager } from './components/dashboard/InfractionsManager';
import { AdminUsersManager } from './components/dashboard/AdminUsersManager';
import { AdminInscriptionsPage } from './components/admin/AdminInscriptionsPage';
import { AdminStatsPage } from './components/admin/AdminStatsPage';
import { AdminContentPage } from './components/admin/AdminContentPage';
import { ProjectDetailsModal } from './components/dashboard/ProjectDetailsModal';
import { MemberCardPage } from './components/dashboard/MemberCardPage';
import { VotingPage } from './components/dashboard/VotingPage';
import { hasAnyPermission, hasPermission } from './lib/permissions';

const AppRouter: React.FC = () => {
  const { currentPath, navigate, currentUser, isAuthenticated, authLoading } = useApp();

  const isPublicRoute = PUBLIC_ROUTES.includes(currentPath);
  const isAuthPage =
    currentPath === '/login' ||
    currentPath === '/register' ||
    currentPath === '/setup-account';
  const requiredPermission = currentPath === '/admin/inscriptions'
    ? 'manage_members'
    : currentPath === '/admin/utilisateurs'
      ? null
      : currentPath === '/admin/statistiques'
        ? 'view_statistics'
        : currentPath === '/admin/contenus'
          ? 'manage_projects'
          : currentPath === '/censeur/qrcodes'
            ? 'manage_attendance'
            : currentPath === '/censeur/infractions'
              ? 'manage_discipline'
              : currentPath === '/censeur/membres'
                ? 'view_directory'
                : null;
  const hasRequiredPermission = currentPath === '/admin/contenus' || currentPath === '/admin/utilisateurs'
    ? hasAnyPermission(
        currentUser,
        currentPath === '/admin/contenus'
          ? ['manage_projects', 'manage_tasks', 'manage_events']
          : ['manage_members', 'manage_points']
      )
    : !requiredPermission || hasPermission(currentUser, requiredPermission);
  const isPermissionRoute = requiredPermission !== null ||
    currentPath === '/admin/contenus' ||
    currentPath === '/admin/utilisateurs';

  useEffect(() => {
    if (authLoading) return;

    // 1. Unauthenticated users trying to access private or admin routes -> /login
    if (!isAuthenticated && !isPublicRoute) {
      navigate('/login');
      return;
    }

    // 2. Authenticated users visiting /login or /register -> /dashboard
    if (isAuthenticated && isAuthPage) {
      navigate('/dashboard');
      return;
    }

    if (isAuthenticated && isPermissionRoute && !hasRequiredPermission) {
      navigate('/dashboard');
    }
  }, [
    authLoading,
    isAuthenticated,
    isPublicRoute,
    isAuthPage,
    requiredPermission,
    hasRequiredPermission,
    isPermissionRoute,
    currentUser,
    navigate,
  ]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-xs font-mono text-slate-500">Chargement de la session...</div>
      </div>
    );
  }

  // ZONE 1: VISITOR / CONSULTANT & AUTH PAGES
  if (isPublicRoute) {
    let publicView: React.ReactNode = <VisitorHomePage />;
    if (currentPath === '/vitrine') publicView = <VisitorShowcasePage />;
    else if (currentPath === '/gamification') publicView = <VisitorGamificationPage />;
    else if (currentPath === '/login') publicView = <LoginPage />;
    else if (currentPath === '/register') publicView = <RegisterPage />;
    else if (currentPath === '/setup-account') publicView = <AccountSetupPage />;

    return <VisitorShell>{publicView}</VisitorShell>;
  }

  // Protected guard fallback while redirecting
  if (!isAuthenticated || !currentUser) {
    return (
      <VisitorShell>
        <LoginPage />
      </VisitorShell>
    );
  }

  // ZONE 2 & 3: AUTHENTICATED USER & STRICT ADMIN PAGES
  const renderProtectedView = () => {
    switch (currentPath) {
      case '/dashboard':
        return <HomeView />;
      case '/projects':
        return <ProjectsShowcase />;
      case '/mes-taches':
        return <KanbanBoard />;
      case '/presences':
        return <AttendanceQrManager mode="scanner" />;
      case '/scores':
        return <RankingAndRewardsView />;
      case '/evenements':
        return <EventsSection />;
      case '/votes':
        return <VotingPage />;
      case '/forum':
        return <ForumView />;
      case '/mon-dossier':
        return <InfractionsManager personalOnly />;
      case '/ma-carte':
        return <MemberCardPage />;
      // Censeur & Admin
      case '/censeur/qrcodes':
        return hasPermission(currentUser, 'manage_attendance') ? (
          <AttendanceQrManager mode="censeur" />
        ) : (
          <HomeView />
        );
      case '/censeur/infractions':
        return hasPermission(currentUser, 'manage_discipline') ? (
          <InfractionsManager />
        ) : (
          <HomeView />
        );
      case '/censeur/membres':
        return hasPermission(currentUser, 'view_directory') ? (
          <AdminUsersManager readOnly />
        ) : (
          <HomeView />
        );
      // Strict Admin
      case '/admin/inscriptions':
        return hasPermission(currentUser, 'manage_members') ? <AdminInscriptionsPage /> : <HomeView />;
      case '/admin/utilisateurs':
        return hasPermission(currentUser, 'manage_members') || hasPermission(currentUser, 'manage_points')
          ? <AdminUsersManager />
          : <HomeView />;
      case '/admin/statistiques':
        return hasPermission(currentUser, 'view_statistics') ? <AdminStatsPage /> : <HomeView />;
      case '/admin/contenus':
        return ['manage_projects', 'manage_tasks', 'manage_events'].some(permission =>
          hasPermission(currentUser, permission as 'manage_projects' | 'manage_tasks' | 'manage_events')
        ) ? <AdminContentPage /> : <HomeView />;
      default:
        return <HomeView />;
    }
  };

  return <AppShell>{renderProtectedView()}</AppShell>;
};

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
      <ProjectDetailsModal />
    </AppProvider>
  );
}
