import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Form, type Values } from '../../components/form.tsx';
import { Button, Empty, Failure, PageHeader, Skeleton } from '../../components/ui.tsx';
import { getPage, query } from '../../lib/api.ts';
import { countryName, number } from '../../lib/format.ts';
import { OrgLogo } from '../../components/OrgLogo.tsx';
import { t } from '../../lib/i18n.ts';

const Map = lazy(() => import('../../components/Map.tsx'));
interface Org { id: string; name: string; description: string | null; address: string | null; city: string; country: string; phone: string | null; email: string | null; website: string | null; latitude: number | null; longitude: number | null; logoFileId: string | null; openingHours: string | null; acceptsWalkIns: boolean | null; emergencyDepartment: boolean | null }

export default function Directory({ type }: { type: 'HOSPITAL' | 'BLOOD_BANK' }) {
  const hospital = type === 'HOSPITAL';
  const [filter, setFilter] = useState<Values>({});
  const [page, setPage] = useState(1);
  const result = useQuery({ queryKey: ['directory', type, filter, page], queryFn: () => getPage<Org>(`/public/organizations${query({ type, ...filter, page, pageSize: 20 })}`), placeholderData: keepPreviousData });
  return (
    <>
      <PageHeader title={hospital ? 'Find hospitals' : 'Find blood banks'} description={hospital ? 'Hospitals that take part in SoftBloodBridge.' : 'Places where you can donate blood or ask about stock.'} />
      <div className="mb-8 rounded-[26px] bg-surface p-6"><Form submit="Search" onSubmit={async (v) => { setPage(1); setFilter(v); }} fields={[{ name: 'q', label: 'Name' }, { name: 'city', label: 'City' }, { name: 'country', label: 'Country', type: 'country', placeholder: 'Any country' }]} /></div>
      {result.isPending ? <Skeleton /> : result.isError ? <Failure error={result.error} retry={() => result.refetch()} /> : result.data.total === 0 ? <Empty title="Nothing found here yet">Try a wider search.</Empty> : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div>
            <ul className="divide-y divide-line">{result.data.data.map((o) => (
              <li key={o.id} className="flex gap-4 py-6 first:pt-0">{o.logoFileId && <OrgLogo id={o.logoFileId} className="size-12 rounded object-contain" />}
                <div className="min-w-0"><h2 className="text-[21px]">{o.name}</h2><p className="text-muted">{[o.address, o.city, countryName(o.country)].filter(Boolean).join(', ')}</p>{o.description && <p className="mt-2">{o.description}</p>}
                  <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[14.5px]">{o.phone && <a className="link" href={`tel:${o.phone.replace(/[^+\d]/g, '')}`} dir="ltr">{o.phone}</a>}{o.email && <a className="link" href={`mailto:${o.email}`}>{o.email}</a>}{o.website && <a className="link" href={o.website} target="_blank" rel="noopener noreferrer">{t('Website')}</a>}</p>
                  {(o.openingHours || o.emergencyDepartment || o.acceptsWalkIns) && <p className="mt-1 text-[14.5px] text-muted">{[o.openingHours, !hospital && o.acceptsWalkIns && t('Walk-in donors welcome'), hospital && o.emergencyDepartment && t('Emergency department')].filter(Boolean).join('. ')}</p>}
                </div></li>
            ))}</ul>
            {result.data.total > 20 && <div className="mt-4 flex items-center justify-between"><Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</Button><span>{number(page)}</span><Button variant="secondary" disabled={page * 20 >= result.data.total} onClick={() => setPage(page + 1)}>Next page</Button></div>}
          </div>
          <Suspense fallback={<div className="skeleton h-80" />}><Map places={result.data.data} /></Suspense>
        </div>
      )}
    </>
  );
}
