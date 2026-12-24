import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '../../components/DataTable.tsx';
import { Form, options } from '../../components/form.tsx';
import { Button, Dialog, GroupTag, PageHeader, Skeleton, Status, useToast } from '../../components/ui.tsx';
import { getPage, send } from '../../lib/api.ts';
import { date, dateTime, number, toCelsius, units } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';
import { useOrganizations } from './shared.tsx';

interface Row { id: string; transferNo: string; status: string; from: string; to: string; dispatchedAt: string; receivedAt: string | null; requestNo: string | null; incoming: boolean; units: number }
export default function Transfers() {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Transfers" description="Units travelling between organizations. Stock changes hands only after the receiver confirms." actions={can('transfers.manage') && <Button icon={Plus} onClick={() => setAdding(true)}>New transfer</Button>} />
      <DataTable<Row> endpoint="/transfers" search="Search number or organization" rowLink={(x) => `/app/transfers/${x.id}`} empty={{ title: 'No transfers yet' }} filters={[{ name: 'direction', label: 'Both directions', options: [{ value: 'incoming', label: 'Incoming' }, { value: 'outgoing', label: 'Outgoing' }] }, { name: 'status', label: 'Any status', options: options(['DISPATCHED', 'RECEIVED', 'CANCELLED']) }]}
        columns={[{ header: 'Transfer', sort: 'number', cell: (x) => <><span className="block font-medium text-ink">{x.transferNo}</span><span className="text-sm text-muted">{t(x.incoming ? 'Incoming' : 'Outgoing')}</span></> }, { header: 'From', sort: 'from', cell: (x) => x.from, hide: 'sm' }, { header: 'To', sort: 'to', cell: (x) => x.to }, { header: 'Units', cell: (x) => number(x.units), end: true }, { header: 'Request', cell: (x) => x.requestNo ?? '–', hide: 'lg' }, { header: 'Dispatched', sort: 'dispatched', cell: (x) => dateTime(x.dispatchedAt), hide: 'md' }, { header: 'Status', sort: 'status', cell: (x) => <Status value={x.status} text={x.status === 'DISPATCHED' ? 'On the way' : undefined} /> }]} />
      {adding && <NewTransfer onClose={() => setAdding(false)} />}
    </>
  );
}
interface Unit { id: string; unitNo: string; bloodGroup: string; component: string; expiresAt: string }
function NewTransfer({ onClose }: { onClose: () => void }) {
  const user = useUser();
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const targets = useOrganizations('HOSPITAL,BLOOD_BANK', user.organization!.id);
  const stock = useQuery({ queryKey: ['transfer-stock', search], queryFn: () => getPage<Unit>(`/inventory/units?status=AVAILABLE&pageSize=100&q=${encodeURIComponent(search)}`) });
  const [known, setKnown] = useState<Record<string, Unit>>({});
  return (
    <Dialog title="New transfer" onClose={onClose} wide>
      <Form submit="Dispatch" onCancel={onClose} initial={{ unitIds: [] }} onSubmit={async (v) => { const x = await send<{ id: string; transferNo: string }>('POST', '/transfers', { ...v, dispatchTemperatureC: toCelsius(v.dispatchTemperatureC) }); toast('Units are on their way'); await client.invalidateQueries(); navigate(`/app/transfers/${x.id}`); }} fields={[
        { name: 'toOrgId', label: 'Send to', type: 'select', options: targets, required: true, full: true },
        { name: 'unitIds', label: 'Units', type: 'custom', render: (value: string[], set) => (
          <fieldset><legend className="mb-1 text-[14.5px] font-medium text-ink">{t('Available units')} ({number(value.length)} {t('selected')})</legend><input type="search" className="control mb-2" placeholder={t('Search unit or storage')} aria-label={t('Search unit or storage')} value={search} onChange={(e) => setSearch(e.target.value)} />
            {value.length > 0 && <p className="mb-2 text-sm text-muted">{value.map((id) => known[id]?.unitNo).join(', ')}</p>}
            {stock.isPending ? <Skeleton rows={3} /> : <ul className="panel max-h-64 divide-y divide-line overflow-y-auto">{stock.data?.data.length ? stock.data.data.map((u) => <li key={u.id}><label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-sunken"><input type="checkbox" checked={value.includes(u.id)} onChange={(e) => { setKnown((k) => ({ ...k, [u.id]: u })); set(e.target.checked ? [...value, u.id] : value.filter((x) => x !== u.id)); }} className="size-4 accent-[#d93045]" /><GroupTag group={u.bloodGroup} /><span className="grow"><span className="text-ink">{u.unitNo}</span> {label(u.component)}</span><span className="text-sm text-muted">{date(u.expiresAt)}</span></label></li>) : <li className="px-4 py-3 text-muted">{t('No available units found')}</li>}</ul>}
          </fieldset>) },
        { name: 'courier', label: 'Courier or driver' }, { name: 'dispatchTemperatureC', label: `${t('Temperature')} (°${units().temperatureUnit})`, type: 'number' }, { name: 'notes', label: 'Notes', type: 'textarea' },
      ]} />
    </Dialog>
  );
}
