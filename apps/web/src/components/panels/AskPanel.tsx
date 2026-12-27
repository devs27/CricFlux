import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, Mic, MicOff, RotateCcw, Send, Sparkles, Volume2, VolumeX, ShieldCheck } from 'lucide-react';
import type { AskResponseDetail } from '@cricflux/shared';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Turn { id: number; q: string; a?: AskResponseDetail; error?: string; pending?: boolean }

const SUGGESTED = ['What is the current score?', 'Who is batting right now?', 'Who has taken the most wickets?', 'What was the last over?', 'What is the required run rate?', 'Who is the top scorer?'];

type SR = { start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; lang: string; interimResults: boolean };
const getSR = (): (new () => SR) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

function Typing() {
  return (
    <div className="flex items-center gap-1.5 px-1 py-2" role="status" aria-label="CricFlux AI is looking at the match data">
      {[0, 1, 2].map((i) => <motion.span key={i} className="h-2 w-2 rounded-full bg-lime" animate={{ y: [0, -5, 0], opacity: [0.4, 1, 0.4] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />)}
    </div>
  );
}

function Facts({ facts }: { facts: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(facts).filter(([, v]) => v !== null && v !== undefined);
  if (!entries.length) return null;
  return (
    <div className="mt-2">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1 text-xs font-semibold text-sky hover:underline">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Supporting match data <ChevronDown className={cn('h-3.5 w-3.5 transition', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-black/30 p-3 text-[11px] leading-relaxed text-slate-300">{JSON.stringify(facts, null, 2)}</pre>}
    </div>
  );
}

export function AskPanel({ className }: { className?: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(false);
  const idRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<SR | null>(null);
  const SR = typeof window !== 'undefined' ? getSR() : null;
  const canTTS = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);
  useEffect(() => () => { recRef.current?.stop(); if (canTTS) window.speechSynthesis.cancel(); }, [canTTS]);

  async function ask(question: string, replaceId?: number) {
    const q = question.trim();
    if (!q || busy) return;
    const id = replaceId ?? ++idRef.current;
    setBusy(true);
    setTurns((t) => (replaceId ? t.map((x) => (x.id === id ? { ...x, pending: true, error: undefined } : x)) : [...t, { id, q, pending: true }]));
    setText('');
    try {
      const a = await api<AskResponseDetail>('/api/matches/demo/ask?detail=1', { method: 'POST', body: { question: q }, auth: false });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, a, pending: false } : x)));
      if (speak && canTTS) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(a.answer)); }
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, pending: false, error: e instanceof ApiError ? e.message : 'Something went wrong.' } : x)));
    } finally { setBusy(false); }
  }

  function toggleMic() {
    if (!SR) return;
    if (listening) { recRef.current?.stop(); return; }
    const r = new SR();
    r.lang = 'en-IN'; r.interimResults = false;
    r.onresult = (e) => setText(e.results[0]?.[0]?.transcript ?? ''); // editable before sending
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recRef.current = r; setListening(true); r.start();
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1" role="log" aria-live="polite" aria-label="Ask the Match conversation">
        {turns.length === 0 && (
          <div className="space-y-4 px-1 pt-2 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-lime/12 text-lime"><Sparkles className="h-7 w-7" aria-hidden /></div>
            <div>
              <h3 className="font-display text-2xl font-bold uppercase text-white">Ask the Match</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-400">Answers come only from stored match data. If the data can't answer, the assistant says so instead of guessing.</p>
            </div>
          </div>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-2">
            <div className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-lime/15 px-3.5 py-2 text-sm text-white">{t.q}</p></div>
            <div className="flex justify-start">
              <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white/7 px-3.5 py-2.5 text-sm text-white">
                {t.pending ? <Typing /> : t.error ? (
                  <div className="space-y-2"><p className="text-wicket" role="alert">{t.error}</p><Button size="sm" variant="secondary" onClick={() => ask(t.q, t.id)}><RotateCcw className="h-3.5 w-3.5" aria-hidden /> Retry</Button></div>
                ) : t.a ? (
                  <>
                    <p className="leading-relaxed">{t.a.answer}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <span>{t.a.refused ? 'Declined' : t.a.source === 'LLM' ? 'AI-phrased · numbers verified' : 'From match data'}</span>
                      <span>· {t.a.intent.replace(/_/g, ' ').toLowerCase()}</span>
                    </div>
                    {!t.a.refused && <Facts facts={t.a.facts} />}
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Suggested questions">
        {SUGGESTED.map((s) => <button key={s} onClick={() => ask(s)} disabled={busy} className="shrink-0 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-lime/50 hover:text-lime disabled:opacity-40">{s}</button>)}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <label htmlFor="ask-input" className="sr-only">Ask a question about the match</label>
        <input id="ask-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={listening ? 'Listening…' : 'Ask about the score, players, overs…'} className="h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 text-sm text-white placeholder:text-slate-500 focus:border-lime/60 focus:outline-none focus:ring-2 focus:ring-lime/25" />
        {SR && <Button type="button" variant={listening ? 'danger' : 'secondary'} size="icon" className="h-12 w-12" onClick={toggleMic} aria-pressed={listening} aria-label={listening ? 'Stop voice input' : 'Start voice input'}>{listening ? <MicOff className="h-5 w-5" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}</Button>}
        {canTTS && <Button type="button" variant={speak ? 'outline' : 'secondary'} size="icon" className="h-12 w-12" onClick={() => { setSpeak((s) => !s); window.speechSynthesis.cancel(); }} aria-pressed={speak} aria-label={speak ? 'Turn spoken answers off' : 'Read answers aloud'}>{speak ? <Volume2 className="h-5 w-5" aria-hidden /> : <VolumeX className="h-5 w-5" aria-hidden />}</Button>}
        <Button type="submit" size="icon" className="h-12 w-12" disabled={!text.trim() || busy} loading={busy} aria-label="Send question"><Send className="h-5 w-5" aria-hidden /></Button>
      </form>
      {!SR && <p className="mt-1.5 text-[10px] text-slate-500">Voice input isn't supported in this browser; typing works everywhere.</p>}
    </div>
  );
}
