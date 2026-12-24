import { useQuery } from '@tanstack/react-query';
import { Phone } from 'lucide-react';
import { useState } from 'react';
import { BLOOD_GROUPS } from '../../../shared/domain.ts';
import { Button, Empty, Failure, GroupTag, Notice, PageHeader, Skeleton } from '../../components/ui.tsx';
import { getPage, query } from '../../lib/api.ts';
import { countryName, dateTime, number, relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';

export interface Emergency { id: string; requestNo: string; hospitalName: string; city: string; country: string; requiredBy: string; createdAt: string; phone: string | null; items: { bloodGroup: string; component: string; needed: number }[] }

export default function Emergencies() {
  const [bloodGroup, setGroup] = useState('');
  const [page, setPage] = useState(1);
  const result = useQuery({ queryKey: ['public-emergencies', bloodGroup, page], queryFn: () => getPage<Emergency>(`/public/emergencies${query({ bloodGroup, page, pageSize: 20 })}`), refetchInterval: 60_000 });
  return (
    <>
      <PageHeader title="Emergency requests" description="Verified by the hospital or blood bank that posted them. Patient details are never shown." />
      <label className="mb-5 flex items-center gap-3"><span className="font-medium text-ink">{t('Blood group')}</span><select className="control w-auto" value={bloodGroup} onChange={(e) => { setPage(1); setGroup(e.target.value); }}><option value="">{t('All')}</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</select></label>
      {result.isPending ? <Skeleton /> : result.isError ? <Failure error={result.error} retry={() => result.refetch()} /> : result.data.total === 0 ? <div className="rounded-[22px] bg-surface"><Empty title="No open emergency requests">Stock still runs low between emergencies. Registered donors make the difference.</Empty></div> : (
        <ul className="space-y-4">{result.data.data.map((e) => (
          <li key={e.id} className="rounded-[22px] bg-surface p-6">
            <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-[21px]">{e.hospitalName}</h2><p className="text-muted">{e.city}, {countryName(e.country)}</p></div><p className="text-end"><span className="figure block text-[24px] text-red-ink">{t('Needed')} {relative(e.requiredBy)}</span><span className="text-sm text-muted">{dateTime(e.requiredBy)}</span></p></div>
            <ul className="mt-4 flex flex-wrap gap-x-7 gap-y-2">{e.items.map((i, n) => <li key={n} className="flex items-center gap-2"><GroupTag group={i.bloodGroup} />{number(i.needed)} × {label(i.component)}</li>)}</ul>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><span className="text-sm text-muted">{e.requestNo}</span>{e.phone && <a href={`tel:${e.phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-red px-5 font-semibold text-white hover:bg-red-dark" dir="ltr"><Phone size={16} aria-hidden />{e.phone}</a>}</div>
          </li>
        ))}</ul>
      )}
      {result.data && result.data.total > 20 && <div className="mt-4 flex justify-between"><Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button><Button variant="secondary" disabled={page * 20 >= result.data.total} onClick={() => setPage(page + 1)}>Next page</Button></div>}
      <div className="mt-8"><Notice tone="warn" title="Life-threatening emergency?">Call your local emergency number first. This page does not replace emergency services.</Notice></div>
    </>
  );
}
