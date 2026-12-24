import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { PRIORITIES, REQUEST_STATUSES } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { options } from '../../components/form.tsx';
import { ButtonLink, cx, GroupTag, PageHeader, Status, Tabs, useTab } from '../../components/ui.tsx';
import { dateTime, number, relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { RequestQueue } from './RequestQueue.tsx';
import { componentOptions, groupOptions } from './shared.tsx';

export interface Item { id: string; bloodGroup: string; component: string; quantity: number; fulfilledQuantity: number }
interface Row { id: string; requestNo: string; hospitalName: string; city: string; priority: string; status: string; verificationStatus: string; requiredBy: string; items: Item[]; fulfiller: string | null; own: boolean }
export const ItemList = ({ items }: { items: Item[] }) => <ul className="space-y-1">{items.map((i) => <li key={i.id} className="flex items-center gap-2 whitespace-nowrap"><GroupTag group={i.bloodGroup} />{number(i.fulfilledQuantity)}/{number(i.quantity)} {label(i.component)}</li>)}</ul>;

export default function Requests() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const emergency = params.get('priority') === 'EMERGENCY';
  const tab = useTab('queue');
  return (
    <>
      <PageHeader title={emergency ? 'Emergency requests' : 'Blood requests'} description="Your own requests, requests sent to you, and open requests that a blood bank can accept." actions={<>
        <button type="button" onClick={() => setParams({ ...(tab !== 'queue' && { view: tab }), ...(!emergency && { priority: 'EMERGENCY' }) })} aria-pressed={emergency} className={cx('min-h-11 rounded-full px-5 font-semibold', emergency ? 'bg-red text-white' : 'bg-surface text-red-ink hover:bg-red-soft')}>{t('Emergencies')}</button>
        {can('requests.create') && <ButtonLink to="/app/requests/new" icon={Plus}>New request</ButtonLink>}</>} />
      <Tabs tabs={[{ value: 'queue', label: 'Open queue' }, { value: 'all', label: 'All requests' }]} />
      {tab === 'queue' ? <RequestQueue emergencyOnly={emergency} /> : <DataTable<Row> endpoint="/requests" search="Search number, hospital or city" rowLink={(r) => `/app/requests/${r.id}`} empty={{ title: 'No requests yet', text: 'New requests from hospitals and patients appear here.' }}
        filters={[{ name: 'status', label: 'Any status', options: [{ value: 'OPEN', label: 'All open' }, ...options(REQUEST_STATUSES)] }, { name: 'priority', label: 'Any priority', options: options(PRIORITIES) }, { name: 'direction', label: 'All requests', options: [{ value: 'outgoing', label: 'Sent by us' }, { value: 'incoming', label: 'Sent to us' }, { value: 'open', label: 'Open to any blood bank' }] }, { name: 'bloodGroup', label: 'Any group', options: groupOptions }, { name: 'component', label: 'Any component', options: componentOptions() }]}
        columns={[
          { header: 'Request', sort: 'number', cell: (r) => <><span className="block font-medium text-ink">{r.requestNo}</span><span className="text-sm text-muted">{r.hospitalName}, {r.city}</span></> }, { header: 'Needed', cell: (r) => <ItemList items={r.items} /> }, { header: 'Required by', sort: 'due', cell: (r) => <>{dateTime(r.requiredBy)}<span className="block text-sm text-muted">{relative(r.requiredBy)}</span></>, hide: 'md' },
          { header: 'Supplier', cell: (r) => r.fulfiller ?? t('Open to blood banks'), hide: 'lg' }, { header: 'Priority', cell: (r) => <Status value={r.priority} />, hide: 'sm' }, { header: 'Status', sort: 'status', cell: (r) => <span className="flex flex-col items-start gap-1"><Status value={r.status} />{r.verificationStatus === 'UNVERIFIED' && <Status value="UNVERIFIED" />}</span> },
        ]} />}
    </>
  );
}
