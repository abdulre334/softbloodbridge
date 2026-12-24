import { Link } from 'react-router-dom';
import { BLOOD_GROUPS, COMPONENTS } from '../../../shared/domain.ts';
import { cx, GroupTag } from '../../components/ui.tsx';
import { number } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';

export interface StockRow { bloodGroup: string; component: string; available: number; reserved: number; quarantined: number; expiringSoon: number; availableMl: number; low: boolean }
export interface StockSummary { threshold: number; rows: StockRow[] }

/** Groups down, components across: the question at the counter is always "do we have X of Y". */
export function StockTable({ summary, detailed }: { summary: StockSummary; detailed?: boolean }) {
  const find = (g: string, c: string) => summary.rows.find((r) => r.bloodGroup === g && r.component === c);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-[14.5px]">
        <thead><tr className="border-b border-line text-[13.5px] text-muted"><th scope="col" className="px-6 py-2.5 text-start font-medium max-sm:px-3">{t('Group')}</th>{COMPONENTS.map((c) => <th key={c} scope="col" className="px-3 py-2.5 text-end font-medium sm:whitespace-nowrap max-sm:px-1.5 max-sm:text-sm">{label(c)}</th>)}<th scope="col" className="px-6 py-2.5 text-end font-medium max-sm:px-3">{t('Total')}</th></tr></thead>
        <tbody>{BLOOD_GROUPS.map((g) => (
          <tr key={g} className="border-b border-line last:border-0">
            <th scope="row" className="px-6 py-2 text-start max-sm:px-3"><GroupTag group={g} /></th>
            {COMPONENTS.map((c) => {
              const r = find(g, c);
              return (
                <td key={c} className="px-3 py-2 text-end max-sm:px-1">
                  <Link to={`/app/inventory?view=units&bloodGroup=${encodeURIComponent(g)}&component=${c}`} className={cx('inline-block rounded-full px-2.5 py-0.5 hover:underline', !r ? 'text-muted' : r.low ? 'bg-red-soft font-semibold text-red-ink' : 'font-semibold text-ink')} aria-label={`${g} ${label(c)}: ${r?.available ?? 0}${r?.low ? `, ${t('low stock')}` : ''}`}>{number(r?.available ?? 0)}{r?.low && <span aria-hidden> ↓</span>}</Link>
                  {detailed && r && <span className="block px-2 text-[13px] text-muted">{[r.reserved && `${r.reserved} ${t('reserved')}`, r.quarantined && `${r.quarantined} ${t('in quarantine')}`].filter(Boolean).join(', ')}</span>}
                </td>
              );
            })}
            <td className="px-6 py-2 text-end font-semibold text-ink max-sm:px-3">{number(COMPONENTS.reduce((n, c) => n + (find(g, c)?.available ?? 0), 0))}</td>
          </tr>
        ))}</tbody>
      </table>
      <p className="border-t border-line px-6 py-2.5 text-sm text-muted">{t('Released, unexpired and unreserved units. ↓ marks stock below the alert level of')} {number(summary.threshold)}.</p>
    </div>
  );
}
