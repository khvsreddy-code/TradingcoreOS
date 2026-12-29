import { Component, lazy, Suspense, useState, useEffect, type ReactNode } from 'react';
import { AuthProvider } from './auth/context/AuthContext';
import { useAuth } from './auth/hooks/useAuth';
import { useProfile } from './auth/hooks/useProfile';
import type { WorkspaceRoute } from './components/workspace/WorkspaceModuleShellTypes';
import { isWorkspaceRoute } from './routing/appRoutes';
import { LoadingScreen } from './components/common/LoadingScreen';
import { WorkspaceCommandPalette } from './components/workspace/WorkspaceCommandPalette';
import { CoreSpiritErrorJournalHost } from './components/workspace/CoreSpiritErrorJournalHost';
import { LandingShell } from './appShells/LandingShell';
const TradingWorkspaceShell = lazy(() => import('./appShells/TradingWorkspaceShell').then(m => ({ default: m.TradingWorkspaceShell })));
const LiveTradingShell = lazy(() => import('./appShells/LiveTradingShell').then(m => ({ default: m.LiveTradingShell })));
import { ThemeProvider } from './theme/ThemeContext';
import { loadTradingCoreRuntime } from './services/runtime/tradingCoreRuntimeLoader';

const BrokerConnectionRequiredPage = lazy(() => {
  let timeoutId: number | undefined;
  const importPage = import('./pages/BrokerConnectionRequiredPage')
    .then(m => ({ default: m.BrokerConnectionRequiredPage }));
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(new Error('Broker setup screen did not load within 15 seconds. Return to the workspace and reload the route.'));
    }, 15_000);
  });
  return Promise.race([importPage, timeout]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  });
});
const BrokerCallbackPage = lazy(() => import('./pages/BrokerCallbackPage').then(m => ({ default: m.BrokerCallbackPage })));
const LegalPage = lazy(() => import('./pages/LegalPage').then(m => ({ default: m.LegalPage })));
const IndicatorExplorePage = lazy(() => import('./pages/IndicatorExplorePage').then(m => ({ default: m.IndicatorExplorePage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })));

const viewFromPath = (path: string): 'landing' | 'login' | 'app' | 'broker-connection' =>
  path === '/broker' ? 'broker-connection' :
  path === '/login' ? 'login' :
  (path === '/' || path === '/landing') ? 'landing' :
  isWorkspaceRoute(path) ? 'app' : 'landing';

type RouteErrorBoundaryProps = { children: ReactNode; onHome: () => void };

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }

  componentDidCatch(error: Error) {
    console.error('Workspace route failed to render', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen bg-[var(--tco-bg)] p-8 text-[var(--tco-text)]">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#3b2530] bg-[var(--tco-surface)] p-6">
          <div className="text-[9px] font-mono uppercase tracking-widest text-[#ef4444]">Workspace route error</div>
          <h1 className="mt-2 text-xl font-bold">This module could not be loaded.</h1>
          <p className="mt-2 text-xs leading-5 text-[var(--tco-muted)]">We hit a problem loading this area. Return to the Command Center and try again.</p>
          <button
            type="button"
            onClick={this.props.onHome}
            className="mt-5 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-bold text-[var(--tco-surface-2)]"
          >
            Back to Command Center
          </button>
        </div>
      </div>
    );
  }
}

function pathnameIsPublicIndicator(path: string) {
  return path === '/explore/indicators' || path.startsWith('/explore/indicators/');
}

function pathnameIsPublicScript(path: string) {
  return path === '/explore/scripts' || path.startsWith('/explore/scripts/');
}

function routeFallback(message = 'Loading Workspace...', submessage = 'Preparing trading module') {
  return <LoadingScreen message={message} submessage={submessage} />;
}

