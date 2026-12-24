import { locale } from './i18n.ts';

let format = { timezone: 'UTC', dateFormat: 'd MMM yyyy', volumeUnit: 'mL', temperatureUnit: 'C', hemoglobinUnit: 'g/dL' };
export const setFormat = (next: typeof format) => { format = next; };
export const units = () => format;

const parts = (value: Date, timeZone: string) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value).map((p) => [p.type, p.value])) as Record<string, string>;

/** Dates follow the organization's format and time zone. Plain dates (2026-01-31) are never shifted. */
export function date(value: string | null | undefined, timeZone = format.timezone) {
  if (!value) return '–';
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(plain ? `${value}T00:00:00Z` : value);
  const zone = plain ? 'UTC' : timeZone;
  const p = parts(d, zone);
  return format.dateFormat.replace('yyyy', p.year!).replace('MMM', new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: zone }).format(d)).replace('MM', p.month!).replace('dd', p.day!).replace(/^d(?= )/, String(Number(p.day)));
}
export function dateTime(value: string | null | undefined) {
  if (!value) return '–';
  const p = parts(new Date(value), format.timezone);
  return `${date(value)}, ${p.hour}:${p.minute}`;
}
export function relative(value: string) {
  const minutes = Math.round((+new Date(value) - Date.now()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  if (Math.abs(minutes) < 60 * 36) return rtf.format(Math.round(minutes / 60), 'hour');
  return rtf.format(Math.round(minutes / 1440), 'day');
}
export const number = (n: number) => new Intl.NumberFormat(locale(), { numberingSystem: 'latn' }).format(n);
export const month = (yyyyMm: string, style: 'short' | 'long' = 'short') => new Intl.DateTimeFormat(locale(), { month: style, year: style === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).format(new Date(`${yyyyMm}-01T00:00:00Z`));

export const volume = (ml: number) => (format.volumeUnit === 'mL' ? `${number(ml)} mL` : `${number(Math.round((ml / 29.5735) * 10) / 10)} fl oz`);
export const temperature = (c: number | null) => (c === null ? '–' : format.temperatureUnit === 'C' ? `${c} °C` : `${Math.round((c * 9 / 5 + 32) * 10) / 10} °F`);
/** Form values are typed in the organization's unit and stored in metric. */
export const toCelsius = (v: unknown) => (v === '' || v === undefined || format.temperatureUnit === 'C' ? v : Math.round(((Number(v) - 32) * 5 / 9) * 100) / 100);
export const toMl = (v: unknown) => (format.volumeUnit === 'mL' ? v : Math.round(Number(v) * 29.5735));
export const hemoglobin = (gdl: number | null) => (gdl === null ? '–' : format.hemoglobinUnit === 'g/dL' ? `${gdl} g/dL` : `${Math.round(gdl * 10)} g/L`);
export const toGdl = (v: unknown) => (v === '' || v === undefined || format.hemoglobinUnit === 'g/dL' ? v : Number(v) / 10);

/** "2026-01-31T14:30" typed in the organization's time zone, as an exact moment. */
export function zonedToIso(local: string) {
  if (!local) return '';
  const guess = new Date(`${local}Z`);
  const offset = (at: Date) => { const p = parts(at, format.timezone); return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - Math.floor(+at / 60_000) * 60_000; };
  const first = new Date(+guess - offset(guess));
  return new Date(+guess - offset(first)).toISOString();
}
export function isoToZoned(value: Date) {
  const p = parts(value, format.timezone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const countryName = (code: string) => { try { return new Intl.DisplayNames([locale(), 'en'], { type: 'region' }).of(code) ?? code; } catch { return code; } };
