import { api } from './api';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function enableWicketPush(): Promise<'enabled' | 'denied' | 'unavailable'> {
  if (!pushSupported()) return 'unavailable';
  const key = await api<{ enabled: boolean; publicKey: string | null }>('/api/push/key', { auth: false });
  if (!key.enabled || !key.publicKey) return 'unavailable';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key.publicKey) }));
  const j = sub.toJSON();
  await api('/api/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, keys: j.keys } });
  return 'enabled';
}

export async function disableWicketPush() {
  if (pushSupported()) {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub?.endpoint } });
    await sub?.unsubscribe();
  } else await api('/api/push/unsubscribe', { method: 'POST', body: {} });
}
