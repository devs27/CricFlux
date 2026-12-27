import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useMatch } from '@/store/match';
import { cn } from '@/lib/utils';

const THEME = {
  four: { text: 'text-lime', glow: 'from-lime/30', ring: 'border-lime' },
  six: { text: 'text-gold', glow: 'from-gold/35', ring: 'border-gold' },
  wicket: { text: 'text-wicket', glow: 'from-wicket/35', ring: 'border-wicket' },
};

/** Full-width banner celebrating a four, six or wicket. Purely driven by real ball events. */
export function Celebration() {
  const c = useMatch((s) => s.celebration);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!c) return;
    const t = setTimeout(() => useMatch.getState().set({ celebration: null }), 2300);
    return () => clearTimeout(t);
  }, [c]);
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit]" aria-live="assertive" role="status">
      <AnimatePresence>
        {c && (
          <motion.div key={c.id} className="absolute inset-0 grid place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            <div className={cn('absolute inset-0 bg-gradient-to-b to-transparent', THEME[c.kind].glow)} />
            {!reduce && c.kind !== 'wicket' && <Burst kind={c.kind} />}
            {!reduce && <motion.div className={cn('absolute h-40 w-40 rounded-full border-2', THEME[c.kind].ring)} initial={{ scale: 0.3, opacity: 0.9 }} animate={{ scale: 5, opacity: 0 }} transition={{ duration: 1.1, ease: 'easeOut' }} />}
            <motion.div
              className="relative text-center"
              initial={reduce ? false : { scale: 2.4, opacity: 0, rotate: c.kind === 'wicket' ? -6 : 0 }}
              animate={reduce ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1, rotate: 0, x: c.kind === 'wicket' ? [0, -10, 10, -6, 6, 0] : 0 }}
              transition={{ type: 'spring', stiffness: 360, damping: 18 }}
            >
              <div className={cn('font-display text-6xl font-extrabold italic tracking-wider drop-shadow-[0_6px_30px_rgba(0,0,0,0.6)] sm:text-7xl', THEME[c.kind].text)}>{c.title}</div>
              <div className="mt-1 rounded-full bg-ink-950/70 px-4 py-1 text-sm font-semibold text-white backdrop-blur">{c.sub}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Burst({ kind }: { kind: 'four' | 'six' }) {
  const n = kind === 'six' ? 26 : 14;
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const d = 110 + ((i * 37) % 90);
        return (
          <motion.span
            key={i}
            className={cn('absolute h-2.5 w-2.5 rounded-sm', kind === 'six' ? (i % 2 ? 'bg-gold' : 'bg-white') : i % 2 ? 'bg-lime' : 'bg-emerald')}
            initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            animate={{ x: Math.cos(a) * d, y: Math.sin(a) * d, opacity: 0, scale: 0.4, rotate: 240 }}
            transition={{ duration: 1.2 + (i % 4) * 0.12, ease: 'easeOut' }}
          />
        );
      })}
    </>
  );
}
