import { motion } from 'framer-motion';
import type { BatterLine, Scoreboard as SB } from '@cricflux/shared';
import { useMatch } from '@/store/match';
import { Card, Skeleton } from '@/components/ui/primitives';
import { Flag } from '@/components/brand/Flag';
import { BallChip } from './BallChip';
import { Celebration } from './Celebration';
import { LiveDot, ProgressBar, RollingNumber, SimBadge } from './primitives';
import { fmt1, fmtSr } from '@/lib/utils';

export function ScoreboardSkeleton() {
  return (
    <Card className="space-y-4 p-6" aria-busy="true" aria-label="Loading scoreboard">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-20 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <div className="grid grid-cols-2 gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      <Skeleton className="h-10 w-full" />
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</div>
      <div className="font-display text-2xl font-bold leading-tight text-white tabular">{value}</div>
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}

function BatterRow({ b, strike }: { b: BatterLine | null; strike: boolean }) {
  if (!b) return <div className="h-10" />;
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
      <span className={`h-2 w-2 rounded-full ${strike ? 'bg-lime shadow-[0_0_10px_2px_rgb(184_255_61/0.7)]' : 'bg-white/15'}`} aria-label={strike ? 'On strike' : 'Non-striker'} role="img" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-white">{b.name}{strike && <span className="ml-1 text-lime">*</span>}</div>
        <div className="text-[11px] text-slate-400">{b.fours} fours · {b.sixes} sixes · SR {fmtSr(b.strikeRate)}</div>
      </div>
      <div className="text-right">
        <span className="font-display text-2xl font-bold text-white tabular"><RollingNumber value={b.runs} /></span>
        <span className="ml-1 text-xs text-slate-400 tabular">({b.balls})</span>
      </div>
    </div>
  );
}

export function Scoreboard() {
  const sb = useMatch((s) => s.scoreboard);
  if (!sb) return <ScoreboardSkeleton />;
  return <ScoreboardView sb={sb} />;
}

export function ScoreboardView({ sb }: { sb: SB }) {
  const chasing = sb.target !== null;
  const progress = chasing && sb.target ? (sb.runs / sb.target) * 100 : (sb.legalBalls / 120) * 100;
  const other = sb.firstInnings;
  const live = sb.status === 'LIVE';
  return (
    <Card className="relative overflow-hidden p-4 sm:p-6" aria-label="Live scoreboard">
      <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-lime/10 blur-3xl" />
      <Celebration />
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {live ? <LiveDot /> : <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-widest text-slate-300">{sb.status === 'COMPLETED' ? 'Full time' : 'Innings break'}</span>}
          <SimBadge />
        </div>
        <div className="text-xs font-semibold text-slate-400">T20 · Match {sb.cycleNumber} · Innings {sb.innings}</div>
      </div>

      <div className="relative mt-5 grid items-end gap-5 lg:grid-cols-[1fr_auto]">
        <div>
          <div className="flex items-center gap-3">
            <Flag code={sb.battingTeam.code} className="h-9 w-[3.25rem]" />
            <div>
              <div className="font-display text-2xl font-bold uppercase tracking-wide text-white sm:text-3xl">{sb.battingTeam.name}</div>
              <div className="text-xs font-semibold uppercase tracking-widest text-lime">Batting</div>
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-3" aria-live="polite">
            <span className="font-display text-[84px] font-extrabold leading-[0.9] text-white sm:text-[112px]"><RollingNumber value={sb.runs} /></span>
            <span className="font-display text-5xl font-bold text-slate-400 sm:text-6xl">/</span>
            <span className="font-display text-6xl font-extrabold text-lime sm:text-7xl"><RollingNumber value={sb.wickets} /></span>
            <span className="ml-2 font-display text-3xl font-semibold text-slate-300 tabular">(<RollingNumber value={sb.overs} />)</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2">
          <Stat label="Run rate" value={fmt1(sb.runRate)} sub="runs per over" />
          {chasing ? <Stat label="Required" value={sb.requiredRunRate === null ? '–' : fmt1(sb.requiredRunRate)} sub={sb.runsRequired !== null ? `${sb.runsRequired} off ${sb.ballsRemaining}` : undefined} /> : <Stat label="Overs left" value={String(Math.floor(sb.ballsRemaining / 6)) + '.' + (sb.ballsRemaining % 6)} sub="of 20" />}
          {chasing && <Stat label="Target" value={String(sb.target)} sub={`Innings 2`} />}
        </div>
      </div>

      <div className="relative mt-4 space-y-2">
        <div className="flex items-center justify-between gap-3 text-sm">
          <p className="font-semibold text-white" data-testid="status-text">{sb.statusText}</p>
          {other && <p className="flex items-center gap-1.5 text-xs text-slate-400"><Flag code={other.teamCode} className="h-4 w-6 rounded-[3px]" /> {other.teamCode} {other.runs}/{other.wickets} ({other.overs})</p>}
        </div>
        <ProgressBar value={progress} tone={chasing && (sb.requiredRunRate ?? 0) > sb.runRate + 3 ? 'red' : 'lime'} />
        {sb.toss && <p className="text-xs text-slate-500">{sb.toss}</p>}
      </div>

      {live && (
        <div className="relative mt-5 grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <BatterRow b={sb.striker} strike />
            <BatterRow b={sb.nonStriker} strike={false} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Bowler</div>
                <div className="truncate text-sm font-semibold text-white">{sb.bowler?.name ?? '–'}</div>
              </div>
              {sb.bowler && <div className="text-right font-display text-2xl font-bold tabular text-white">{sb.bowler.wickets}-{sb.bowler.runs}<span className="ml-1.5 text-xs font-sans font-medium text-slate-400">{sb.bowler.overs} ov · Econ {fmt1(sb.bowler.economy)}</span></div>}
            </div>
            <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2.5">
              <div className="min-w-0"><div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Partnership</div><div className="truncate text-sm text-slate-300">{sb.partnership ? `${sb.partnership.batter1} & ${sb.partnership.batter2}` : '–'}</div></div>
              {sb.partnership && <div className="font-display text-2xl font-bold tabular text-white">{sb.partnership.runs}<span className="ml-1 text-xs font-sans font-medium text-slate-400">({sb.partnership.balls})</span></div>}
            </div>
            {sb.freeHit && <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-orange-400/40 bg-orange-500/15 px-3 py-2 text-center text-sm font-extrabold uppercase tracking-widest text-orange-300">Free hit</motion.div>}
          </div>
        </div>
      )}

      <div className="relative mt-5">
        <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-slate-400">
          <span>This over</span><span>Recent deliveries</span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-h-11 items-center gap-1.5" aria-label="This over">
            {sb.currentOver.length === 0 && <span className="text-xs text-slate-500">New over about to begin</span>}
            {sb.currentOver.map((b) => <BallChip key={b.seq} label={b.label} kind={b.kind} />)}
          </div>
          <div className="no-scrollbar flex max-w-[55%] items-center gap-1 overflow-x-auto" aria-label="Recent deliveries">
            {sb.recent.slice(-10).map((b) => <BallChip key={b.seq} label={b.label} kind={b.kind} size="sm" />)}
          </div>
        </div>
      </div>
    </Card>
  );
}
