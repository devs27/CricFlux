import { motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Crown, Flame, Minus, Trophy } from 'lucide-react';
import type { LeaderboardRow } from '@cricflux/shared';
import { useLeaderboard } from '@/hooks/queries';
import { Avatar } from '@/components/panels/ChatPanel';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

function Move({ r }: { r: LeaderboardRow }) {
  if (r.previousRank === null) return <span className="text-[10px] font-bold uppercase text-sky">New</span>;
  if (r.rankChange > 0) return <span className="flex items-center text-xs font-bold text-lime"><ArrowUp className="h-3.5 w-3.5" aria-hidden />{r.rankChange}<span className="sr-only"> places up</span></span>;
  if (r.rankChange < 0) return <span className="flex items-center text-xs font-bold text-wicket"><ArrowDown className="h-3.5 w-3.5" aria-hidden />{-r.rankChange}<span className="sr-only"> places down</span></span>;
  return <Minus className="h-3.5 w-3.5 text-slate-600" aria-label="No change" />;
}

function Podium({ rows }: { rows: LeaderboardRow[] }) {
  const order = [rows[1], rows[0], rows[2]];
  const heights = ['h-24', 'h-32', 'h-20'];
  const tones = ['from-slate-300/25', 'from-gold/35', 'from-orange-400/25'];
  return (
    <div className="mb-5 grid grid-cols-3 items-end gap-3" aria-label="Top three">
      {order.map((r, i) => r ? (
        <motion.div key={r.userId} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }} className="flex flex-col items-center text-center">
          {r.rank === 1 && <Crown className="mb-1 h-6 w-6 text-gold" aria-hidden />}
          <Avatar name={r.name} color={r.avatarColor} size={r.rank === 1 ? 56 : 44} />
          <div className="mt-1.5 max-w-full truncate text-sm font-bold text-white">{r.name}</div>
          <div className="font-display text-xl font-extrabold text-lime tabular">{r.points}</div>
          <div className={cn('mt-2 grid w-full place-items-center rounded-t-xl bg-gradient-to-t to-transparent font-display text-4xl font-extrabold text-white/80', heights[i], tones[i])}>{r.rank}</div>
        </motion.div>
      ) : <div key={i} />)}
    </div>
  );
}

export default function Leaderboard() {
  const q = useLeaderboard();
  if (q.isLoading) return <div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  if (q.isError) return <ErrorState message="Could not load the leaderboard." onRetry={() => q.refetch()} />;
  const { leaderboard: rows, you } = q.data!;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Leaderboard</h2><p className="text-sm text-slate-400">Updates live as overs are scored.</p></div>
      {rows.length === 0 ? <Card><EmptyState icon={<Trophy className="h-6 w-6" />} title="No scores yet" hint="Make a prediction and be the first on the board once the over completes." /></Card> : (
        <Card className="p-4">
          {rows.length >= 3 && <Podium rows={rows} />}
          <ol className="space-y-1.5">
            {rows.map((r) => (
              <motion.li layout key={r.userId} className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5', r.isYou ? 'border border-lime/40 bg-lime/10' : 'bg-white/[0.04]')}>
                <span className="w-7 text-center font-display text-xl font-bold text-slate-300 tabular">{r.rank}</span>
                <Avatar name={r.name} color={r.avatarColor} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-white">{r.name}{r.isYou && <span className="ml-1.5 text-[10px] font-bold uppercase text-lime">You</span>}</div><div className="text-[11px] text-slate-400">{r.correct} exact · {r.adjacent} close · {r.accuracy}% accuracy{r.streak > 1 && <span className="ml-1.5 inline-flex items-center text-gold"><Flame className="h-3 w-3" aria-hidden />{r.streak}</span>}</div></div>
                <Move r={r} />
                <span className="w-12 text-right font-display text-2xl font-bold text-white tabular">{r.points}</span>
              </motion.li>
            ))}
          </ol>
          {you && !rows.some((r) => r.userId === you.userId) && <p className="mt-3 rounded-lg bg-white/5 p-3 text-center text-sm text-slate-300">Your rank: <b className="text-lime">#{you.rank}</b> with {you.points} pts</p>}
        </Card>
      )}
    </div>
  );
}
