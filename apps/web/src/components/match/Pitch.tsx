import { motion, useReducedMotion } from 'framer-motion';
import { useMemo } from 'react';
import { Card } from '@/components/ui/primitives';
import { useMatch } from '@/store/match';

const COLORS: Record<string, string> = { four: '#b8ff3d', six: '#ffc53d', wicket: '#ff4d6a', single: '#4cc9ff', double: '#4cc9ff', triple: '#1de9a4', dot: '#7c8aa8', noball: '#fb923c', wide: '#a78bfa', bye: '#2dd4bf', legbye: '#2dd4bf' };

/**
 * Top-down ground. Players are the real striker / non-striker / bowler from the scoreboard.
 * Shot lines come ONLY from simulator-stored shot directions (Ball.shotDirection) of real balls.
 * No fielder positions are drawn because the simulator does not model them.
 */
export function Pitch() {
  const sb = useMatch((s) => s.scoreboard);
  const balls = useMatch((s) => s.balls);
  const reduce = useReducedMotion();
  const R = 150; // boundary radius
  const shots = useMemo(() => balls.filter((b) => b.dir !== null && sb && b.innings === sb.innings && b.over === (sb.currentOver[0]?.over ?? b.over)).slice(-8), [balls, sb]);
  const last = balls[balls.length - 1];
  const lastDir = last?.dir ?? null;
  const ends = { top: 58, bottom: 242 }; // pitch y ends (viewBox 300x300)
  const strikerAtBottom = true;
  return (
    <Card className="overflow-hidden p-4 sm:p-5" aria-label="Pitch and shot map">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-display text-xl font-bold uppercase tracking-wide text-white">Pitch view</h3>
        <span className="text-[11px] text-slate-400">Simulated shot directions</span>
      </div>
      <svg viewBox="0 0 300 300" className="mx-auto aspect-square w-full max-w-[420px]" role="img" aria-label={`Ground view. Striker ${sb?.striker?.name ?? 'unknown'}, non-striker ${sb?.nonStriker?.name ?? 'unknown'}, bowler ${sb?.bowler?.name ?? 'unknown'}.`}>
        <defs>
          <radialGradient id="grass" cx=".5" cy=".5" r=".6"><stop offset="0" stopColor="#176b4a" /><stop offset="1" stopColor="#0d3f2e" /></radialGradient>
          <pattern id="mow" width="300" height="24" patternUnits="userSpaceOnUse"><rect width="300" height="12" fill="#ffffff" opacity=".035" /></pattern>
        </defs>
        <circle cx="150" cy="150" r={R + 10} fill="#0a1426" />
        <circle cx="150" cy="150" r={R} fill="url(#grass)" stroke="#e8f5d0" strokeOpacity=".7" strokeWidth="2.2" strokeDasharray="2 5" />
        <circle cx="150" cy="150" r={R} fill="url(#mow)" />
        <circle cx="150" cy="150" r="78" fill="none" stroke="#e8f5d0" strokeOpacity=".28" strokeWidth="1.2" strokeDasharray="5 5" />
        <rect x="138" y={ends.top} width="24" height={ends.bottom - ends.top} rx="3" fill="#cdb68a" opacity=".92" />
        <rect x="136" y={ends.top + 4} width="28" height="1.5" fill="#fff" opacity=".8" />
        <rect x="136" y={ends.bottom - 6} width="28" height="1.5" fill="#fff" opacity=".8" />
        {[ends.top, ends.bottom].map((y) => [144, 150, 156].map((x) => <rect key={`${y}${x}`} x={x - 1} y={y - (y === ends.top ? 5 : -1)} width="2" height="6" fill="#f6e7c8" />))}

        {shots.map((b, i) => {
          const a = ((b.dir ?? 0) * Math.PI) / 180;
          const len = b.kind === 'four' ? R : b.kind === 'six' ? R + 8 : b.kind === 'dot' ? 40 : b.kind === 'triple' ? 100 : b.kind === 'double' ? 82 : 64;
          const x0 = 150, y0 = strikerAtBottom ? ends.bottom - 8 : ends.top + 8;
          const x1 = x0 + Math.sin(a) * len, y1 = y0 - Math.cos(a) * len;
          const isLast = i === shots.length - 1;
          return (
            <motion.line key={b.seq} x1={x0} y1={y0} x2={x1} y2={y1} stroke={COLORS[b.kind] ?? '#fff'} strokeWidth={b.kind === 'six' || b.kind === 'four' ? 2.6 : 1.6} strokeLinecap="round" opacity={isLast ? 1 : 0.35 + i * 0.05}
              initial={reduce ? false : ({ pathLength: 0 } as never)} animate={{ pathLength: 1 } as never} transition={{ duration: 0.6, ease: 'easeOut' }} />
          );
        })}
        {last && lastDir !== null && (() => {
          const a = (lastDir * Math.PI) / 180;
          const len = last.kind === 'four' ? R : last.kind === 'six' ? R + 8 : 60;
          return <motion.circle key={last.seq} r="5" fill={COLORS[last.kind] ?? '#fff'} initial={reduce ? false : { cx: 150, cy: ends.bottom - 8, opacity: 1 }} animate={{ cx: 150 + Math.sin(a) * len, cy: ends.bottom - 8 - Math.cos(a) * len, opacity: 0.95 }} transition={{ duration: 0.7, ease: 'easeOut' }} />;
        })()}

        {/* players */}
        <Player x={150} y={ends.top - 16} label={sb?.bowler?.name ?? 'Bowler'} color="#ff4d6a" role="Bowler" />
        <Player x={150} y={ends.bottom + 3} label={sb?.striker?.name ?? 'Striker'} color="#b8ff3d" role="Striker" pulse />
        <Player x={168} y={ends.top + 6} label={sb?.nonStriker?.name ?? 'Non-striker'} color="#4cc9ff" role="Non-striker" small />
        <text x="150" y="292" textAnchor="middle" fontSize="8" fill="#7c8aa8">Boundary rope · 30-yard circle · straight = up the pitch</text>
      </svg>
      <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
        {[['four', 'Four'], ['six', 'Six'], ['single', 'Runs'], ['dot', 'Dot'], ['wicket', 'Wicket']].map(([k, l]) => (
          <li key={k} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: COLORS[k] }} />{l}</li>
        ))}
      </ul>
    </Card>
  );
}

function Player({ x, y, label, color, role, pulse, small }: { x: number; y: number; label: string; color: string; role: string; pulse?: boolean; small?: boolean }) {
  const first = label.split(' ').slice(-1)[0];
  return (
    <g>
      {pulse && <circle cx={x} cy={y} r="11" fill={color} opacity=".25"><animate attributeName="r" values="8;15;8" dur="2s" repeatCount="indefinite" /><animate attributeName="opacity" values=".35;0;.35" dur="2s" repeatCount="indefinite" /></circle>}
      <circle cx={x} cy={y} r={small ? 5 : 6.5} fill={color} stroke="#050914" strokeWidth="1.6"><title>{`${role}: ${label}`}</title></circle>
      <text x={x + (small ? 9 : 11)} y={y + 3} fontSize="8.5" fontWeight="700" fill="#fff" stroke="#050914" strokeWidth="2.4" paintOrder="stroke">{first}</text>
    </g>
  );
}
