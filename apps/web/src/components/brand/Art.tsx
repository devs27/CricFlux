import { useId } from 'react';
import { cn } from '@/lib/utils';

export function CricketBall({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden>
      <defs>
        <radialGradient id={`b${id}`} cx=".35" cy=".3" r=".85">
          <stop offset="0" stopColor="#ff6a5c" /><stop offset=".55" stopColor="#c4121f" /><stop offset="1" stopColor="#6b0710" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="54" fill={`url(#b${id})`} />
      <path d="M22 30c22 14 22 46 0 60" stroke="#f6e7c8" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeDasharray="1 5.6" />
      <path d="M98 30c-22 14-22 46 0 60" stroke="#f6e7c8" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeDasharray="1 5.6" />
      <path d="M26 24c24 16 24 56 0 72" stroke="#f6e7c8" strokeWidth="1.2" fill="none" opacity=".7" />
      <path d="M94 24c-24 16-24 56 0 72" stroke="#f6e7c8" strokeWidth="1.2" fill="none" opacity=".7" />
      <ellipse cx="44" cy="34" rx="16" ry="9" fill="#fff" opacity=".18" transform="rotate(-30 44 34)" />
    </svg>
  );
}

export function Bat({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 240" className={className} aria-hidden>
      <defs>
        <linearGradient id="bat1" x1="0" x2="1"><stop offset="0" stopColor="#e9c48a" /><stop offset=".5" stopColor="#f6dcae" /><stop offset="1" stopColor="#c89a58" /></linearGradient>
      </defs>
      <rect x="33" y="0" width="14" height="70" rx="7" fill="#1b2230" />
      <rect x="33" y="14" width="14" height="4" fill="#b8ff3d" opacity=".9" /><rect x="33" y="26" width="14" height="4" fill="#b8ff3d" opacity=".5" />
      <path d="M26 66h28l8 26v128a12 12 0 01-12 12H30a12 12 0 01-12-12V92z" fill="url(#bat1)" />
      <path d="M40 76v150" stroke="#b78344" strokeWidth="1.2" opacity=".6" />
    </svg>
  );
}

export function Stumps({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 70 120" className={className} aria-hidden>
      {[12, 32, 52].map((x) => (<rect key={x} x={x} y="14" width="6" height="104" rx="3" fill="#f4e3bd" />))}
      <rect x="8" y="9" width="24" height="5" rx="2.5" fill="#b8ff3d" /><rect x="34" y="9" width="24" height="5" rx="2.5" fill="#b8ff3d" />
    </svg>
  );
}

/** Night stadium silhouette with floodlights, used behind hero sections. */
export function Stadium({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 360" className={cn('w-full', className)} preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="st1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0f1a33" /><stop offset="1" stopColor="#050914" /></linearGradient>
        <radialGradient id="beam" cx=".5" cy="0" r="1"><stop offset="0" stopColor="#d6ff85" stopOpacity=".55" /><stop offset="1" stopColor="#d6ff85" stopOpacity="0" /></radialGradient>
        <linearGradient id="turf" x1="0" x2="1"><stop offset="0" stopColor="#0d3b2c" /><stop offset=".5" stopColor="#12553d" /><stop offset="1" stopColor="#0d3b2c" /></linearGradient>
      </defs>
      {[160, 600, 1040].map((x) => (<g key={x}>
        <polygon points={`${x - 20},40 ${x + 20},40 ${x + 260},330 ${x - 260},330`} fill="url(#beam)" opacity=".45" />
        <rect x={x - 3} y="40" width="6" height="200" fill="#223153" />
        <rect x={x - 38} y="26" width="76" height="22" rx="4" fill="#1b2a4d" stroke="#324a7d" />
        {[-26, -9, 9, 26].map((o) => (<circle key={o} cx={x + o} cy="37" r="4" fill="#f6ffd1" />))}
      </g>))}
      <path d="M0 250C180 205 420 188 600 188s420 17 600 62v110H0z" fill="url(#st1)" />
      <path d="M0 262C180 222 420 208 600 208s420 14 600 54v98H0z" fill="#0a1426" />
      <ellipse cx="600" cy="308" rx="430" ry="46" fill="url(#turf)" opacity=".85" />
      <rect x="578" y="292" width="44" height="30" rx="3" fill="#c8b27a" opacity=".55" />
      {Array.from({ length: 70 }, (_, i) => (<circle key={i} cx={30 + ((i * 53) % 1140)} cy={214 + ((i * 37) % 28)} r="1.6" fill="#7c93c9" opacity={0.15 + ((i * 7) % 5) / 12} />))}
    </svg>
  );
}
