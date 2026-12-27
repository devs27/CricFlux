import { useState } from 'react';
import { ClipboardList, Sparkles } from 'lucide-react';
import { useScorecard } from '@/hooks/queries';
import type { InningsCard } from '@/hooks/types';
import { StatsCharts } from '@/components/match/Charts';
import { Badge, Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives';
import { cn, fmt1, fmtSr } from '@/lib/utils';

function Table({ children, label }: { children: React.ReactNode; label: string }) {
  return <div className="-mx-1 overflow-x-auto px-1"><table className="w-full min-w-[480px] text-sm" aria-label={label}>{children}</table></div>;
}
const th = 'px-2 py-2 text-right text-[10px] font-bold uppercase tracking-widest text-slate-500 first:text-left';
const td = 'px-2 py-2.5 text-right tabular text-slate-200 first:text-left';

function InningsView({ inn }: { inn: InningsCard }) {
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-2xl font-extrabold uppercase text-white" style={{ color: inn.team.color }}>{inn.team.name}</h3>
          <div className="font-display text-3xl font-extrabold text-white tabular">{inn.runs}/{inn.wickets} <span className="text-base font-semibold text-slate-400">({inn.overs} ov) · RR {fmt1(inn.runRate)}</span></div>
        </div>
        {inn.target && <p className="mb-2 text-xs text-slate-400">Target {inn.target}</p>}
        <Table label={`${inn.team.name} batting`}>
          <thead><tr><th className={th}>Batter</th><th className={th}>R</th><th className={th}>B</th><th className={th}>4s</th><th className={th}>6s</th><th className={th}>SR</th></tr></thead>
          <tbody>
            {inn.batting.map((b) => (
              <tr key={b.id} className="border-t border-white/6">
                <td className={cn(td, 'font-semibold')}><span className="text-white">{b.name}{b.onStrike && <span className="text-lime"> *</span>}</span><span className="block text-[11px] font-normal text-slate-500">{b.dismissal}</span></td>
                <td className={cn(td, 'font-bold text-white')}>{b.runs}</td><td className={td}>{b.balls}</td><td className={td}>{b.fours}</td><td className={td}>{b.sixes}</td><td className={td}>{fmtSr(b.strikeRate)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-2 text-xs text-slate-400">Extras {inn.extras.total} (w {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})</p>
        {inn.yetToBat.length > 0 && <p className="mt-1 text-xs text-slate-500">Yet to bat: {inn.yetToBat.join(', ')}</p>}
      </Card>
      <Card className="p-4">
        <h4 className="mb-2 font-display text-lg font-bold uppercase text-white">Bowling</h4>
        <Table label="Bowling figures">
          <thead><tr><th className={th}>Bowler</th><th className={th}>O</th><th className={th}>R</th><th className={th}>W</th><th className={th}>Econ</th></tr></thead>
          <tbody>{inn.bowling.map((b) => <tr key={b.id} className="border-t border-white/6"><td className={cn(td, 'font-semibold text-white')}>{b.name}</td><td className={td}>{b.overs}</td><td className={td}>{b.runs}</td><td className={cn(td, 'font-bold text-white')}>{b.wickets}</td><td className={td}>{fmt1(b.economy)}</td></tr>)}</tbody>
        </Table>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <h4 className="mb-2 font-display text-lg font-bold uppercase text-white">Fall of wickets</h4>
          {inn.fallOfWickets.length ? <ul className="space-y-1.5 text-sm">{inn.fallOfWickets.map((f) => <li key={f.wicket} className="flex justify-between gap-3"><span className="text-slate-200">{f.wicket}. {f.batter}</span><span className="tabular text-slate-400">{f.score} ({f.over} ov)</span></li>)}</ul> : <p className="text-sm text-slate-500">No wickets yet.</p>}
        </Card>
        <Card className="p-4">
          <h4 className="mb-2 font-display text-lg font-bold uppercase text-white">Partnerships</h4>
          {inn.partnerships.length ? <ul className="space-y-1.5 text-sm">{inn.partnerships.map((p, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate text-slate-200">{p.batter1} & {p.batter2}</span><span className="tabular text-slate-400">{p.runs} ({p.balls})</span></li>)}</ul> : <p className="text-sm text-slate-500">Building…</p>}
        </Card>
      </div>
      {inn.summary && (
        <Card className="p-4">
          <h4 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Sparkles className="h-4 w-4 text-lime" aria-hidden /> Innings highlights <Badge tone={inn.summary.source === 'LLM' ? 'lime' : 'neutral'}>{inn.summary.source === 'LLM' ? 'AI-written · verified' : 'From match data'}</Badge></h4>
          <ol className="space-y-1.5 text-sm text-slate-200">{inn.summary.highlights.map((h, i) => <li key={i} className="flex gap-2"><span className="font-display font-bold text-lime">{i + 1}</span>{h}</li>)}</ol>
        </Card>
      )}
    </div>
  );
}

export default function ScorecardPage() {
  const [cycle, setCycle] = useState<number | undefined>();
  const [tab, setTab] = useState(1);
  const q = useScorecard(cycle);
  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-12" /><Skeleton className="h-96" /></div>;
  if (q.isError) return <ErrorState message="Could not load the scorecard." onRetry={() => q.refetch()} />;
  const sc = q.data!;
  const inn = sc.innings.find((i) => i.number === tab) ?? sc.innings[0];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Scorecard</h2><p className="text-sm text-slate-400">Match {sc.cycleNumber} · {sc.result ?? sc.status.toLowerCase().replace('_', ' ')} · simulated</p></div>
        {sc.cycles.length > 1 && (
          <label className="text-xs text-slate-400">Match
            <select value={cycle ?? sc.cycleNumber} onChange={(e) => setCycle(Number(e.target.value))} className="ml-2 h-10 rounded-lg border border-white/10 bg-ink-800 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-lime/30">
              {sc.cycles.map((c) => <option key={c.cycleNumber} value={c.cycleNumber}>#{c.cycleNumber} {c.result ? `· ${c.result}` : '· live'}</option>)}
            </select>
          </label>
        )}
      </div>
      {!sc.innings.length ? <Card><EmptyState icon={<ClipboardList className="h-6 w-6" />} title="Match about to start" hint="The first delivery arrives in moments." /></Card> : (
        <>
          <div role="tablist" aria-label="Innings" className="flex gap-2">
            {sc.innings.map((i) => <button key={i.number} role="tab" aria-selected={inn?.number === i.number} onClick={() => setTab(i.number)} className={cn('rounded-xl border px-4 py-2 text-sm font-bold', inn?.number === i.number ? 'border-lime/50 bg-lime/10 text-lime' : 'border-white/10 text-slate-300 hover:bg-white/5')}>{i.team.code} {i.runs}/{i.wickets}</button>)}
          </div>
          {inn && <InningsView inn={inn} />}
        </>
      )}
      <StatsCharts />
    </div>
  );
}
