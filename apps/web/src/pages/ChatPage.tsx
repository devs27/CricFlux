import { ChatPanel } from '@/components/panels/ChatPanel';
import { Card } from '@/components/ui/primitives';
export default function ChatPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div><h2 className="font-display text-3xl font-extrabold uppercase text-white">Fan chat</h2><p className="text-sm text-slate-400">Live for every fan watching. Be kind: abusive messages are blocked.</p></div>
      <Card className="flex h-[calc(100dvh-16rem)] min-h-[420px] flex-col p-4"><ChatPanel className="h-full" /></Card>
    </div>
  );
}
