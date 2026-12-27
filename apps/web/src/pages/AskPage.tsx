import { AskPanel } from '@/components/panels/AskPanel';
import { Card } from '@/components/ui/primitives';
export default function AskPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Ask the Match</h2><p className="text-sm text-slate-400">A grounded assistant: it answers from stored match data and refuses what it can't verify.</p></div>
      <Card className="flex h-[calc(100dvh-16rem)] min-h-[460px] flex-col p-4"><AskPanel className="h-full" /></Card>
    </div>
  );
}
