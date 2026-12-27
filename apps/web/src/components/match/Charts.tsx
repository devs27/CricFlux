import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/primitives';
import { useStats } from '@/hooks/queries';
import { useMatch } from '@/store/match';
import { fmt1 } from '@/lib/utils';

const C = { inn1: '#b8ff3d', inn2: '#4cc9ff', grid: 'rgba(255,255,255,0.07)', axis: '#7c8aa8' };
const tip = { contentStyle: { background: '#0b1428', border: '1px solid rgba(255,255,255,.12)', borderRadius: 12, fontSize: 12 }, labelStyle: { color: '#fff', fontWeight: 700 }, cursor: { fill: 'rgba(255,255,255,.04)' } };

function ChartCard({ title, sub, children, label }: { title: string; sub?: string; children: React.ReactNode; label: string }) {
  return (
    <Card className="p-4">
      <div className="mb-3"><h3 className="font-display text-lg font-bold uppercase tracking-wide text-white">{title}</h3>{sub && <p className="text-xs text-slate-400">{sub}</p>}</div>
      <div className="h-56 w-full" role="img" aria-label={label}>{children}</div>
    </Card>
  );
}

/** Every series is computed server-side from stored overs/balls. */
export function StatsCharts() {
  const q = useStats();
  const sb = useMatch((s) => s.scoreboard);
  if (q.isLoading) return <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>;
  if (q.isError) return <ErrorState message="Could not load match statistics." onRetry={() => q.refetch()} />;
  const s = q.data!;
  if (!s.innings.length || s.innings.every((i) => i.perOver.length === 0)) return <Card><EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Charts fill up as overs complete" hint="Runs per over, progression and run-rate comparisons build from real deliveries." /></Card>;
  const perOver = Array.from({ length: Math.max(...s.innings.map((i) => i.perOver.length)) }, (_, k) => {
    const row: Record<string, number | null> = { over: k + 1 };
    for (const i of s.innings) row[`i${i.number}`] = i.perOver[k]?.runs ?? null;
    return row;
  });
  const maxBall = Math.max(...s.innings.map((i) => i.progression[i.progression.length - 1]?.ball ?? 0));
  const prog = Array.from({ length: maxBall + 1 }, (_, b) => {
    const row: Record<string, number | null> = { ball: b };
    for (const i of s.innings) { const p = i.progression.find((x) => x.ball === b); row[`i${i.number}`] = p?.runs ?? null; }
    return row;
  });
  const rr = Array.from({ length: Math.max(...s.innings.map((i) => i.perOver.length)) }, (_, k) => {
    const row: Record<string, number | null> = { over: k + 1 };
    for (const i of s.innings) row[`i${i.number}`] = i.perOver[k] ? Number(i.perOver[k].runRate.toFixed(2)) : null;
    return row;
  });
  const team = (n: number) => s.innings.find((i) => i.number === n)?.team ?? `Inn ${n}`;
  const rrr = sb?.requiredRunRate ?? null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <ChartCard title="Runs per over" sub="Includes extras" label="Bar chart of runs scored in each over for both innings">
        <ResponsiveContainer><BarChart data={perOver} margin={{ left: -18, right: 6, top: 6 }}><CartesianGrid stroke={C.grid} vertical={false} /><XAxis dataKey="over" stroke={C.axis} fontSize={11} /><YAxis stroke={C.axis} fontSize={11} /><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
          {s.innings.map((i) => <Bar key={i.number} dataKey={`i${i.number}`} name={team(i.number)} fill={i.number === 1 ? C.inn1 : C.inn2} radius={[5, 5, 0, 0]} isAnimationActive animationDuration={500} />)}
        </BarChart></ResponsiveContainer>
      </ChartCard>
      <ChartCard title="Score progression" sub="Cumulative runs by legal ball" label="Line chart of cumulative runs by ball for both innings">
        <ResponsiveContainer><AreaChart data={prog} margin={{ left: -18, right: 6, top: 6 }}><CartesianGrid stroke={C.grid} vertical={false} /><XAxis dataKey="ball" stroke={C.axis} fontSize={11} tickFormatter={(v) => `${Math.floor(v / 6)}`} /><YAxis stroke={C.axis} fontSize={11} /><Tooltip {...tip} labelFormatter={(v) => `Ball ${v} (${Math.floor(Number(v) / 6)}.${Number(v) % 6} ov)`} /><Legend wrapperStyle={{ fontSize: 12 }} />
          {s.innings.map((i) => <Area key={i.number} type="monotone" dataKey={`i${i.number}`} name={team(i.number)} stroke={i.number === 1 ? C.inn1 : C.inn2} fill={i.number === 1 ? C.inn1 : C.inn2} fillOpacity={0.12} strokeWidth={2.4} dot={false} connectNulls={false} />)}
        </AreaChart></ResponsiveContainer>
      </ChartCard>
      <ChartCard title="Run rate comparison" sub={s.currentRunRate !== null ? `Current run rate ${fmt1(s.currentRunRate)}${rrr ? ` · required ${fmt1(rrr)}` : ''}` : undefined} label="Line chart comparing cumulative run rate per over across innings">
        <ResponsiveContainer><LineChart data={rr} margin={{ left: -18, right: 6, top: 6 }}><CartesianGrid stroke={C.grid} vertical={false} /><XAxis dataKey="over" stroke={C.axis} fontSize={11} /><YAxis stroke={C.axis} fontSize={11} domain={[0, 'auto']} /><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
          {rrr && <ReferenceLine y={rrr} stroke="#ff4d6a" strokeDasharray="5 4" label={{ value: 'Required', fill: '#ff4d6a', fontSize: 11, position: 'insideTopRight' }} />}
          {s.innings.map((i) => <Line key={i.number} type="monotone" dataKey={`i${i.number}`} name={team(i.number)} stroke={i.number === 1 ? C.inn1 : C.inn2} strokeWidth={2.4} dot={{ r: 2 }} connectNulls={false} />)}
        </LineChart></ResponsiveContainer>
      </ChartCard>
      <ChartCard title="Innings comparison" sub="Cumulative runs after each over" label="Area chart comparing cumulative runs per over between the two innings">
        <ResponsiveContainer><AreaChart data={s.comparison} margin={{ left: -18, right: 6, top: 6 }}><CartesianGrid stroke={C.grid} vertical={false} /><XAxis dataKey="over" stroke={C.axis} fontSize={11} /><YAxis stroke={C.axis} fontSize={11} /><Tooltip {...tip} /><Legend wrapperStyle={{ fontSize: 12 }} />
          {s.innings.map((i) => <Area key={i.number} type="stepAfter" dataKey={`inn${i.number}`} name={team(i.number)} stroke={i.number === 1 ? C.inn1 : C.inn2} fill={i.number === 1 ? C.inn1 : C.inn2} fillOpacity={0.14} strokeWidth={2} connectNulls={false} />)}
        </AreaChart></ResponsiveContainer>
      </ChartCard>
      <Card className="p-4">
        <h3 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-white">Batting performance</h3>
        <div className="space-y-2">{s.battingPerformance.slice(0, 5).map((b, i) => (<div key={`${b.name}${b.innings}`}>
          <div className="flex justify-between text-xs"><span className="font-semibold text-slate-100">{i + 1}. {b.name} <span className="text-slate-500">{b.team}</span></span><span className="tabular text-slate-300">{b.runs} ({b.balls}) · SR {b.strikeRate.toFixed(1)}</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-gradient-to-r from-lime to-emerald transition-all duration-700" style={{ width: `${Math.min(100, (b.runs / Math.max(1, s.battingPerformance[0].runs)) * 100)}%` }} /></div></div>))}</div>
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-white">Bowling &amp; partnerships</h3>
        <table className="w-full text-sm"><thead className="text-[10px] uppercase tracking-widest text-slate-500"><tr><th className="py-1 text-left">Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead>
          <tbody>{s.bowlingPerformance.slice(0, 4).map((b) => (<tr key={`${b.name}${b.innings}`} className="border-t border-white/6 text-center tabular"><td className="py-1.5 text-left font-medium text-slate-100">{b.name}</td><td>{b.overs}</td><td>{b.runs}</td><td className="font-bold text-lime">{b.wickets}</td><td>{fmt1(b.economy)}</td></tr>))}</tbody></table>
        <div className="mt-3 border-t border-white/8 pt-2 text-xs text-slate-400">{s.partnerships.slice(0, 3).map((p) => (<div key={`${p.innings}${p.pair}`} className="flex justify-between py-0.5"><span className="truncate pr-2">{p.pair}</span><span className="tabular text-slate-200">{p.runs} ({p.balls})</span></div>))}</div>
      </Card>
    </div>
  );
}
