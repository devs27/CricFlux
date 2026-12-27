import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

const STYLE: Record<string, string> = {
  dot: 'bg-white/8 text-slate-400 border-white/10',
  single: 'bg-sky/15 text-sky border-sky/30',
  double: 'bg-sky/25 text-sky border-sky/40',
  triple: 'bg-emerald/20 text-emerald border-emerald/40',
  four: 'bg-lime text-ink-950 border-lime shadow-[0_0_18px_-2px_rgb(184_255_61/0.7)]',
  six: 'bg-gradient-to-br from-gold to-[#ff8a3d] text-ink-950 border-gold shadow-[0_0_22px_-2px_rgb(255_197_61/0.8)]',
  wicket: 'bg-wicket text-white border-wicket shadow-[0_0_20px_-2px_rgb(255_77_106/0.8)]',
  wide: 'bg-violet-500/20 text-violet-300 border-violet-400/40',
  noball: 'bg-orange-500/20 text-orange-300 border-orange-400/40',
  bye: 'bg-teal-500/20 text-teal-300 border-teal-400/40',
  legbye: 'bg-teal-500/20 text-teal-300 border-teal-400/40',
};

export const KIND_NAME: Record<string, string> = {
  dot: 'Dot ball', single: 'Single', double: 'Two runs', triple: 'Three runs', four: 'Four', six: 'Six', wicket: 'Wicket', wide: 'Wide', noball: 'No ball', bye: 'Byes', legbye: 'Leg byes',
};

export function BallChip({ label, kind, size = 'md', animate = false }: { label: string; kind: string; size?: 'sm' | 'md' | 'lg'; animate?: boolean }) {
  const sizes = { sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-sm', lg: 'h-11 w-11 text-base' };
  return (
    <motion.span
      layout
      initial={animate ? { scale: 0.2, opacity: 0, y: 10 } : false}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 500, damping: 24 }}
      role="img"
      aria-label={KIND_NAME[kind] ?? kind}
      className={cn('inline-grid shrink-0 place-items-center rounded-full border font-display font-extrabold', sizes[size], STYLE[kind] ?? STYLE.dot)}
    >
      {label}
    </motion.span>
  );
}
