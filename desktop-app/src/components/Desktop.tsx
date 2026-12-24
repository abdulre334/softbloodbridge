import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { native, send } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { useSession } from '../lib/session.tsx';
import { useToast } from './ui.tsx';

const ZOOM = 'bb-zoom';
const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* storage is blocked */ } };
const zoom = (value: number) => { const z = Math.min(1.6, Math.max(0.7, value)); document.documentElement.style.zoom = String(z); store(ZOOM, String(z)); };
export const restoreZoom = () => { const z = Number(stored(ZOOM)); if (z && z !== 1) zoom(z); };

/** Joins the page to the Windows program: keyboard shortcuts, automatic lock, and phone numbers, emails and websites that copy instead of leaving the program. */
export function Desktop() {
  const { user, config, refresh } = useSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const lock = async (reason?: string) => { await send('POST', '/auth/logout').catch(() => {}); client.clear(); await refresh(); navigate('/login'); if (reason) toast(reason); };
  const actions = useRef({ lock, navigate, client });
  actions.current = { lock, navigate, client };

  useEffect(() => {
    // Physical keys, so the shortcuts also work with an Urdu keyboard.
    const go = (to: string) => () => actions.current.navigate(to);
    const scale = (step: number) => () => zoom((Number(document.documentElement.style.zoom) || 1) + step);
    const keys: Record<string, () => void> = {
      F5: () => void actions.current.client.invalidateQueries(), 'C-KeyR': () => void actions.current.client.invalidateQueries(),
      'C-KeyN': go('/app/requests/new'), 'C-KeyD': go('/app/donations?new=1'), 'C-KeyB': go('/app/data'), 'C-KeyL': () => void actions.current.lock(), 'C-KeyP': () => window.print(),
      'C-Equal': scale(0.1), 'C-NumpadAdd': scale(0.1), 'C-Minus': scale(-0.1), 'C-NumpadSubtract': scale(-0.1), 'C-Digit0': () => zoom(1), 'C-Numpad0': () => zoom(1),
    };
    const press = (e: KeyboardEvent) => {
      const action = !e.altKey && keys[(e.ctrlKey ? 'C-' : '') + e.code];
      if (!action) return;
      e.preventDefault();
      if (!e.repeat || e.code.match(/Equal|Minus|Add|Subtract/)) action();
    };
    window.addEventListener('keydown', press);
    const copy = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="tel:"], a[href^="mailto:"], a[href^="http"]');
      if (!link) return;
      e.preventDefault();
      navigator.clipboard.writeText(link.getAttribute('href')!.replace(/^(tel|mailto):/, '')).then(() => toast('Copied'), () => {});
    };
    document.addEventListener('click', copy);
    return () => { window.removeEventListener('keydown', press); document.removeEventListener('click', copy); };
  }, [toast]);

  // A shared computer must not stay open. The administrator sets the minutes; 0 turns it off.
  const minutes = user ? config.autoLockMinutes : 0;
  useEffect(() => {
    if (!minutes) return;
    let last = Date.now();
    const seen = () => { last = Date.now(); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    events.forEach((e) => addEventListener(e, seen, { passive: true }));
    // Checks the clock, not a countdown, so the lock also works after the computer was asleep.
    const timer = setInterval(() => { if (Date.now() - last > minutes * 60_000) { last = Date.now(); void actions.current.lock(t('Locked because nobody used it for a while.')); } }, 5000);
    return () => { clearInterval(timer); events.forEach((e) => removeEventListener(e, seen)); };
  }, [minutes]);
  return null;
}

/** Shows each urgent message once as a Windows notification, only while someone is signed in. */
export function useUrgentAlert(urgent: { id: string; title: string; body: string } | null | undefined) {
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (!urgent || shown.current.has(urgent.id)) return;
    shown.current.add(urgent.id);
    if (shown.current.size > 1 || !document.hasFocus()) void native('alert', { title: urgent.title, body: urgent.body }).catch(() => {});
  }, [urgent]);
}
