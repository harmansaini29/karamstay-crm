export type NoticeType = 'success' | 'error' | 'warning' | 'info';

export interface NoticePayload {
  id: number;
  title?: string;
  message: string;
  type: NoticeType;
  duration?: number;
}

type NoticeListener = (notice: NoticePayload) => void;

const listeners = new Set<NoticeListener>();
let nextNoticeId = 1;
let lastKey = '';
let lastTimestamp = 0;

export function subscribeNotifications(listener: NoticeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function showNotification(
  message: string,
  type: NoticeType = 'info',
  title?: string,
  duration?: number
): void {
  const cleanMsg = (message || '').trim();
  if (!cleanMsg) return;

  const now = Date.now();
  const dedupeKey = `${type}:${title || ''}:${cleanMsg}`;
  if (dedupeKey === lastKey && now - lastTimestamp < 500) {
    return;
  }
  lastKey = dedupeKey;
  lastTimestamp = now;

  const payload: NoticePayload = {
    id: nextNoticeId++,
    title: title?.trim() || undefined,
    message: cleanMsg,
    type,
    duration: duration ?? (type === 'error' || type === 'warning' ? 4500 : 3200),
  };

  listeners.forEach((listener) => listener(payload));
}

export const notifySuccess = (message: string, title = 'Done Successfully') =>
  showNotification(message, 'success', title, 3200);

export const notifyError = (message: string, title = 'Check Error') =>
  showNotification(message, 'error', title, 4800);

export const notifyWarning = (message: string, title = 'Attention Needed') =>
  showNotification(message, 'warning', title, 4500);

export const notifyInfo = (message: string, title?: string) =>
  showNotification(message, 'info', title, 3500);
