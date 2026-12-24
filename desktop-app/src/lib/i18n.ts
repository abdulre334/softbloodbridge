import { label as englishLabel } from '../../shared/domain.ts';
import { es } from './translations/es.ts';
import { ur } from './translations/ur.ts';

/** English text is the key. Anything without a translation falls back to English. */
const dictionaries: Record<string, Record<string, string>> = { es, ur };
let current = 'en';

export function setLanguage(code: string) {
  let chosen = code;
  try { chosen = localStorage.getItem('bb-language') ?? code; } catch { /* storage is blocked */ }
  current = chosen in dictionaries ? chosen : 'en';
  document.documentElement.lang = current;
  document.documentElement.dir = current === 'ur' ? 'rtl' : 'ltr';
}
export function chooseLanguage(code: string) {
  try { localStorage.setItem('bb-language', code); } catch { /* storage is blocked */ }
  setLanguage(code);
  window.dispatchEvent(new Event('bb-language'));
}
export const language = () => current;
export const locale = () => (current === 'en' ? 'en-GB' : current);
export const t = (text: string) => dictionaries[current]?.[text] ?? text;
/** Readable, translated name for a stored value such as RED_CELLS. */
export const label = (value: string | null | undefined) => t(englishLabel(value));
