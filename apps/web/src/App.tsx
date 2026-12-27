import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { AppShell } from '@/components/AppShell';
import { RealtimeClient } from '@/lib/realtime';
import { Skeleton } from '@/components/ui/primitives';
import { useAuth } from '@/store/auth';

const Landing = lazy(() => import('@/pages/Landing'));
const AuthPage = lazy(() => import('@/pages/Auth'));
const Live = lazy(() => import('@/pages/Live'));
const ScorecardPage = lazy(() => import('@/pages/Scorecard'));
const Predict = lazy(() => import('@/pages/Predict'));
const Leaderboard = lazy(() => import('@/pages/Leaderboard'));
const ChatPage = lazy(() => import('@/pages/ChatPage'));
const AskPage = lazy(() => import('@/pages/AskPage'));
const Profile = lazy(() => import('@/pages/Profile'));
const Admin = lazy(() => import('@/pages/Admin'));

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

function Fallback() {
  return <div className="mx-auto max-w-5xl space-y-4 p-6" aria-busy="true"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64" /></div>;
}

function Realtime() {
  const token = useAuth((s) => s.token);
  useEffect(() => {
    const rt = new RealtimeClient(qc);
    rt.start();
    return () => rt.stop();
    // reconnect with the user's token so per-user events (prediction results) are delivered
  }, [token]);
  return null;
}

function NotFound() {
  const loc = useLocation();
  return <div className="grid min-h-[60dvh] place-items-center text-center"><div><h1 className="font-display text-6xl font-extrabold text-white">404</h1><p className="mt-2 text-slate-400">No page at <code>{loc.pathname}</code>.</p><a href="/app" className="mt-4 inline-block font-semibold text-lime underline">Back to the match</a></div></div>;
}

export default function App() {
  return (
    <QueryClientProvider client={qc}>
      <MotionConfig reducedMotion="user">
        <Realtime />
        <Suspense fallback={<Fallback />}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
            <Route path="/app" element={<AppShell />}>
              <Route index element={<Live />} />
              <Route path="scorecard" element={<ScorecardPage />} />
              <Route path="predict" element={<Predict />} />
              <Route path="leaderboard" element={<Leaderboard />} />
              <Route path="chat" element={<ChatPage />} />
              <Route path="ask" element={<AskPage />} />
              <Route path="profile" element={<Profile />} />
              <Route path="admin" element={<Admin />} />
            </Route>
            <Route path="/live" element={<Navigate to="/app" replace />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </MotionConfig>
    </QueryClientProvider>
  );
}
