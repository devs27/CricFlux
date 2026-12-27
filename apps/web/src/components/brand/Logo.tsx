import { cn } from '@/lib/utils';

/** Original CricFlux mark: a ball in motion with a flux trail, drawn from scratch. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn('h-9 w-9', className)} role="img" aria-label="CricFlux logo">
      <defs>
        <linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d6ff85" />
          <stop offset="0.55" stopColor="#b8ff3d" />
          <stop offset="1" stopColor="#1de9a4" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="13" fill="#0b1428" stroke="rgba(255,255,255,.12)" />
      <path d="M6 31c7 0 10-3 15-3" stroke="url(#lg1)" strokeWidth="2.6" strokeLinecap="round" opacity=".55" />
      <path d="M8 24c6 0 8-2 12-2" stroke="url(#lg1)" strokeWidth="2.2" strokeLinecap="round" opacity=".35" />
      <circle cx="30" cy="22" r="11" fill="url(#lg1)" />
      <path d="M22.5 16.5c3.5 2.2 4.5 6 3 10" stroke="#08101f" strokeWidth="1.7" strokeLinecap="round" fill="none" />
      <path d="M36 15.5c-3.2 1.6-4.8 5-3.6 9" stroke="#08101f" strokeWidth="1.7" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!compact && (
        <span className="font-display text-[26px] font-extrabold leading-none tracking-wide text-white">
          Cric<span className="text-gradient-lime">Flux</span>
        </span>
      )}
    </span>
  );
}
