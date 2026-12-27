import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, MessageCircle, Send, ShieldAlert, Timer } from 'lucide-react';
import type { ChatMessageDTO } from '@cricflux/shared';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { useMatch } from '@/store/match';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/ui/primitives';
import { ConnectionBadge } from '@/components/match/primitives';
import { clock, cn, initials } from '@/lib/utils';

export function Avatar({ name, color, size = 32 }: { name: string; color: string; size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-display font-bold text-ink-950" style={{ background: color, width: size, height: size, fontSize: size * 0.42 }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function ChatPanel({ className }: { className?: string }) {
  const token = useAuth((s) => s.token);
  const me = useAuth((s) => s.user);
  const messages = useMatch((s) => s.chat);
  const history = useQuery({ queryKey: ['chat-history'], queryFn: () => api<{ messages: ChatMessageDTO[] }>('/api/matches/demo/chat?limit=60', { auth: false }), staleTime: Infinity });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'warn'; text: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [stick, setStick] = useState(true);
  const [unread, setUnread] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => { if (history.data) for (const m of history.data.messages) useMatch.getState().addChat(m); }, [history.data]);
  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown((c) => c - 1), 1000); return () => clearTimeout(t); }, [cooldown]);

  const list = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const virt = useVirtualizer({ count: list.length, getScrollElement: () => scroller.current, estimateSize: () => 64, overscan: 8, measureElement: (el) => el.getBoundingClientRect().height });

  useLayoutEffect(() => {
    if (stick && list.length) virt.scrollToIndex(list.length - 1, { align: 'end' });
    else if (!stick) setUnread((u) => u + 1);
  }, [list.length]);

  const onScroll = () => {
    const el = scroller.current!;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    setStick(atBottom);
    if (atBottom) setUnread(0);
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const r = await api<{ message: ChatMessageDTO }>('/api/matches/demo/chat', { method: 'POST', body: { text: t } });
      useMatch.getState().addChat(r.message);
      setText('');
      setStick(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) { const s = (err.details as { retryAfterSec?: number } | undefined)?.retryAfterSec ?? 5; setCooldown(s); setNotice({ kind: 'warn', text: err.message }); }
      else if (err instanceof ApiError && err.status === 422) setNotice({ kind: 'error', text: err.message });
      else setNotice({ kind: 'error', text: err instanceof ApiError ? err.message : 'Message failed to send' });
    } finally { setSending(false); }
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="mb-2 flex items-center justify-between px-1"><span className="text-xs text-slate-400">{list.length} message{list.length === 1 ? '' : 's'}</span><ConnectionBadge /></div>
      <div className="relative min-h-0 flex-1 rounded-xl bg-black/15">
        <div ref={scroller} onScroll={onScroll} className="absolute inset-0 overflow-y-auto px-2" role="log" aria-live="polite" aria-label="Fan chat messages">
          {history.isLoading && <div className="space-y-3 p-3"><Skeleton className="h-10" /><Skeleton className="h-10 w-4/5" /><Skeleton className="h-10" /></div>}
          {!history.isLoading && list.length === 0 && <EmptyState icon={<MessageCircle className="h-6 w-6" />} title="Be the first to cheer" hint="Say something about the match. Messages appear instantly for every fan." />}
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((v) => {
              const m = list[v.index];
              const mine = m.userId === me?.id;
              return (
                <div key={m.id} data-index={v.index} ref={virt.measureElement} style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${v.start}px)` }} className="py-1.5">
                  <div className={cn('flex gap-2.5', mine && 'flex-row-reverse')}>
                    <Avatar name={m.userName} color={m.avatarColor} />
                    <div className={cn('max-w-[78%] rounded-2xl px-3 py-2', mine ? 'rounded-tr-sm bg-lime/15' : 'rounded-tl-sm bg-white/7')}>
                      <div className="flex items-baseline gap-2"><span className={cn('text-xs font-bold', mine ? 'text-lime' : 'text-slate-200')}>{mine ? 'You' : m.userName}</span><time className="text-[10px] text-slate-500" dateTime={m.createdAt}>{clock(m.createdAt)}</time></div>
                      <p className="break-words text-sm text-white">{m.text}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {!stick && (
          <button onClick={() => { setStick(true); setUnread(0); virt.scrollToIndex(list.length - 1, { align: 'end' }); }} className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-lime px-3.5 py-1.5 text-xs font-bold text-ink-950 shadow-lg">
            <ArrowDown className="h-3.5 w-3.5" aria-hidden /> {unread > 0 ? `${unread} new` : 'Latest'}
          </button>
        )}
      </div>
      {token ? (
        <form onSubmit={send} className="mt-3 space-y-2">
          {notice && <p role="alert" className={cn('flex items-center gap-2 rounded-lg px-3 py-2 text-xs', notice.kind === 'warn' ? 'bg-gold/10 text-gold' : 'bg-wicket/10 text-wicket')}>{notice.kind === 'warn' ? <Timer className="h-4 w-4 shrink-0" aria-hidden /> : <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />}{notice.text}{cooldown > 0 && ` (${cooldown}s)`}</p>}
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="chat-input">Chat message</label>
            <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Cheer, groan, predict…" autoComplete="off" className="h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-slate-500 focus:border-lime/60 focus:outline-none focus:ring-2 focus:ring-lime/25" />
            <Button type="submit" size="icon" className="h-12 w-12" loading={sending} disabled={!text.trim() || cooldown > 0} aria-label="Send message"><Send className="h-5 w-5" aria-hidden /></Button>
          </div>
          <p className="px-1 text-[10px] text-slate-500">{text.length}/280 · 5 messages per 10 seconds · AI moderation keeps it friendly</p>
        </form>
      ) : (
        <Link to="/login" className="mt-3 block"><Button className="w-full" variant="secondary" type="button">Log in to join the chat</Button></Link>
      )}
    </div>
  );
}
