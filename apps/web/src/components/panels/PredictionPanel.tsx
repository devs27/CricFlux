import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Clock, Flame, Lock, Target, Trophy, XCircle, MinusCircle, Ban } from 'lucide-react';
import { BUCKETS, type Bucket, type PredictionDTO } from '@cricflux/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useMatch } from '@/store/match';
import { useMyPredictions, useUpcoming } from '@/hooks/queries';
import { Button } from '@/components/ui/button';
import { Badge, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

const BUCKET_INFO: Record<Bucket, { title: string; hint: string }> = {
  '0-5': { title: '0 – 5', hint: 'Tight over' },
  '6-10': { title: '6 – 10', hint: 'Par over' },
  '11+': { title: '11+', hint: 'Big over' },
};

export function Countdown({ target, offset, className }: { target: number | undefined; offset: number; className?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  if (!target) return <span className={className}>–</span>;
  const ms = target - (now + offset);
  return <span className={className}>{ms <= 0 ? 'Locking…' : `${Math.max(0, ms / 1000).toFixed(1)}s`}</span>;
}

export function PredictionPanel({ compact }: { compact?: boolean }) {
  const token = useAuth((s) => s.token);
  const q = useUpcoming();
  const mine = useMyPredictions();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Bucket | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sbOver = useMatch((s) => s.scoreboard?.upcomingOver);
  const up = q.data;
  const offset = up ? up.serverTime - q.dataUpdatedAt : 0;

  // new over window => reset local selection
  useEffect(() => { setPicked(null); setErr(null); }, [up?.over, up?.innings, up?.cycleNumber]);

  const submit = useMutation({
    mutationFn: (bucket: Bucket) => api<{ prediction: PredictionDTO }>('/api/matches/demo/predictions', { method: 'POST', body: { innings: up!.innings, over: up!.over, bucket } }),
    onSuccess: () => { setErr(null); void qc.invalidateQueries({ queryKey: ['upcoming'] }); void qc.invalidateQueries({ queryKey: ['predictions'] }); void qc.invalidateQueries({ queryKey: ['leaderboard'] }); },
    onError: (e) => { setErr(e instanceof ApiError ? e.message : 'Could not save prediction'); void qc.invalidateQueries({ queryKey: ['upcoming'] }); },
  });

  if (q.isLoading) return <div className="space-y-3 p-1"><Skeleton className="h-24" /><Skeleton className="h-32" /></div>;
  if (q.isError) return <ErrorState message="Predictions are unavailable right now." onRetry={() => q.refetch()} />;
  const locked = !!up?.mine;
  const chosen = (up?.mine?.bucket ?? picked) as Bucket | null;
  void sbOver;

  return (
    <div className="space-y-4">
      <div className="card-premium rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Upcoming over</div>
            <div className="font-display text-4xl font-extrabold leading-none text-white">{up?.open ? <>Over {up.over}<span className="ml-2 text-base font-semibold text-slate-400">Innings {up.innings}</span></> : '—'}</div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Starts in (est.)</div>
            <Countdown target={up?.estimatedStartAt} offset={offset} className="font-display text-3xl font-bold text-lime tabular" />
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-400"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> Deadline: the first delivery of the over. The server locks predictions; this timer is only an estimate.</p>
      </div>

      {!up?.open ? (
        <Card><EmptyState icon={<Ban className="h-6 w-6" />} title="No over open" hint={up?.reason ?? 'The next match starts in moments.'} /></Card>
      ) : (
        <fieldset disabled={!token || locked || submit.isPending} className="space-y-3">
          <legend className="sr-only">Choose how many runs the over will produce</legend>
          <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Runs in the upcoming over">
            {BUCKETS.map((b) => {
              const active = chosen === b;
              return (
                <motion.button
                  key={b} type="button" role="radio" aria-checked={active} onClick={() => setPicked(b)} whileHover={{ y: -3 }} whileTap={{ scale: 0.97 }}
                  className={cn('relative overflow-hidden rounded-2xl border p-3 text-center transition-colors disabled:cursor-not-allowed', active ? 'border-lime bg-lime/12 shadow-[0_0_28px_-6px_rgb(184_255_61/0.6)]' : 'border-white/10 bg-white/5 hover:border-white/25', (locked && !active) && 'opacity-40')}
                  disabled={!token || locked}
                >
                  <div className="font-display text-3xl font-extrabold text-white">{BUCKET_INFO[b].title}</div>
                  <div className="text-[11px] text-slate-400">{BUCKET_INFO[b].hint}</div>
                  {active && <motion.span layoutId="bucket-check" className="absolute right-1.5 top-1.5 text-lime"><CheckCircle2 className="h-4 w-4" aria-hidden /></motion.span>}
                </motion.button>
              );
            })}
          </div>
          <p className="text-center text-xs text-slate-400">Exact bucket <b className="text-lime">+10</b> · adjacent bucket <b className="text-sky">+3</b> · otherwise 0 · extras count</p>
          {locked ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-lime/30 bg-lime/10 px-4 py-3 text-sm font-semibold text-lime" role="status"><Lock className="h-4 w-4" aria-hidden /> Locked in: {up.mine!.bucket} runs in over {up.over}</div>
          ) : token ? (
            <Button className="w-full" size="lg" disabled={!picked} loading={submit.isPending} onClick={() => picked && submit.mutate(picked)}>
              <Target className="h-5 w-5" aria-hidden /> Lock prediction{picked ? ` · ${picked}` : ''}
            </Button>
          ) : (
            <Link to="/login" className="block"><Button className="w-full" size="lg" type="button"><Lock className="h-5 w-5" aria-hidden /> Log in to predict</Button></Link>
          )}
          {err && <p className="rounded-lg bg-wicket/10 px-3 py-2 text-sm text-wicket" role="alert">{err}</p>}
        </fieldset>
      )}

      {token && !compact && <PredictionHistory data={mine.data} loading={mine.isLoading} />}
    </div>
  );
}

const OUTCOME = {
  correct: { icon: CheckCircle2, tone: 'text-lime', label: 'Exact' },
  adjacent: { icon: MinusCircle, tone: 'text-sky', label: 'Close' },
  wrong: { icon: XCircle, tone: 'text-wicket', label: 'Missed' },
} as const;

export function PredictionHistory({ data, loading }: { data?: { predictions: PredictionDTO[]; stats: { points: number; accuracy: number; streak: number; bestStreak: number; scored: number; correct: number; pending: number; void: number } }; loading: boolean }) {
  if (loading) return <Skeleton className="h-40" />;
  const s = data?.stats;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {[['Points', s?.points ?? 0, Trophy], ['Accuracy', `${s?.accuracy ?? 0}%`, Target], ['Streak', s?.streak ?? 0, Flame]].map(([l, v, Icon]) => {
          const I = Icon as typeof Trophy;
          return <div key={String(l)} className="rounded-xl bg-white/5 p-3 text-center"><I className="mx-auto h-4 w-4 text-lime" aria-hidden /><div className="font-display text-2xl font-bold text-white tabular">{String(v)}</div><div className="text-[10px] uppercase tracking-widest text-slate-400">{String(l)}</div></div>;
        })}
      </div>
      <h4 className="font-display text-lg font-bold uppercase tracking-wide text-white">Your predictions</h4>
      {!data?.predictions.length ? (
        <p className="rounded-xl bg-white/5 p-4 text-center text-sm text-slate-400">No predictions yet. Pick a bucket for the next over!</p>
      ) : (
        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {data.predictions.slice(0, 12).map((p) => {
              const o = p.outcome ? OUTCOME[p.outcome] : null;
              return (
                <motion.li key={p.id} layout initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
                  <div className="font-display text-xl font-bold text-slate-300 tabular">{p.over}<span className="text-[10px] text-slate-500"> ov</span></div>
                  <div className="min-w-0 flex-1 text-sm"><div className="font-semibold text-white">Predicted {p.bucket}</div><div className="text-xs text-slate-400">{p.status === 'SCORED' ? `Actual ${p.actualRuns} runs (${p.actualBucket}) · M${p.cycleNumber} inn ${p.innings}` : p.status === 'VOID' ? 'Voided: over never completed' : 'Waiting for the over to finish'}</div></div>
                  {o ? <div className={cn('flex items-center gap-1 text-sm font-bold', o.tone)}><o.icon className="h-4 w-4" aria-hidden />+{p.points}<span className="sr-only"> {o.label}</span></div> : <Badge tone={p.status === 'VOID' ? 'neutral' : 'gold'}>{p.status === 'VOID' ? 'Void' : 'In play'}</Badge>}
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}

/** Pops up whenever a prediction of the signed-in fan is scored (event comes from the WebSocket). */
export function PredictionResultToast() {
  const r = useMatch((s) => s.predictionResult);
  useEffect(() => {
    if (!r) return;
    const t = setTimeout(() => useMatch.getState().set({ predictionResult: null }), 6000);
    return () => clearTimeout(t);
  }, [r]);
  return (
    <AnimatePresence>
      {r && (
        <motion.div key={r.id} role="status" aria-live="polite" initial={{ opacity: 0, y: 40, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30 }}
          className={cn('fixed bottom-24 right-4 z-50 w-[min(92vw,340px)] overflow-hidden rounded-2xl border p-4 shadow-2xl backdrop-blur lg:bottom-6', r.outcome === 'correct' ? 'border-lime/50 bg-ink-850/95' : r.outcome === 'adjacent' ? 'border-sky/50 bg-ink-850/95' : 'border-white/15 bg-ink-850/95')}>
          <div className="flex items-center gap-3">
            <motion.div initial={{ rotate: -30, scale: 0 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }} className={cn('grid h-12 w-12 place-items-center rounded-xl font-display text-2xl font-extrabold', r.outcome === 'correct' ? 'bg-lime text-ink-950' : r.outcome === 'adjacent' ? 'bg-sky text-ink-950' : 'bg-white/10 text-slate-300')}>+{r.points}</motion.div>
            <div>
              <div className="font-display text-xl font-bold uppercase text-white">{r.outcome === 'correct' ? 'Spot on!' : r.outcome === 'adjacent' ? 'So close' : 'Missed this one'}</div>
              <div className="text-xs text-slate-300">Over {r.over}: you said {r.bucket}, it produced {r.actualRuns} runs ({r.actualBucket}).</div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
