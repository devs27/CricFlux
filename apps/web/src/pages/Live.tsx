import { Scoreboard } from '@/components/match/Scoreboard';
import { Pitch } from '@/components/match/Pitch';
import { CommentaryFeed } from '@/components/match/Commentary';
import { PredictionPanel } from '@/components/panels/PredictionPanel';
import { Card } from '@/components/ui/primitives';
import { useMatch } from '@/store/match';
import { Sparkles } from 'lucide-react';

export default function Live() {
  const summaries = useMatch((s) => s.summaries);
  const latest = Object.entries(summaries).sort(([a], [b]) => a.localeCompare(b)).pop();
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        <Scoreboard />
        {latest && (
          <Card className="p-4">
            <h3 className="mb-2 flex items-center gap-2 font-display text-lg font-bold uppercase text-white"><Sparkles className="h-4 w-4 text-lime" aria-hidden /> Innings {latest[0].split('-')[1]} highlights</h3>
            <ol className="space-y-1.5 text-sm text-slate-200">{latest[1].highlights.map((h, i) => <li key={i} className="flex gap-2"><span className="font-display font-bold text-lime">{i + 1}</span>{h}</li>)}</ol>
          </Card>
        )}
        <div className="grid gap-5 lg:grid-cols-2">
          <Pitch />
          <Card className="p-4"><h3 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-white">Live commentary</h3><CommentaryFeed className="max-h-[420px] overflow-y-auto" /></Card>
        </div>
      </div>
      <aside className="space-y-5" aria-label="Over predictions">
        <Card className="p-4"><h3 className="mb-3 font-display text-lg font-bold uppercase tracking-wide text-white">Predict the next over</h3><PredictionPanel compact /></Card>
      </aside>
    </div>
  );
}
