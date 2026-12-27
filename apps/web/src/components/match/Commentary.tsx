import { AnimatePresence, motion } from 'framer-motion';
import { Mic2, Sparkles, Bot } from 'lucide-react';
import { useMatch } from '@/store/match';
import { Card, EmptyState, Skeleton } from '@/components/ui/primitives';
import { BallChip } from './BallChip';
import { cn } from '@/lib/utils';

/** Newest-first ball-by-ball feed. Text arrives asynchronously, so each row shows a placeholder until its AI line lands. */
export function CommentaryFeed({ className, max = 40 }: { className?: string; max?: number }) {
  const balls = useMatch((s) => s.balls);
  const commentary = useMatch((s) => s.commentary);
  const sb = useMatch((s) => s.scoreboard);
  const items = balls.slice(-max).reverse();
  return (
    <Card className={cn('flex flex-col overflow-hidden', className)} aria-label="Ball by ball commentary">
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
        <h3 className="flex items-center gap-2 font-display text-xl font-bold uppercase tracking-wide text-white"><Mic2 className="h-5 w-5 text-lime" aria-hidden /> Commentary</h3>
        <span className="flex items-center gap-1 text-[11px] text-slate-400"><Sparkles className="h-3.5 w-3.5 text-lime" aria-hidden /> AI-written from stored ball data</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2" role="log" aria-live="polite" aria-relevant="additions">
        {items.length === 0 && <EmptyState icon={<Mic2 className="h-6 w-6" />} title="Waiting for the next ball" hint="Commentary appears here the moment a delivery is bowled." />}
        <AnimatePresence initial={false}>
          {items.map((b) => {
            const c = commentary[b.seq];
            return (
              <motion.div key={b.seq} layout initial={{ opacity: 0, y: -18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                className={cn('flex gap-3 rounded-xl px-2.5 py-2.5', b.isWicket && 'bg-wicket/8', b.kind === 'six' && 'bg-gold/8', b.kind === 'four' && 'bg-lime/6')}>
                <div className="flex w-12 shrink-0 flex-col items-center gap-1">
                  <span className="font-display text-sm font-bold text-slate-400 tabular">{b.over - 1}.{overBallNo(b)}</span>
                  <BallChip label={b.label} kind={b.kind} size="sm" animate />
                </div>
                <div className="min-w-0 flex-1 text-sm leading-relaxed">
                  {c ? <p className="text-slate-100">{c.text}</p> : <Skeleton className="mt-1 h-4 w-4/5" />}
                  <div className="mt-1 flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
                    <span>{b.striker} v {b.bowler}</span>
                    {c && <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5', c.source === 'LLM' ? 'bg-lime/10 text-lime' : 'bg-white/6 text-slate-400')}>{c.source === 'LLM' ? <><Bot className="h-3 w-3" aria-hidden />AI</> : 'Auto'}</span>}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {sb && items.length > 0 && <p className="px-3 py-3 text-center text-[11px] text-slate-600">Showing the latest {items.length} deliveries</p>}
      </div>
    </Card>
  );
}

function overBallNo(b: { seq: number }) {
  const balls = useMatch.getState().balls;
  // legal balls completed in this over up to and including this delivery
  const me = balls.find((x) => x.seq === b.seq);
  if (!me) return 0;
  return balls.filter((x) => x.innings === me.innings && x.over === me.over && x.seq <= me.seq && x.legal).length;
}
