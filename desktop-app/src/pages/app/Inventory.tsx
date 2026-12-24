import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { TESTING_STATUSES, UNIT_STATUSES } from '../../../shared/domain.ts';
import { Fridge } from '../../components/Fridge.tsx';
import { DataTable } from '../../components/DataTable.tsx';
import { options } from '../../components/form.tsx';
import { ButtonLink, cx, Failure, GroupTag, PageHeader, Panel, Skeleton, Status, Tabs, useTab } from '../../components/ui.tsx';
import { get } from '../../lib/api.ts';
import { date, dateTime, relative, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { componentOptions, groupOptions } from './shared.tsx';
import { Outlook } from './Outlook.tsx';
import { StockTable, type StockSummary } from './StockTable.tsx';

interface Unit { id: string; unitNo: string; bloodGroup: string; component: string; volumeMl: number; expiresAt: string; status: string; testingStatus: string; storageLocation: string | null; department: string | null }
interface Movement { id: number; unitId: string; unitNo: string; bloodGroup: string; component: string; type: string; toStatus: string; reason: string | null; by: string | null; createdAt: string }
const TYPES = ['COLLECTED', 'SEPARATED', 'RELEASED', 'RESERVED', 'UNRESERVED', 'ISSUED', 'DISPATCHED', 'RECEIVED', 'QUARANTINED', 'DISCARDED', 'EXPIRED', 'MOVED', 'GROUP_CORRECTED'];

export default function Inventory() {
  const tab = useTab('stock');
  const can = useCan();
  const summary = useQuery({ queryKey: ['stock'], queryFn: () => get<StockSummary>('/inventory/summary'), enabled: tab === 'stock' });
  return (
    <>
      <PageHeader title="Inventory" actions={can('donations.record') && <ButtonLink to="/app/donations?new=1" icon={Plus}>Record donation</ButtonLink>} />
      <Tabs tabs={[{ value: 'stock', label: 'Stock' }, { value: 'units', label: 'Units' }, { value: 'history', label: 'Stock history' }]} />
      {tab === 'stock' && (summary.isPending ? <div className="panel"><Skeleton rows={9} /></div> : summary.isError ? <div className="panel"><Failure error={summary.error} retry={() => summary.refetch()} /></div> : <div className="grid gap-5 2xl:grid-cols-2"><Fridge summary={summary.data} className="2xl:col-span-2" /><Outlook /><Panel title="All groups and components" flush><StockTable summary={summary.data} detailed /></Panel></div>)}
      {tab === 'units' && <DataTable<Unit> endpoint="/inventory/units" search="Search unit, donation or storage" rowLink={(u) => `/app/inventory/${u.id}`}
        filters={[{ name: 'bloodGroup', label: 'Any group', options: groupOptions }, { name: 'component', label: 'Any component', options: componentOptions() }, { name: 'status', label: 'Any status', options: options(UNIT_STATUSES) }, { name: 'testing', label: 'Any test status', options: options(TESTING_STATUSES) }, { name: 'expiringDays', label: 'Any expiry', options: [3, 7, 14, 30].map((n) => ({ value: String(n), label: `${t('Expires within')} ${n} ${t('days')}` })) }]}
        empty={{ title: 'No blood units yet', text: 'Units appear here when a donation is recorded or a transfer is received.' }}
        columns={[
          { header: 'Group', sort: 'group', cell: (u) => <GroupTag group={u.bloodGroup} /> }, { header: 'Unit', sort: 'unit', cell: (u) => <span className="font-medium text-ink">{u.unitNo}</span> }, { header: 'Component', sort: 'component', cell: (u) => label(u.component) }, { header: 'Volume', sort: 'volume', cell: (u) => volume(u.volumeMl), hide: 'md' },
          { header: 'Expires', sort: 'expires', cell: (u) => <span className={cx(u.status === 'AVAILABLE' && +new Date(u.expiresAt) < Date.now() + 7 * 86400_000 && 'font-medium text-amber-ink')} title={relative(u.expiresAt)}>{date(u.expiresAt)}</span> },
          { header: 'Storage', cell: (u) => [u.storageLocation, u.department].filter(Boolean).join(', ') || '–', hide: 'lg' }, { header: 'Tests', cell: (u) => <Status value={u.testingStatus} />, hide: 'md' }, { header: 'Status', sort: 'status', cell: (u) => <Status value={u.status} /> },
        ]} />}
      {tab === 'history' && <DataTable<Movement> endpoint="/inventory/transactions" search="Search unit number" rowLink={(m) => `/app/inventory/${m.unitId}`} filters={[{ name: 'type', label: 'Any movement', options: options(TYPES) }]} empty={{ title: 'No stock movements yet' }}
        columns={[{ header: 'Time', cell: (m) => dateTime(m.createdAt) }, { header: 'Unit', cell: (m) => <span className="font-medium text-ink">{m.unitNo}</span> }, { header: 'Group', cell: (m) => <GroupTag group={m.bloodGroup} />, hide: 'sm' }, { header: 'Movement', cell: (m) => label(m.type) }, { header: 'Details', cell: (m) => m.reason ?? '–', hide: 'md' }, { header: 'By', cell: (m) => m.by ?? t('System'), hide: 'lg' }]} />}
    </>
  );
}
