import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { cx, Empty, Failure, GroupTag, Skeleton, Status } from '../../components/ui.tsx';
import { get } from '../../lib/api.ts';
import { dateTime, number, relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import type { Item } from './Requests.tsx';
import { nextText, type NextStep } from './requestSteps.tsx';

interface Row { id: string; requestNo: string; hospitalName: string; city: string; priority: string; status: string; requiredBy: string; own: boolean; fulfiller: string | null; next: NextStep; items: (Item & { exact: number | null; other: number | null })[] }
const HOUR = 3600_000;
const GROUPS: { title: string; test: (ms: number) => boolean }[] = [
  { title: 'Overdue', test: (ms) => ms < 0 }, { title: 'Within 6 hours', test: (ms) => ms >= 0 && ms < 6 * HOUR }, { title: 'Within 24 hours', test: (ms) => ms >= 6 * HOUR && ms < 24 * HOUR }, { title: 'Later', test: (ms) => ms >= 24 * HOUR },
];

/** Open requests by deadline. Each row says who acts next and whether our own fridge can cover it. */
export function RequestQueue({ emergencyOnly }: { emergencyOnly: boolean }) {
  const [mine, setMine] = useState(false);
  const q = useQuery({ queryKey: ['request-queue'], queryFn: () => get<Row[]>('/requests/queue'), refetchInterval: 20_000 });
  if (q.isPending) return <div className="panel"><Skeleton rows={7} /></div>;
  if (q.isError) return <div className="panel"><Failure error={q.error} retry={() => q.refetch()} /></div>;
  const rows = q.data.filter((r) => (!emergencyOnly || r.priority === 'EMERGENCY') && (!mine || r.next.ours));
  const waiting = q.data.filter((r) => r.next.ours).length;
  return (
    <>
      <label className="mb-4 inline-flex items-center gap-2.5"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 accent-[#d93045]" /><span className="text-ink">{t('Only what we have to do next')} ({number(waiting)})</span></label>
      {rows.length === 0 && <div className="panel"><Empty title={mine ? 'Nothing is waiting for you' : emergencyOnly ? 'No open emergencies' : 'No open requests'} /></div>}
      {GROUPS.map(({ title, test }) => {
        const list = rows.filter((r) => test(+new Date(r.requiredBy) - Date.now()));
        return list.length > 0 && (
          <section key={title} className="mb-6"><h2 className={cx('mb-3 text-[19px]', title === 'Overdue' && 'text-red-ink')}>{t(title)} <span className="font-normal text-muted">{number(list.length)}</span></h2>
            <ul className="space-y-2.5">{list.map((r) => (
              <li key={r.id} className={cx('panel overflow-hidden', r.priority === 'EMERGENCY' && 'shadow-[0_0_0_2px_var(--red)]')}><Link to={`/app/requests/${r.id}`} className="grid items-center gap-x-6 gap-y-3 px-6 py-5 hover:bg-sunken/60 lg:grid-cols-[9rem_1.1fr_1.5fr_1.2fr_1.25rem]">
                <span title={dateTime(r.requiredBy)}><span className="figure mb-1.5 block text-[24px] leading-none text-ink">{relative(r.requiredBy)}</span>{r.priority !== 'ROUTINE' && <Status value={r.priority} />}</span>
                <span className="min-w-0"><span className="block text-[17px] font-semibold text-ink">{r.hospitalName}</span><span className="text-sm text-muted">{r.requestNo}, {r.city}</span></span>
                <span className="space-y-1.5">{r.items.map((i) => { const left = i.quantity - i.fulfilledQuantity; return <span key={i.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><GroupTag group={i.bloodGroup} /><span className="text-ink">{number(left)} × {label(i.component)}</span>{i.exact !== null && left > 0 && <span className={cx('text-sm', i.exact >= left ? 'text-green-ink' : i.exact + i.other! >= left ? 'text-amber-ink' : 'text-red-ink')}>{i.exact >= left ? `${t('we have')} ${number(i.exact)}` : i.exact + i.other! > 0 ? `${t('we have')} ${number(i.exact)}, ${number(i.other!)} ${t('in other suitable groups')}` : t('none in our stock')}</span>}</span>; })}</span>
                <span><span className={cx('block', r.next.ours ? 'font-bold text-ink' : 'text-muted')}>{nextText(r.next)}</span><span className="text-sm text-muted">{r.own ? (r.fulfiller ?? t('Open to blood banks')) : t(r.fulfiller ? 'Sent to us' : 'Open to blood banks')}</span></span>
                <ChevronRight size={18} className="text-muted max-lg:hidden rtl:rotate-180" aria-hidden />
              </Link></li>
            ))}</ul></section>
        );
      })}
    </>
  );
}
