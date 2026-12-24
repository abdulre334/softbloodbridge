import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BLOOD_GROUPS, COMPONENTS } from '../../shared/domain.ts';
import type { StockSummary } from '../pages/app/StockTable.tsx';
import { number } from '../lib/format.ts';
import { label, t } from '../lib/i18n.ts';
import { BloodBag, LIQUID } from './BloodBag.tsx';
import { cx } from './ui.tsx';

/** The whole stock as eight bags on a rack. A full bag means three times the alert level. */
export function Fridge({ summary, className }: { summary: StockSummary; className?: string }) {
  const [component, setComponent] = useState('RED_CELLS');
  const rows = component === 'ALL' ? summary.rows : summary.rows.filter((r) => r.component === component);
  const total = rows.reduce((n, r) => n + r.available, 0);
  const full = Math.max(1, summary.threshold * 3) * (component === 'ALL' ? 2.5 : 1);
  return (
    <section className={cx('deep relative flex min-w-0 flex-col overflow-hidden rounded-[26px] p-5 sm:p-7', className)} style={{ '--glass': '#24405f', '--bag-hole': 'var(--deep)', '--control': '#5f7896' } as React.CSSProperties}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h2 className="text-[17px]">{t('Available stock')}</h2><p className="mt-1 flex items-baseline gap-2.5"><span className="figure text-5xl leading-none">{number(total)}</span><span className="text-white/70">{t('units ready to use')}</span></p></div>
        <div className="no-bar flex max-w-full gap-1 overflow-x-auto rounded-full bg-white/8 p-1" role="group" aria-label={t('Component')}>
          {[...COMPONENTS.slice(1), 'WHOLE_BLOOD', 'ALL'].map((c) => <button key={c} type="button" aria-pressed={component === c} onClick={() => setComponent(c)} className={cx('flex min-h-9 items-center gap-2 rounded-full px-3.5 text-[14px] font-semibold whitespace-nowrap', component === c ? 'bg-white text-[#0e1f33]' : 'text-white/75 hover:text-white')}>{c !== 'ALL' && <span className="size-2.5 rounded-full" style={{ background: LIQUID[c]![0] }} aria-hidden />}{c === 'ALL' ? t('All') : label(c)}</button>)}
        </div>
      </div>
      <div className="relative my-auto pt-7">
        <div className="absolute inset-x-0 top-[42px] h-[5px] rounded-full bg-[linear-gradient(#8ba0b8,#4b617b)] max-sm:hidden" aria-hidden />
        <ul className="relative grid grid-cols-4 gap-x-3 gap-y-6 sm:grid-cols-8 sm:gap-x-4">
          {BLOOD_GROUPS.map((g) => {
            const mine = rows.filter((r) => r.bloodGroup === g);
            const n = mine.reduce((a, r) => a + r.available, 0);
            const low = component === 'ALL' ? n < summary.threshold : n < summary.threshold;
            return (
              <li key={g}><Link to={`/app/inventory?view=units&status=AVAILABLE&bloodGroup=${encodeURIComponent(g)}${component === 'ALL' ? '' : `&component=${component}`}`} aria-label={`${g}: ${n} ${t('units')}${low ? `, ${t('low stock')}` : ''}`} className="group/bag block rounded-2xl text-center">
                <BloodBag key={component + g} group={g} component={component} level={n / full} className="mx-auto w-full max-w-28 origin-[50%_12%] transition-transform duration-300 group-hover/bag:rotate-3" />
                <span className="mt-2 block"><span className={cx('figure text-[22px] leading-none', low ? 'text-[#ff8c9b]' : 'text-white')}>{number(n)}</span><span className={cx('block text-[13px]', low ? 'font-semibold text-[#ff8c9b]' : 'text-white/55')}>{low ? t('low') : t(n === 1 ? 'unit' : 'units')}</span></span>
              </Link></li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
