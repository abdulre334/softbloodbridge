import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { FormDialog } from '../../components/form.tsx';
import { Button, Details, Failure, Notice, PageHeader, Panel, Skeleton, Status } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { dateTime } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { ItemList, type Item } from './Requests.tsx';
import { Timeline } from './shared.tsx';

interface Data { id: string; requestNo: string; hospitalName: string; priority: string; status: string; verificationStatus: string; requiredBy: string; createdAt: string; contactName: string; contactPhone: string; notes: string | null; items: Item[]; fulfiller: { name: string; phone: string | null; city: string } | null; history: { id: number; toStatus: string; note: string | null; organization: string | null; createdAt: string }[] }
export default function MyRequest() {
  const { id } = useParams();
  const [cancel, setCancel] = useState(false);
  const q = useQuery({ queryKey: ['my-request', id], queryFn: () => get<Data>(`/me/requests/${id}`), refetchInterval: 30_000 });
  if (q.isPending) return <Skeleton rows={7} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const r = q.data;
  const open = !['FULFILLED', 'REJECTED', 'CANCELLED'].includes(r.status);
  return (
    <>
      <PageHeader title={r.requestNo} back={{ to: '/app/my-requests', label: 'My requests' }} description={<span className="flex gap-2"><Status value={r.priority} /><Status value={r.status} /></span>} actions={open && <Button variant="secondary" onClick={() => setCancel(true)}>Cancel request</Button>} />
      {open && r.verificationStatus === 'UNVERIFIED' && <div className="mb-6"><Notice tone="warn">{`${r.fulfiller?.name} ${t('still has to verify this request. Keep your phone reachable.')}`}</Notice></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Panel title="Details"><div className="mb-6"><ItemList items={r.items} /></div><Details items={[['Sent to', r.fulfiller?.name], ['Organization phone', r.fulfiller?.phone && <a className="link" dir="ltr" href={`tel:${r.fulfiller.phone}`}>{r.fulfiller.phone}</a>], ['Treating hospital', r.hospitalName], ['Needed by', dateTime(r.requiredBy)], ['Contact', `${r.contactName}, ${r.contactPhone}`], ['Notes', r.notes]]} /></Panel>
        <Panel title="Progress"><Timeline events={r.history.map((h) => ({ id: h.id, title: label(h.toStatus), when: h.createdAt, detail: [h.organization, h.note].filter(Boolean).join(', ') }))} /></Panel>
      </div>
      {cancel && <FormDialog title="Cancel request" danger onClose={() => setCancel(false)} submit="Cancel this request" done="Request cancelled" fields={[]} intro={<p>{t('The organization will stop working on it.')}</p>} onSubmit={() => send('POST', `/me/requests/${r.id}/cancel`)} />}
    </>
  );
}
