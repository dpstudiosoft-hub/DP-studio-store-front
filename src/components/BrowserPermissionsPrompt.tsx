import { useEffect, useState } from 'react';
import { Bell, Mic, ShieldCheck, X } from 'lucide-react';
import type { Language } from '../lib/commerce';

export interface BrowserPermissionsPromptProps {
  lang: Language;
  needsMicrophone?: boolean;
  needsNotifications?: boolean;
  onMicrophoneGranted?: () => void;
  onNotificationsGranted?: () => void;
  className?: string;
}

type PermState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export function BrowserPermissionsPrompt({
  lang,
  needsMicrophone = true,
  needsNotifications = true,
  onMicrophoneGranted,
  onNotificationsGranted,
  className = '',
}: BrowserPermissionsPromptProps) {
  const [micState, setMicState] = useState<PermState>('prompt');
  const [notifState, setNotifState] = useState<PermState>('prompt');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('Notification' in window)) {
      setNotifState('unsupported');
    } else {
      const p = Notification.permission;
      setNotifState(p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'prompt');
    }
    if (!navigator?.mediaDevices?.getUserMedia) {
      setMicState('unsupported');
    } else if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((res) => {
          setMicState(
            res.state === 'granted' ? 'granted' : res.state === 'denied' ? 'denied' : 'prompt'
          );
        })
        .catch(() => undefined);
    }
  }, []);

  if (dismissed) return null;

  const micPending = needsMicrophone && micState === 'prompt';
  const notifPending = needsNotifications && notifState === 'prompt';
  if (!micPending && !notifPending) return null;

  const requestMic = async () => {
    if (!navigator?.mediaDevices?.getUserMedia) {
      setMicState('unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      setMicState('granted');
      onMicrophoneGranted?.();
    } catch {
      setMicState('denied');
    }
  };

  const requestNotif = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifState('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifState(result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt');
      if (result === 'granted') {
        onNotificationsGranted?.();
      }
    } catch {
      setNotifState('denied');
    }
  };

  return (
    <div
      className={`atelier-panel p-3.5 border-dp-accent/35 bg-dp-paper-muted/60 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <ShieldCheck className="w-4 h-4 text-dp-accent-deep shrink-0 mt-0.5" />
        <div className="text-xs text-dp-ink space-y-0.5">
          <div className="font-semibold">
            {lang === 'bn'
              ? 'ভয়েস ডিক্টেশন ও অর্ডার অ্যালার্ট অনুমতি'
              : 'Voice Dictation & Order Alert Permissions'}
          </div>
          <p className="text-[11px] text-dp-ink-soft">
            {lang === 'bn'
              ? 'স্টোর ম্যানেজার ভয়েস ডিক্টেশন ও লাইভ অর্ডার নোটিফিকেশনের জন্য ব্রাউজার অনুমতি চালু করুন।'
              : 'Allow optional browser microphone for Store Manager dictation and desktop notifications for live order alerts.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {micPending && (
          <button
            type="button"
            onClick={() => void requestMic()}
            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <Mic className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>{lang === 'bn' ? 'মাইক্রোফোন চালু করুন' : 'Enable Microphone'}</span>
          </button>
        )}
        {notifPending && (
          <button
            type="button"
            onClick={() => void requestNotif()}
            className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <Bell className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>{lang === 'bn' ? 'নোটিফিকেশন চালু করুন' : 'Enable Alerts'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss permission prompt"
          className="p-1.5 text-dp-ink-soft hover:text-dp-ink"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