function AppContent() {
  const { user, logout, loading: authLoading, authStatus, isAuthenticated, authStep } = useAuth();
  const { profile, loading: profileLoading } = useProfile();
  void profile;

  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [routeErrorReset, setRouteErrorReset] = useState(0);
  const publicIndicatorRoute = pathnameIsPublicIndicator(pathname) || pathnameIsPublicScript(pathname);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const currentView = viewFromPath(pathname);
  const protectedEntry = currentView === 'app' || currentView === 'broker-connection';
  // Authentication gates the workspace. Broker restoration is an independent background state.

  useEffect(() => {
    const pop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || publicIndicatorRoute || !protectedEntry || currentView === 'broker-connection' || authStatus === 'degraded') return;

    let cancelled = false;
    const publishBrokerReadiness = (status: 'restoring' | 'connected' | 'not-connected' | 'unavailable') => {
      if (cancelled) return;
      window.dispatchEvent(new CustomEvent('tco:broker-readiness', { detail: { status } }));
    };

    // Broker restoration is background work for the trading workspace. The
    // broker-selection route deliberately skips this runtime import so its UI
    // paints immediately; OAuth completion restores the session on demand.
    // Account, order and live-feed operations remain broker-gated.
    publishBrokerReadiness('restoring');
    void loadTradingCoreRuntime()
      .then(async (nextRuntime) => {
        if (cancelled) return;
        try {
          await nextRuntime.restoreBrokerConnections();
          publishBrokerReadiness(nextRuntime.hasConnectedBroker() ? 'connected' : 'not-connected');
        } catch {
          publishBrokerReadiness('unavailable');
        }
      })
      .catch(() => publishBrokerReadiness('unavailable'));

    return () => { cancelled = true; };
  }, [isAuthenticated, user?.id, authStatus, publicIndicatorRoute, protectedEntry, currentView]);

  useEffect(() => {
    const isBrokerCallbackRoute = pathname.startsWith('/auth/broker-callback');
    if (publicIndicatorRoute || isBrokerCallbackRoute) return;
    if (authLoading || authStatus === 'degraded') return;

    if (isAuthenticated && user) {
      if (pathname === '/login' || pathname === '/' || pathname === '/landing') {
        window.history.replaceState({}, '', '/dashboard');
        setPathname('/dashboard');
        return;
      }
      if (pathname === '/broker' || isWorkspaceRoute(pathname)) return;
      window.history.replaceState({}, '', '/dashboard');
      setPathname('/dashboard');
      return;
    }

    if (pathname !== '/' && pathname !== '/landing' && pathname !== '/login' && !pathname.startsWith('/auth/')) {
      window.history.replaceState({}, '', '/login');
      setPathname('/login');
    }
  }, [isAuthenticated, user, pathname, authLoading, authStatus, publicIndicatorRoute]);

  const navigate = (path: '/broker' | '/' | '/landing' | '/login' | WorkspaceRoute) => {
    if (window.location.pathname === path) {
      setPathname(path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    window.history.pushState({}, '', path);
    setPathname(path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigateWorkspace = (path: WorkspaceRoute) => { navigate(path); };

  const handleLaunchPlatform = () => {
    if (!isAuthenticated) {
      setIsAuthModalOpen(true);
      return;
    }
    navigate('/dashboard');
  };

  const handleNavigateFromMenu = (view: string) => {
    if (view === 'broker-connection') navigate('/broker');
    else if (view === 'workspace' || view === 'app') navigate('/dashboard');
    else if (view === 'landing') navigate('/landing');
    else if (view === 'login') navigate('/login');
  };

  if (window.location.pathname.startsWith('/auth/broker-callback')) {
    return <Suspense fallback={routeFallback('Loading callback...', 'Finalizing broker authorization')}><BrokerCallbackPage /></Suspense>;
  }

  if (window.location.pathname === '/privacy') {
    return <Suspense fallback={routeFallback('Loading legal page...', 'Preparing TradingCore information')}><LegalPage kind="privacy" /></Suspense>;
  }

  if (window.location.pathname === '/terms') {
    return <Suspense fallback={routeFallback('Loading legal page...', 'Preparing TradingCore information')}><LegalPage kind="terms" /></Suspense>;
  }

  if (publicIndicatorRoute) {
    return (
      <Suspense fallback={routeFallback('Loading Indicator Explore...', 'Preparing public CoreSpirit catalog')}>
        <IndicatorExplorePage />
      </Suspense>
    );
  }

  if (authLoading || authStatus === 'degraded') {
    let loadingMsg = 'Checking Session...';
    let subMsg = 'Verifying your TradingCore login';
    if (authStep === 'connecting') { loadingMsg = 'Connecting...'; subMsg = 'Establishing secure handshake with Google OAuth'; }
    else if (authStep === 'authenticating') { loadingMsg = 'Authenticating...'; subMsg = 'Verifying identity with Supabase Authentication'; }
    else if (authStep === 'preparing') { loadingMsg = 'Preparing Workspace...'; subMsg = 'Synchronizing kernel configuration and broker channels'; }
    else if (authStatus === 'degraded') { loadingMsg = 'Restoring Session...'; subMsg = 'Your saved login is being revalidated; we will not sign you out on a transient connection failure'; }
    else if (profileLoading) { loadingMsg = 'Loading Profile...'; subMsg = 'Fetching user preferences and onboarding state'; }

    return (
      <LoadingScreen
        message={loadingMsg}
        submessage={subMsg}
        onRetry={() => window.location.reload()}
        onContinue={!isAuthenticated && authStatus !== 'degraded' && !profileLoading ? () => navigate('/') : undefined}
      />
    );
  }

  if (currentView === 'login') {
    const handleLoginSuccess = () => {
      // Navigate immediately; protected-entry setup restores brokers in the background.
      navigate('/dashboard');
    };

    return (
      <Suspense fallback={routeFallback('Loading Sign In...', 'Preparing secure authentication')}>
        <LoginPage
          onBack={() => navigate('/landing')}
          onSuccess={() => { void handleLoginSuccess(); }}
        />
      </Suspense>
    );
  }

  if (isAuthenticated && user && currentView === 'broker-connection') {
    return (
      <RouteErrorBoundary
        key={'broker:' + routeErrorReset}
        onHome={() => navigate('/dashboard')}
      >
        <Suspense fallback={routeFallback('Loading Broker Connection...', 'Preparing secure broker authorization')}>
          <BrokerConnectionRequiredPage
            userEmail={user?.email ?? null}
            onLogout={() => { void logout(); }}
            onBack={() => navigate('/dashboard')}
            onBrokerConnected={() => {
              // This route remains a protected entry route before and after OAuth,
              // so the restoration effect does not rerun on the route transition.
              // Publish the verified connection immediately for workspace gates.
              window.dispatchEvent(new CustomEvent('tco:broker-readiness', { detail: { status: 'connected' } }));
              navigate('/dashboard');
            }}
          />
        </Suspense>
      </RouteErrorBoundary>
    );
  }

  if (currentView === 'app') {
    const workspacePath: WorkspaceRoute = isWorkspaceRoute(pathname) ? pathname : '/dashboard';
    return (
      <RouteErrorBoundary
        key={workspacePath + ':' + routeErrorReset}
        onHome={() => {
          setRouteErrorReset(v => v + 1);
          navigate('/dashboard');
        }}
      >
        <>
          <Suspense key={workspacePath} fallback={routeFallback()}>
            {workspacePath === '/live'
              ? <LiveTradingShell />
              : <TradingWorkspaceShell
                  route={workspacePath}
                  onNavigate={navigateWorkspace}
                  onBroker={() => navigate('/broker')}
                />}
          </Suspense>
          <WorkspaceCommandPalette onNavigate={navigateWorkspace} onBroker={()=>navigate('/broker')} />
          <CoreSpiritErrorJournalHost />
        </>
      </RouteErrorBoundary>
    );
  }

  return (
    <LandingShell
      isAuthModalOpen={isAuthModalOpen}
      onOpenAuthModal={() => setIsAuthModalOpen(true)}
      onCloseAuthModal={() => setIsAuthModalOpen(false)}
      onLaunchPlatform={handleLaunchPlatform}
      onNavigate={handleNavigateFromMenu}
      currentView={currentView}
    />
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
