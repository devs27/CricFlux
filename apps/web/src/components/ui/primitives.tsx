import { forwardRef, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(({ className, ...p }, ref) => (
  <div ref={ref} className={cn('card-premium rounded-2xl', className)} {...p} />
));
Card.displayName = 'Card';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />;
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(({ className, invalid, ...p }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(
      'h-12 w-full rounded-xl border bg-white/5 px-4 text-[15px] text-white placeholder:text-slate-500 transition focus:border-lime/60 focus:bg-white/8 focus:outline-none focus:ring-2 focus:ring-lime/25 disabled:opacity-50',
      invalid ? 'border-wicket/70' : 'border-white/10',
      className,
    )}
    {...p}
  />
));
Input.displayName = 'Input';

export function Badge({ className, tone = 'neutral', children }: { className?: string; tone?: 'neutral' | 'lime' | 'red' | 'gold' | 'sky'; children: ReactNode }) {
  const tones = {
    neutral: 'bg-white/8 text-slate-200 border-white/10',
    lime: 'bg-lime/12 text-lime border-lime/30',
    red: 'bg-wicket/15 text-wicket border-wicket/35',
    gold: 'bg-gold/15 text-gold border-gold/35',
    sky: 'bg-sky/15 text-sky border-sky/35',
  };
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

export function Switch({ checked, onCheckedChange, label, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      aria-label={label}
      disabled={disabled}
      className="relative h-7 w-12 shrink-0 rounded-full border border-white/10 bg-white/10 transition data-[state=checked]:bg-lime disabled:opacity-50"
    >
      <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-6 data-[state=checked]:bg-ink-950" />
    </SwitchPrimitive.Root>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center" role="status">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/6 text-lime">{icon}</div>
      <p className="font-display text-xl font-bold tracking-wide text-white">{title}</p>
      {hint && <p className="max-w-xs text-sm text-slate-400">{hint}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="alert">
      <p className="text-sm text-wicket">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10">
          Try again
        </button>
      )}
    </div>
  );
}
