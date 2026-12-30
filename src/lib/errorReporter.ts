import { toReadableErrorMessage } from './readableError';

export interface AppErrorNotice {
  id: number;
  message: string;
  source: string;
  createdAt: string;
}

type AppErrorListener = (notice: AppErrorNotice) => void;

const listeners = new Set<AppErrorListener>();
let nextNoticeId = 1;

export function publishAppError(rawMessage: unknown, source = 'app'): AppErrorNotice | null {
  const message = toReadableErrorMessage(rawMessage, '').trim();
  if (!message) return null;
  const notice: AppErrorNotice = {
    id: nextNoticeId++,
    message: message.slice(0, 320),
    source: (source || 'app').trim().slice(0, 60),
    createdAt: new Date().toISOString(),
  };
  for (const listener of listeners) {
    try {
      listener(notice);
    } catch {
      // Non-blocking listener isolation
    }
  }
  return notice;
}

export function subscribeAppErrors(listener: AppErrorListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
