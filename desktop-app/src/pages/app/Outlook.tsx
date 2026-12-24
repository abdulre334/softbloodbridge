import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { COMPONENTS } from '../../../shared/domain.ts';
import { LIQUID } from '../../components/BloodBag.tsx';
import { cx, Failure, Panel, Skeleton } from '../../components/ui.tsx';
import { get } from '../../lib/api.ts';
import { number } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';

interface Row { component: string; d3: number; d7: number; d14: number; d30: number; later: number }
const COLUMNS: { key: keyof Omit<Row, 'component'>; label: string; days?: number; soon?: boolean }[] = [
  { key: 'd3', label: '3 days or less', days: 3, soon: true }, { key: 'd7', label: '4 to 7 days', days: 7, soon: true }, { key: 'd14', label: '8 to 14 days', days: 14 }, { key: 'd30', label: '15 to 30 days', days: 30 }, { key: 'later', label: 'More than 30 days' },
];
const MOST = 200;
/** Every dot is one unit in the fridge. The further left, the sooner it has to be used. */
export function Outlook({ className }: { className?: string }) {
  const q = useQuery({ queryKey: ['outlook'], queryFn: () => get<Row[]>('/inventory/outlook') });
  return (
    <Panel title="Time left before expiry" className={className} flush>
      <p className="px-6 pb-3 text-muted">{t('Each dot is one unit.')}</p>
      {q.isPending ? <Skeleton /> : q.isError ? <Failure error={q.error} retry={() => q.refetch()} /> : (
        <div className="relative overflow-x-auto pb-3"><table className="w-full min-w-xl table-fixed text-[14.5px]">
          <thead><tr>{COLUMNS.map((c, i) => <th key={c.key} scope="col" className={cx('px-3 pt-2 pb-1 text-start text-[13.5px] font-medium', i === 0 && 'ps-6', c.soon ? 'text-red-ink' : 'text-muted')}>{t(c.label)}</th>)}</tr></thead>
          {COMPONENTS.map((c) => {
            const row = q.data.find((r) => r.component === c);
            return <tbody key={c}><tr><th scope="rowgroup" colSpan={5} className="px-6 pt-4 pb-1.5 text-start font-semibold text-ink"><span className="me-2.5 inline-block size-3 rounded-full align-[-1px]" style={{ background: LIQUID[c]![0] }} aria-hidden />{label(c)}</th></tr><tr className="border-b border-line">{COLUMNS.map((x, i) => {
              const n = row?.[x.key] ?? 0;
              const dots = <span className="block"><span className="flex min-h-3 flex-wrap gap-[4px]" aria-hidden>{Array.from({ length: Math.min(n, MOST) }, (_, d) => <span key={d} className="size-[11px] rounded-full" style={{ background: LIQUID[c]![0] }} />)}</span><span className={cx('figure mt-1.5 block text-[17px]', n ? (x.soon ? 'text-red-ink' : 'text-ink') : 'font-normal! text-muted')}>{number(n)}</span></span>;
              return <td key={x.key} className={cx('px-3 pb-3.5 align-top', i === 0 && 'ps-6')}>{n && x.days ? <Link to={`/app/inventory?view=units&component=${c}&expiringDays=${x.days}&sort=expires:asc`} className="block hover:opacity-75">{dots}</Link> : dots}</td>;
            })}</tr></tbody>;
          })}
        </table></div>)}
    </Panel>
  );
}
