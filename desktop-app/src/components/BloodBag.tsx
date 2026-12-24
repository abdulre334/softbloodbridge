import { useId } from 'react';
import { cx } from './ui.tsx';

/** What each component really looks like in the bag. */
export const LIQUID: Record<string, [light: string, dark: string]> = {
  WHOLE_BLOOD: ['#a3182d', '#5f0a1a'], RED_CELLS: ['#d42a41', '#86101f'], PLASMA: ['#f3c556', '#cf8f1c'], PLATELETS: ['#f5dfa6', '#d9b05a'], ALL: ['#d42a41', '#86101f'],
};
const BODY = 'M22 22C22 16 26 13 32 13H68C74 13 78 16 78 22V28C84 31 88 37 88 45V104C88 117 79 126 66 126H34C21 126 12 117 12 104V45C12 37 16 31 22 28Z';

/** A blood bag. `level` is 0 to 1. The group is printed on the label, as on the real thing. */
export function BloodBag({ group, level, component = 'ALL', className, still }: { group?: string | null; level: number; component?: string; className?: string; still?: boolean }) {
  const id = useId().replace(/[^\w]/g, '');
  const [light, dark] = LIQUID[component] ?? LIQUID.ALL!;
  const amount = level <= 0 ? 0 : Math.max(0.08, Math.min(1, level));
  const top = 122 - amount * 84;
  return (
    <svg direction="ltr" viewBox="0 0 100 152" className={cx('block overflow-visible', className)} aria-hidden>
      <defs>
        <clipPath id={`c${id}`}><path d={BODY} /></clipPath>
        <linearGradient id={`l${id}`} x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stopColor={light} /><stop offset="1" stopColor={dark} /></linearGradient>
        <linearGradient id={`s${id}`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="0.16" stopColor="#fff" stopOpacity="0.08" /><stop offset="0.8" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity="0.22" /></linearGradient>
      </defs>
      <path d="M34 126v12M66 126v12M50 126v20" stroke={amount ? dark : 'var(--control)'} strokeWidth="5" strokeLinecap="round" opacity="0.9" />
      <path d="M47 137h6v11a3 3 0 0 1-6 0z" fill="var(--control)" />
      <path d={BODY} fill="var(--glass)" />
      <g clipPath={`url(#c${id})`}>
        {amount > 0 && <g style={still ? undefined : { animation: 'fill 1.1s cubic-bezier(.2,.8,.25,1) both' }}>
          <g transform={`translate(0 ${top})`}>
            <path d="M0 0q12.5 -5 25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0V120H0Z" fill={light} opacity="0.55" style={still ? undefined : { animation: 'wave 7s linear infinite reverse' }} transform="translate(0 -2)" />
            <path d="M0 0q12.5 4 25 0t25 0t25 0t25 0t25 0t25 0t25 0t25 0V120H0Z" fill={`url(#l${id})`} style={still ? undefined : { animation: 'wave 5s linear infinite' }} />
          </g>
        </g>}
        <rect width="100" height="130" fill={`url(#s${id})`} />
      </g>
      <path d={BODY} fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" />
      <rect x="42" y="17.5" width="16" height="5" rx="2.5" fill="var(--bag-hole, var(--surface))" />
      {group && <g><rect x="23" y="55" width="54" height="42" rx="4" fill="#fff" /><text x="50" y="86" textAnchor="middle" className="abo" fontSize={group.length > 2 ? 27 : 32} fill="#0d1c2f">{group.replace('-', '−')}</text></g>}
    </svg>
  );
}
