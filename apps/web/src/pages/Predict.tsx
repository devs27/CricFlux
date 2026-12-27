import { PredictionPanel } from '@/components/panels/PredictionPanel';
import { Card } from '@/components/ui/primitives';
export default function Predict() {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Predict the over</h2><p className="text-sm text-slate-400">Guess how many runs the next over will produce. Exact bucket earns 10 points, an adjacent bucket earns 3.</p></div>
      <Card className="p-4"><PredictionPanel /></Card>
    </div>
  );
}
