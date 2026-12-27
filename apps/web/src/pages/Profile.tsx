import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Flame, Lock, LogOut, Medal, Target, Trophy } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useMe } from '@/hooks/queries';
import { disableWicketPush, enableWicketPush, pushSupported } from '@/lib/push';
import { PredictionHistory } from '@/components/panels/PredictionPanel';
import { useMyPredictions } from '@/hooks/queries';
import { Button } from '@/components/ui/button';
import { Card, ErrorState, Skeleton, Switch } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import type { PublicUser } from '@cricflux/shared';

export default function Profile() {
  const nav = useNavigate();
  const { token, user, logout, setUser } = useAuth();
  const me = useMe();
  const preds = useMyPredictions();
  const qc = useQueryClient();
  const [pushMsg, setPushMsg] = useState<string | null>(null);

  const toggle = useMutation({
    mutationFn: async (on: boolean) => {
      if (on) { const r = await enableWicketPush(); if (r !== 'enabled') { setPushMsg(r === 'denied' ? 'Notifications are blocked in your browser settings.' : 'Push notifications are not available in this browser or the server has no VAPID keys.'); return; } }
      else await disableWicketPush();
      setPushMsg(null);
      const r = await api<{ user: PublicUser }>('/api/users/me', { method: 'PATCH', body: { wicketPush: on } });
      setUser(r.user); void qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (e) => setPushMsg(e instanceof ApiError ? e.message : 'Could not update the setting'),
  });

  if (!token || !user) return (
    <Card className="mx-auto max-w-md p-8 text-center"><Lock className="mx-auto mb-3 h-8 w-8 text-lime" aria-hidden /><h2 className="font-display text-2xl font-bold uppercase text-white">Log in to see your profile</h2><Button className="mt-4" onClick={() => nav('/login')}>Log in</Button></Card>
  );
  if (me.isLoading) return <div className="mx-auto max-w-3xl space-y-3"><Skeleton className="h-40" /><Skeleton className="h-60" /></div>;
  if (me.isError || !me.data) return <ErrorState message="Could not load your profile." onRetry={() => me.refetch()} />;
  const { stats, achievements } = me.data;
  const u = me.data.user;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="flex flex-wrap items-center gap-4 p-5">
        <span className="grid h-16 w-16 place-items-center rounded-full font-display text-3xl font-extrabold text-ink-950" style={{ background: u.avatarColor }}>{u.name.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0 flex-1"><h2 className="truncate font-display text-3xl font-extrabold uppercase text-white">{u.name}</h2><p className="truncate text-sm text-slate-400">{u.email} · <span className="font-semibold uppercase text-lime">{u.role}</span></p></div>
        <Button variant="secondary" onClick={() => { logout(); qc.clear(); nav('/'); }}><LogOut className="h-4 w-4" aria-hidden /> Log out</Button>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Points', stats.points, Trophy], ['Rank', stats.rank ? `#${stats.rank}` : '–', Medal], ['Accuracy', `${stats.accuracy}%`, Target], ['Best streak', stats.bestStreak, Flame]].map(([l, v, I]) => {
          const Icon = I as typeof Trophy;
          return <Card key={String(l)} className="p-4 text-center"><Icon className="mx-auto h-5 w-5 text-lime" aria-hidden /><div className="font-display text-3xl font-extrabold text-white tabular">{String(v)}</div><div className="text-[10px] uppercase tracking-widest text-slate-400">{String(l)}</div></Card>;
        })}
      </div>
      <Card className="p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex gap-3"><Bell className="mt-0.5 h-5 w-5 text-lime" aria-hidden /><div><h3 className="font-semibold text-white">Wicket alerts</h3><p className="text-sm text-slate-400">Get a push notification the moment a wicket falls. {!pushSupported() && 'Not supported in this browser.'}</p></div></div>
          <Switch checked={u.wicketPush} onCheckedChange={(v) => toggle.mutate(v)} label="Wicket push notifications" disabled={toggle.isPending || !pushSupported()} />
        </div>
        {pushMsg && <p className="mt-3 rounded-lg bg-gold/10 px-3 py-2 text-sm text-gold" role="alert">{pushMsg}</p>}
      </Card>
      <Card className="p-5">
        <h3 className="mb-3 font-display text-xl font-bold uppercase text-white">Achievements</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {achievements.map((a) => (
            <li key={a.id} className={cn('flex items-center gap-3 rounded-xl border p-3', a.unlocked ? 'border-lime/35 bg-lime/8' : 'border-white/8 bg-white/[0.03] opacity-60')}>
              <span className={cn('grid h-9 w-9 place-items-center rounded-lg', a.unlocked ? 'bg-lime text-ink-950' : 'bg-white/10 text-slate-500')}>{a.unlocked ? <Check className="h-5 w-5" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}</span>
              <div><div className="text-sm font-semibold text-white">{a.title}</div><div className="text-xs text-slate-400">{a.description}</div></div>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-5"><PredictionHistory data={preds.data} loading={preds.isLoading} /></Card>
    </div>
  );
}
