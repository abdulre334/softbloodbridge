import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormDialog, type FieldDef, type Values } from '../../components/form.tsx';
import { Button, Details, Failure, GroupTag, Notice, PageHeader, Panel, Skeleton, Status } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { date, dateTime, temperature, toCelsius, units, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';

interface TransferData { id: string; transferNo: string; status: string; from: string; to: string; requestId: string | null; requestNo: string | null; courier: string | null; dispatchTemperatureC: number | null; receiveTemperatureC: number | null; notes: string | null; dispatchedAt: string; receivedAt: string | null; incoming: boolean; items: { unitId: string; unitNo: string; bloodGroup: string; component: string; volumeMl: number; expiresAt: string; accepted: boolean | null; note: string | null }[] }

export default function TransferPage() {
  const { id } = useParams();
  const can = useCan();
  const [open, setOpen] = useState<'receive' | 'cancel' | null>(null);
  const q = useQuery({ queryKey: ['transfer', id], queryFn: () => get<TransferData>(`/transfers/${id}`) });
  if (q.isPending) return <Skeleton rows={7} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const x = q.data;
  const onTheWay = x.status === 'DISPATCHED' && can('transfers.manage');
  const fields: FieldDef[] = [
    ...x.items.flatMap((i): FieldDef[] => [
      { name: `ok-${i.unitId}`, label: `${i.unitNo}, ${i.bloodGroup} ${label(i.component)}`, type: 'select', required: true, options: [{ value: 'yes', label: 'Accept, in good condition' }, { value: 'no', label: 'Do not accept' }] },
      { name: `note-${i.unitId}`, label: 'What is wrong?', required: true, show: (v) => v[`ok-${i.unitId}`] === 'no' },
      { name: `gap-${i.unitId}`, label: '', type: 'custom', render: () => null, show: (v) => v[`ok-${i.unitId}`] !== 'no' },
    ]),
    { name: 'temperature', label: `${t('Temperature on arrival')} (°${units().temperatureUnit})`, type: 'number' }, { name: 'storageLocation', label: 'Storage place' },
  ];
  const receive = (v: Values) => send('POST', `/transfers/${x.id}/receive`, { receiveTemperatureC: toCelsius(v.temperature), storageLocation: v.storageLocation, items: x.items.map((i) => ({ unitId: i.unitId, accepted: v[`ok-${i.unitId}`] === 'yes', note: v[`note-${i.unitId}`] })) });
  return (
    <>
      <PageHeader title={x.transferNo} back={{ to: '/app/transfers', label: 'Transfers' }} description={<Status value={x.status} text={x.status === 'DISPATCHED' ? 'On the way' : undefined} />} actions={<>{onTheWay && x.incoming && <Button onClick={() => setOpen('receive')}>Confirm delivery</Button>}{onTheWay && !x.incoming && <Button variant="secondary" onClick={() => setOpen('cancel')}>Cancel transfer</Button>}</>} />
      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Units" flush><ul className="divide-y divide-line">{x.items.map((i) => <li key={i.unitId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3.5"><GroupTag group={i.bloodGroup} /><span className="min-w-40 grow">{can('inventory.view') ? <Link className="link" to={`/app/inventory/${i.unitId}`}>{i.unitNo}</Link> : i.unitNo} {label(i.component)}<span className="block text-sm text-muted">{volume(i.volumeMl)}, {t('expires')} {date(i.expiresAt)}{i.note && `, ${i.note}`}</span></span>{i.accepted !== null && <Status value={i.accepted ? 'ACCEPTED' : 'REJECTED'} text={i.accepted ? 'Accepted' : 'Not accepted'} />}</li>)}</ul></Panel>
        <Panel title="Details"><Details items={[['From', x.from], ['To', x.to], ['Dispatched', dateTime(x.dispatchedAt)], ['Received', dateTime(x.receivedAt)], ['Temperature at dispatch', temperature(x.dispatchTemperatureC)], ['Temperature on arrival', temperature(x.receiveTemperatureC)], ['Courier', x.courier], ['Request', x.requestId ? <Link className="link" to={`/app/requests/${x.requestId}`}>{x.requestNo}</Link> : null], ['Notes', x.notes]]} /></Panel>
      </div>
      {open === 'receive' && <FormDialog title="Confirm delivery" wide onClose={() => setOpen(null)} submit="Confirm delivery" done="Delivery confirmed" initial={Object.fromEntries(x.items.map((i) => [`ok-${i.unitId}`, 'yes']))} intro={<Notice>Check each unit. Units you do not accept go into quarantine.</Notice>} fields={fields} onSubmit={receive} />}
      {open === 'cancel' && <FormDialog title="Cancel transfer" danger onClose={() => setOpen(null)} submit="Cancel this transfer" done="Transfer cancelled" fields={[]} intro={<p>{t('Do this only if the units never left or are back in your storage.')}</p>} onSubmit={() => send('POST', `/transfers/${x.id}/cancel`)} />}
    </>
  );
}
