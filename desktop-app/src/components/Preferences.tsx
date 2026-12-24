import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LANGUAGES } from '../../shared/domain.ts';
import { chooseLanguage, language, t } from '../lib/i18n.ts';
import { IconButton } from './ui.tsx';

const isDark = () => document.documentElement.classList.contains('dark');
export function toggleTheme() {
  const dark = !isDark();
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('bb-theme', dark ? 'dark' : 'light'); } catch { /* storage is blocked */ }
  window.dispatchEvent(new Event('bb-theme'));
}
export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState(isDark);
  useEffect(() => { const update = () => setDark(isDark()); window.addEventListener('bb-theme', update); return () => window.removeEventListener('bb-theme', update); }, []);
  return <IconButton icon={dark ? Sun : Moon} label={dark ? 'Use light theme' : 'Use dark theme'} className={className} onClick={toggleTheme} />;
}
export function LanguagePicker({ className }: { className?: string }) {
  return <select aria-label={t('Language')} value={language()} onChange={(e) => chooseLanguage(e.target.value)} className={className}>{Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code} className="text-black">{name}</option>)}</select>;
}

/** For slow computers: no moving 3D cells, no waves, no transitions. The pictures and the layout stay. */
export const isCalm = () => document.documentElement.classList.contains('calm') || matchMedia('(prefers-reduced-motion: reduce)').matches;
export function CalmToggle() {
  const [calm, setCalm] = useState(() => document.documentElement.classList.contains('calm'));
  return (
    <label className="flex items-start gap-3"><input type="checkbox" checked={calm} className="mt-0.5 size-5 shrink-0 accent-[#d93045]" onChange={(e) => {
      document.documentElement.classList.toggle('calm', e.target.checked);
      try { localStorage.setItem('bb-calm', String(e.target.checked)); } catch { /* storage is blocked */ }
      setCalm(e.target.checked);
    }} /><span className="text-ink">{t('Save power: stop moving pictures')}<span className="block text-sm text-muted">{t('For older computers. Slow graphics are detected and stopped by themselves too.')}</span></span></label>
  );
}
