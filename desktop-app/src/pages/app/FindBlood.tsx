import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Phone } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BLOOD_GROUPS, COMPONENTS, COUNTRY_CODES } from '../../../shared/domain.ts';
import { BloodBag } from '../../components/BloodBag.tsx';
import { options } from '../../components/form.tsx';
import { Button, ButtonLink, cx, Empty, Failure, GroupTag, Notice, PageHeader, Skeleton, Status } from '../../components/ui.tsx';
import { getPage, query } from '../../lib/api.ts';
import { countryName, number } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';

const Map = lazy(() => import('../../components/Map.tsx'));
interface Row { id: string; name: string; type: string; address: string | null; city: string; country: string; phone: string | null; latitude: number | null; longitude: number | null; component: string; level: string }

export default function FindBlood() {
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const f = { bloodGroup: params.get('bloodGroup') ?? '', component: params.get('component') ?? '', country: params.get('country') ?? '', city: params.get('city') ?? '' };
  const result = useQuery({ queryKey: ['availability', f, page], queryFn: () => getPage<Row>(`/public/availability${query({ ...f, page, pageSize: 20 })}`), enabled: Boolean(f.bloodGroup), placeholderData: keepPreviousData });
  const set = (name: string, value: string) => setParams((old) => { const n = new URLSearchParams(old); if (value) n.set(name, value); else n.delete(name); return n; }, { replace: true });
  const places = Object.values(Object.fromEntries((result.data?.data ?? []).map((r) => [r.id, r])));
  return (
    <>
      <PageHeader title="Find blood" description="Search the stock that organizations choose to publish. Only released, unexpired units are counted." />
      <div className="mb-8 rounded-[26px] bg-surface p-5 sm:p-7" style={{ '--bag-hole': 'var(--surface)' } as React.CSSProperties}>
        <div role="group" aria-label={t('Blood group')} className="grid grid-cols-4 gap-2 sm:grid-cols-8">{BLOOD_GROUPS.map((g) => <button key={g} type="button" aria-pressed={f.bloodGroup === g} aria-label={g} onClick={() => { setPage(1); set('bloodGroup', g); }} className={cx('rounded-2xl px-2 pt-3 pb-2', f.bloodGroup === g ? 'bg-surface shadow-[inset_0_0_0_2px_var(--red)]' : 'hover:bg-sunken')}><BloodBag group={g} level={f.bloodGroup === g ? 0.9 : 0.16} className="mx-auto w-full max-w-20" /></button>)}</div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <select aria-label={t('Component')} className="control" value={f.component} onChange={(e) => { setPage(1); set('component', e.target.value); }}><option value="">{t('Any component')}</option>{options(COMPONENTS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <select aria-label={t('Country')} className="control" value={f.country} onChange={(e) => { setPage(1); set('country', e.target.value); }}><option value="">{t('Any country')}</option>{COUNTRY_CODES.map((c) => ({ c, name: countryName(c) })).sort((x, y) => x.name.localeCompare(y.name)).map((x) => <option key={x.c} value={x.c}>{x.name}</option>)}</select>
          <input aria-label={t('City')} placeholder={t('City')} className="control" defaultValue={f.city} onChange={(e) => { setPage(1); set('city', e.target.value); }} />
        </div>
      </div>
      {!f.bloodGroup ? <Empty title="Choose a blood group to start" />
        : result.isPending ? <Skeleton /> : result.isError ? <Failure error={result.error} retry={() => result.refetch()} />
        : result.data.total === 0 ? <Empty title="No published stock for this search" action={<ButtonLink to="/app/blood-banks" variant="secondary">See all blood banks</ButtonLink>}>Try all components or a wider area. Organizations may have stock they do not publish, so it is worth calling.</Empty>
        : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div>
              <ul className="divide-y divide-line">{result.data.data.map((r) => (
                <li key={r.id + r.component} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-5 first:pt-0"><GroupTag group={f.bloodGroup} /><div className="min-w-48 grow"><p className="text-[18px] font-semibold text-ink">{r.name}</p><p className="text-sm text-muted">{[r.address, r.city, countryName(r.country)].filter(Boolean).join(', ')}</p></div><div className="text-sm"><p className="text-ink">{label(r.component)}</p><Status value={r.level} text={r.level === 'GOOD' ? 'Good stock' : r.level === 'LIMITED' ? 'Limited stock' : 'Very low stock'} /></div>{r.phone && <a href={`tel:${r.phone.replace(/[^+\d]/g, '')}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface px-4 font-semibold text-ink hover:bg-line" dir="ltr"><Phone size={15} aria-hidden />{r.phone}</a>}</li>
              ))}</ul>
              {result.data.total > result.data.pageSize && <div className="mt-4 flex items-center justify-between"><Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button><span>{number(page)} / {number(Math.ceil(result.data.total / result.data.pageSize))}</span><Button variant="secondary" disabled={page * result.data.pageSize >= result.data.total} onClick={() => setPage(page + 1)}>Next page</Button></div>}
            </div>
            <Suspense fallback={<div className="skeleton h-80" />}><Map places={places} /></Suspense>
          </div>
        )}
      <div className="mt-8"><Notice>{`${t('Stock changes quickly and is not a promise. Your hospital has to request the blood and confirm compatibility.')}`}</Notice></div>
    </>
  );
}
