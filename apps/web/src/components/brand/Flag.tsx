import { useId } from 'react';
import { cn } from '@/lib/utils';

/** Hand-drawn SVG flags (no emoji, so they look identical on every OS). */
export function Flag({ code, className }: { code: string; className?: string }) {
  const id = useId().replace(/:/g, '');
  const common = cn('h-7 w-10 shrink-0 overflow-hidden rounded-[7px] shadow-[0_0_0_1px_rgba(255,255,255,0.18),0_6px_14px_-6px_rgba(0,0,0,0.7)]', className);
  if (code === 'IND') {
    const spokes = Array.from({ length: 24 }, (_, i) => i * 15);
    return (
      <svg viewBox="0 0 30 20" className={common} role="img" aria-label="India flag">
        <rect width="30" height="20" fill="#fff" />
        <rect width="30" height="6.67" fill="#ff9933" />
        <rect y="13.33" width="30" height="6.67" fill="#138808" />
        <circle cx="15" cy="10" r="2.9" fill="none" stroke="#1b3a8c" strokeWidth=".45" />
        {spokes.map((a) => (
          <line key={a} x1="15" y1="10" x2={15 + 2.9 * Math.cos((a * Math.PI) / 180)} y2={10 + 2.9 * Math.sin((a * Math.PI) / 180)} stroke="#1b3a8c" strokeWidth=".22" />
        ))}
        <circle cx="15" cy="10" r=".6" fill="#1b3a8c" />
      </svg>
    );
  }
  if (code === 'AUS') {
    const star = (cx: number, cy: number, r: number, k = 7) => {
      const pts = Array.from({ length: k * 2 }, (_, i) => {
        const rad = i % 2 === 0 ? r : r * 0.42;
        const a = (Math.PI * i) / k - Math.PI / 2;
        return `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
      });
      return <polygon points={pts.join(' ')} fill="#fff" />;
    };
    return (
      <svg viewBox="0 0 30 20" className={common} role="img" aria-label="Australia flag">
        <defs><clipPath id={`c${id}`}><rect width="15" height="10" /></clipPath></defs>
        <rect width="30" height="20" fill="#0b2a7a" />
        <g clipPath={`url(#c${id})`}>
          <rect width="15" height="10" fill="#0b2a7a" />
          <path d="M0 0L15 10M15 0L0 10" stroke="#fff" strokeWidth="2" />
          <path d="M0 0L15 10M15 0L0 10" stroke="#d3202f" strokeWidth=".8" />
          <path d="M7.5 0V10M0 5H15" stroke="#fff" strokeWidth="3.2" />
          <path d="M7.5 0V10M0 5H15" stroke="#d3202f" strokeWidth="1.8" />
        </g>
        {star(7.5, 15.2, 2.4)}
        {star(22.5, 4.2, 1.2, 7)}
        {star(25.2, 8.4, 1.2, 7)}
        {star(22.4, 16.4, 1.2, 7)}
        {star(19.6, 9.6, 1.2, 7)}
        {star(23.2, 10.6, 0.7, 5)}
      </svg>
    );
  }
  return <div className={cn(common, 'grid place-items-center bg-ink-700 text-[10px] font-bold')}>{code}</div>;
}
