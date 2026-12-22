import { loadPrimaryRoute } from './routes/prefetch';
import React, { Suspense, lazy, useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { EnvErrorScreen } from './components/EnvErrorScreen';
import { tryLoadEnvConfig } from './config/env';
import { useDocumentMeta } from './hooks/useDocumentMeta';
import { ROUTE_META } from './config/routeMeta';

const Marketplace = lazy(() => loadPrimaryRoute('/marketplace'));
const AgentProfile = lazy(() => import('./pages/AgentProfile').then((m) => ({ default: m.AgentProfile })));
const JobDetail = lazy(() => import('./pages/JobDetail').then((m) => ({ default: m.JobDetail })));
const Dashboard = lazy(() => loadPrimaryRoute('/dashboard'));
const CreateJob = lazy(() => loadPrimaryRoute('/create-job'));
const RegisterAgent = lazy(() => loadPrimaryRoute('/register-agent'));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Landing = lazy(() => import('./pages/Landing').then((m) => ({ default: m.Landing })));
const Terms = lazy(() => import('./pages/Terms').then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import('./pages/Privacy').then((m) => ({ default: m.Privacy })));
const Faq = lazy(() => import('./pages/Faq').then((m) => ({ default: m.Faq })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const TransactionHistory = lazy(() =>
  import('./pages/TransactionHistory').then((m) => ({ default: m.TransactionHistory })),
);
const DisputePage = lazy(() => import('./pages/DisputePage').then((m) => ({ default: m.DisputePage })));
const ResolverDashboard = lazy(() =>
  import('./pages/ResolverDashboard').then((m) => ({ default: m.ResolverDashboard })),
);
const AdminConsole = lazy(() => import('./pages/AdminConsole').then((m) => ({ default: m.AdminConsole })));
const VerifierConsole = lazy(() =>
  import('./pages/VerifierConsole').then((m) => ({ default: m.VerifierConsole })),
);
const Leaderboard = lazy(() => import('./pages/Leaderboard').then((m) => ({ default: m.Leaderboard })));

const Loading = () => (
  <div className="flex h-screen items-center justify-center">
    <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent"></div>
  </div>
);

/** Applies the static document title/description for a route. */
const RouteMeta: React.FC<{ route: string }> = ({ route }) => {
  const meta = ROUTE_META[route];
  useDocumentMeta(meta?.title, meta?.description);
  return null;
};

/** Wraps a lazy route in its own error boundary and suspense fallback. */
const RouteShell: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <RouteErrorBoundary routeName={name}>
    <RouteMeta route={name} />
    <Suspense fallback={<Loading />}>{children}</Suspense>
  </RouteErrorBoundary>
);

function App() {
  // Apply the persisted theme before any paint to avoid a flash of wrong colour.
  useEffect(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark') {
      document.documentElement.classList.add('dark');
    } else if (stored === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.classList.toggle('dark', prefersDark);
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  // Fail fast with a readable screen when the build-time env config is invalid.
  const { error: envError } = tryLoadEnvConfig();
  if (envError) return <EnvErrorScreen error={envError} />;

  return (
    <div className="min-h-screen bg-background">
      <Routes>
        <Route path="/" element={
          <RouteShell name="/">
            <Landing />
          </RouteShell>
        } />
        <Route element={<Layout />}>
          <Route path="/marketplace" element={
            <RouteShell name="/marketplace">
              <Marketplace />
            </RouteShell>
          } />
          <Route path="/agent/:agentId" element={
            <RouteShell name="/agent/:agentId">
              <AgentProfile />
            </RouteShell>
          } />
          <Route path="/job/:jobId" element={
            <RouteShell name="/job/:jobId">
              <JobDetail />
            </RouteShell>
          } />
          <Route path="/dashboard" element={
            <RouteShell name="/dashboard">
              <Dashboard />
            </RouteShell>
          } />
          <Route path="/create-job" element={
            <RouteShell name="/create-job">
              <CreateJob />
            </RouteShell>
          } />
          <Route path="/register-agent" element={
            <RouteShell name="/register-agent">
              <RegisterAgent />
            </RouteShell>
          } />
          <Route path="/settings" element={
            <RouteShell name="/settings">
              <Settings />
            </RouteShell>
          } />
          <Route path="/terms" element={
            <RouteShell name="/terms">
              <Terms />
            </RouteShell>
          } />
          <Route path="/privacy" element={
            <RouteShell name="/privacy">
              <Privacy />
            </RouteShell>
          } />
          <Route path="/faq" element={
            <RouteShell name="/faq">
              <Faq />
            </RouteShell>
          } />
          <Route path="/transactions" element={
            <RouteShell name="/transactions">
              <TransactionHistory />
            </RouteShell>
          } />
          <Route path="/dispute/:jobId" element={
            <RouteShell name="/dispute/:jobId">
              <DisputePage />
            </RouteShell>
          } />
          <Route path="/resolver" element={
            <RouteShell name="/resolver">
              <ResolverDashboard />
            </RouteShell>
          } />
          <Route path="/admin" element={
            <RouteShell name="/admin">
              <AdminConsole />
            </RouteShell>
          } />
          <Route path="/verifier" element={
            <RouteShell name="/verifier">
              <VerifierConsole />
            </RouteShell>
          } />
          <Route path="/leaderboard" element={
            <RouteShell name="/leaderboard">
              <Leaderboard />
            </RouteShell>
          } />
          <Route path="*" element={
            <RouteShell name="404">
              <NotFound />
            </RouteShell>
          } />
        </Route>
      </Routes>
    </div>
  );
}

export default App;
