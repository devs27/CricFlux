import { Navigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, Bot, Database, Pause, Play, RefreshCcw, Server, ShieldAlert, SkipForward, Zap } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useAdmin } from '@/hooks/queries';
import { Button } from '@/components/ui/button';
import { Badge, Card, ErrorState, Skeleton } from '@/components/ui/primitives';

const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-4 border-t border-white/6 py-2 text-sm first:border-0"><span className="text-slate-400">{k}</span><span className="text-right font-semibold text-white tabular">{v}</span></div>;

export default function Admin() {
  const user = useAuth((s) => s.user);
  const token = useAuth((s) => s.token);
  const q = useAdmin();
  const qc = useQueryClient();
  const sim = useMutation({
    mutationFn: (body: { action: string; count?: number }) => api('/api/matches/demo/simulate', { method: 'POST', body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin'] }),
  });
  // Client guard is UX only; every admin endpoint also enforces the role on the server.
  if (!token) return <Navigate to="/login" replace />;
  if (user?.role !== 'ADMIN') return (
    <Card className="mx-auto max-w-md p-8 text-center" role="alert"><ShieldAlert className="mx-auto mb-3 h-9 w-9 text-wicket" aria-hidden /><h2 className="font-display text-2xl font-bold uppercase text-white">Admins only</h2><p className="mt-1 text-sm text-slate-400">Your account doesn't have access to this area.</p></Card>
  );
  if (q.isLoading) return <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48" />)}</div>;
  if (q.isError || !q.data) return <ErrorState message={q.error instanceof ApiError ? q.error.message : 'Could not load admin data.'} onRetry={() => q.refetch()} />;
  const d = q.data;
  const lat = d.realtime.broadcastLatencyMs;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Operations</h2><p className="text-sm text-slate-400">Instance <code className="text-lime">{d.health.instance}</code> · up {Math.round(d.health.uptimeSec / 60)} min</p></div>
        <Badge tone={d.health.status === 'ok' ? 'lime' : 'red'}>{d.health.status}</Badge>
      </div>
      <Card className="p-4">
        <h3 className="mb-3 font-display text-lg font-bold uppercase text-white">Simulator controls</h3>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => sim.mutate({ action: d.simulator.paused ? 'resume' : 'pause' })}>{d.simulator.paused ? <><Play className="h-4 w-4" aria-hidden /> Resume</> : <><Pause className="h-4 w-4" aria-hidden /> Pause</>}</Button>
          <Button variant="secondary" size="sm" onClick={() => sim.mutate({ action: 'tick', count: 1 })}><SkipForward className="h-4 w-4" aria-hidden /> Next ball</Button>
          <Button variant="secondary" size="sm" onClick={() => sim.mutate({ action: 'finish_over' })}><Zap className="h-4 w-4" aria-hidden /> Finish over</Button>
          <Button variant="danger" size="sm" onClick={() => sim.mutate({ action: 'restart_cycle' })}><RefreshCcw className="h-4 w-4" aria-hidden /> Restart match</Button>
        </div>
        {sim.isError && <p className="mt-2 text-sm text-wicket" role="alert">{sim.error instanceof ApiError ? sim.error.message : 'Action failed'}</p>}
      </Card>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card className="p-4"><h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Activity className="h-4 w-4 text-lime" aria-hidden /> Simulator</h3>
          <Row k="Status" v={d.simulator.paused ? 'paused' : d.simulator.status} /><Row k="Leader on this instance" v={d.simulator.isLeaderHere ? 'yes' : 'no'} /><Row k="Interval" v={`${d.simulator.intervalMs} ms`} /><Row k="Last tick" v={d.simulator.lastTickAt ? new Date(d.simulator.lastTickAt).toLocaleTimeString() : '–'} /><Row k="Ball seq" v={d.match.ballSeq} /><Row k="Matches played" v={d.match.cycles} /><Row k="Errors" v={d.simulator.errors} /></Card>
        <Card className="p-4"><h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Server className="h-4 w-4 text-sky" aria-hidden /> Realtime</h3>
          <Row k="Clients (this instance)" v={d.clients.thisInstance} /><Row k="Clients (cluster)" v={d.clients.cluster} /><Row k="Fan-out p50 / p95" v={`${lat.p50} / ${lat.p95} ms`} /><Row k="Fan-out max" v={`${lat.max} ms`} /><Row k="Replays served" v={`${d.realtime.replays} (${d.realtime.replayedBalls} balls)`} /><Row k="Slow clients dropped" v={d.realtime.droppedSlow} /><Row k="Outbox pending" v={d.realtime.outboxPending} /></Card>
        <Card className="p-4"><h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Bot className="h-4 w-4 text-gold" aria-hidden /> AI</h3>
          <Row k="Provider" v={`${d.ai.provider}${d.ai.configured ? '' : ' (no key: fallback)'}`} /><Row k="Requests / failures" v={`${d.ai.requests} / ${d.ai.failures}`} /><Row k="Avg latency" v={`${d.ai.avgLatencyMs} ms`} /><Row k="Commentary stored" v={d.ai.commentaryStored} /><Row k="Queue" v={d.ai.commentaryQueue} /><Row k="Moderation blocked (24h)" v={`${d.moderation.blocked24h} / ${d.moderation.checked24h}`} /></Card>
        <Card className="p-4"><h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Database className="h-4 w-4 text-emerald" aria-hidden /> Infrastructure</h3>
          <Row k="Database" v={d.health.db.ok ? `ok · ${d.health.db.latencyMs} ms` : 'down'} /><Row k="Redis" v={d.health.redis.ok ? `ok${d.health.redis.latencyMs != null ? ` · ${d.health.redis.latencyMs} ms` : ''}` : d.health.redis.note ?? 'not configured'} /><Row k="Memory (RSS)" v={`${d.health.memoryMb.rss} MB`} /><Row k="Node" v={d.health.node} /></Card>
        <Card className="p-4"><h3 className="mb-2 font-display text-lg font-bold uppercase text-white">Totals</h3>
          <Row k="Users" v={d.totals.users} /><Row k="Balls" v={d.totals.balls} /><Row k="Predictions" v={d.totals.predictions} /><Row k="Chat messages" v={d.totals.chatMessages} /></Card>
      </div>
    </div>
  );
}
