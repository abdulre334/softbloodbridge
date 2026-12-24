import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormDialog } from '../../components/form.tsx';
import { Button, cx, Details, Dialog, Empty, errorText, Failure, GroupTag, Notice, PageHeader, Panel, Skeleton, Status, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { countryName, date, dateTime, number, relative, toCelsius, units, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import type { Item } from './Requests.tsx';
import { nextText, Stages, type NextStep } from './requestSteps.tsx';
import { Timeline } from './shared.tsx';

interface Reservation { id: string; status: string; unitId: string; unitNo: string; bloodGroup: string; component: string; unitStatus: string; unitExpiresAt: string; expiresAt: string; crossmatchResult: string | null; crossmatchReference: string | null; authorizedBy: string | null; issuedTo: string | null; held: boolean; holder: string }
interface RequestData {
  id: string; requestNo: string; requesterOrgId: string | null; fulfillerOrgId: string | null; requester: string | null; fulfiller: string | null; hospitalName: string; department: string | null; patient: { id: string; fullName: string } | null; patientReference: string | null; priority: string; status: string; verificationStatus: string; publicVisible: boolean; requiredBy: string;
  city: string; country: string; location: string | null; contactName: string; contactPhone: string; notes: string | null; createdAt: string; items: Item[]; own: boolean; supplies: boolean; local: boolean; requireCrossmatch: boolean; reservations: Reservation[]; transfers: { id: string; transferNo: string; status: string }[];
  next: NextStep;
  history: { id: number; fromStatus: string | null; toStatus: string; note: string | null; organization: string | null; createdAt: string }[];
}
const OPEN = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_FULFILLED'];

export default function RequestPage() {
  const { id } = useParams();
  const can = useCan();
  const [open, setOpen] = useState<string | null>(null);
  const [reserve, setReserve] = useState<Item | null>(null);
  const [target, setTarget] = useState<{ kind: 'crossmatch' | 'issue' | 'release'; r: Reservation } | null>(null);
  const toast = useToast();
  const client = useQueryClient();
  const q = useQuery({ queryKey: ['request', id], queryFn: () => get<RequestData>(`/requests/${id}`), refetchInterval: 30_000 });
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const r = q.data;
  const isOpen = OPEN.includes(r.status);
  const unclaimed = !r.fulfillerOrgId;
  const reviewer = can('requests.review');
  const verifies = reviewer && isOpen && (r.requesterOrgId ? r.own : r.supplies);
  const handles = reviewer && (r.supplies || (unclaimed && !r.own));
  const allocating = r.supplies && can('requests.allocate') && ['APPROVED', 'PARTIALLY_FULFILLED'].includes(r.status);
  const active = r.reservations.filter((x) => x.status === 'ACTIVE');
  const sendable = active.filter((x) => x.held && x.unitStatus === 'RESERVED');
  const close = () => setOpen(null);
  const needed = r.items.reduce((n, i) => n + i.quantity, 0);
  const delivered = r.items.reduce((n, i) => n + i.fulfilledQuantity, 0);
  const issued = r.reservations.filter((x) => x.status === 'ISSUED').length;
  const held = active.length + issued;
  const of = (n: number) => `${number(Math.min(n, needed))} ${t('of')} ${number(needed)}`;
  const stages = [
    { label: 'Requested', done: true, note: relative(r.createdAt) }, { label: 'Verified', done: r.verificationStatus === 'VERIFIED' }, { label: 'Approved', done: ['APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED'].includes(r.status) },
    ...(r.own || r.supplies ? [{ label: 'Reserved', done: held >= needed || delivered >= needed, note: of(Math.max(held, delivered)) }] : []),
    ...(r.local ? [] : [{ label: 'Delivered', done: delivered >= needed, note: of(delivered) }]),
    ...(r.own || r.local ? [{ label: 'Issued', done: issued >= needed, note: of(issued) }] : []),
  ];
  const short = r.next.code === 'RESERVE' && r.next.ours;
  const review = (action: string) => (v: object = {}) => send('POST', `/requests/${r.id}/review`, { action, ...v });
  const quick = async (action: string, done: string) => { try { await review(action)(); toast(done); } catch (e) { toast(errorText(e), 'bad'); } await client.invalidateQueries(); };
  return (
    <>
      <PageHeader title={r.requestNo} back={{ to: '/app/requests', label: 'Requests' }} description={<span className="flex flex-wrap items-center gap-2"><Status value={r.priority} /><Status value={r.status} /><Status value={r.verificationStatus} />{r.publicVisible && <span className="text-sm">{t('Shown on the emergency page')}</span>}</span>} actions={<>
        {verifies && r.verificationStatus === 'UNVERIFIED' && <Button onClick={() => setOpen('verify')}>Verify request</Button>}
        {verifies && r.verificationStatus === 'VERIFIED' && r.priority === 'EMERGENCY' && <Button variant="secondary" onClick={() => setOpen('publish')}>{r.publicVisible ? 'Remove from emergency page' : 'Show on emergency page'}</Button>}
        {handles && r.status === 'PENDING' && r.verificationStatus === 'VERIFIED' && <Button variant="secondary" onClick={() => quick('START', 'You are reviewing this request')}>{unclaimed ? 'Take this request' : 'Start review'}</Button>}
        {handles && ['PENDING', 'UNDER_REVIEW'].includes(r.status) && r.verificationStatus === 'VERIFIED' && <Button onClick={() => quick('APPROVE', 'Request approved')}>Approve</Button>}
        {allocating && !r.local && sendable.length > 0 && can('transfers.manage') && <Button variant="danger" onClick={() => setOpen('dispatch')}>Dispatch reserved units</Button>}
        {handles && !unclaimed && ['UNDER_REVIEW', 'APPROVED'].includes(r.status) && r.requesterOrgId && !r.own && <Button variant="ghost" onClick={() => setOpen('return')}>Hand back</Button>}
        {handles && !unclaimed && ['PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(r.status) && <Button variant="ghost" onClick={() => setOpen('reject')}>Reject</Button>}
        {r.own && isOpen && can('requests.create') && <Button variant="ghost" onClick={() => setOpen('cancel')}>Cancel request</Button>}
      </>} />
      {!['REJECTED', 'CANCELLED'].includes(r.status) && <Stages stages={stages} />}
      {r.next.code !== 'NONE' && <p className={cx('mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[22px] px-6 py-4 text-[17px]', r.next.ours ? 'deep' : 'bg-surface')}><span>{t(r.next.ours ? 'Next for us:' : 'Next:')} <b className="font-bold">{nextText(r.next)}</b></span>{short && can('donors.search') && <Link to={`/app/donor-search?bloodGroup=${encodeURIComponent(r.items.find((i) => i.fulfilledQuantity < i.quantity)?.bloodGroup ?? '')}&city=${encodeURIComponent(r.city)}&availability=AVAILABLE`} className="underline underline-offset-2">{t('Not enough stock? Find donors nearby')}</Link>}</p>}
      <div className="grid items-start gap-5 xl:grid-cols-[1.7fr_1fr]">
        <div className="space-y-5">
          <Panel title="Blood needed" flush>
            <ul className="divide-y divide-line">{r.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-6 py-4"><GroupTag group={i.bloodGroup} /><span className="min-w-40 grow"><span className="font-medium text-ink">{number(i.quantity)} × {label(i.component)}</span><span className="block text-sm text-muted">{number(i.fulfilledQuantity)} {t('delivered')}</span></span>
                <progress max={i.quantity} value={i.fulfilledQuantity} aria-label={t('Delivered')} className="h-2 w-28 overflow-hidden rounded [&::-moz-progress-bar]:bg-green [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-green" />
                {allocating && i.fulfilledQuantity < i.quantity && <Button size="sm" onClick={() => setReserve(i)}>Reserve units</Button>}</li>
            ))}</ul>
          </Panel>
          {(r.reservations.length > 0 || allocating) && <Panel title="Units for this request" flush>{r.reservations.length === 0 ? <Empty title="No units reserved yet">Reserve units from your stock to continue.</Empty> : <ul className="divide-y divide-line">{r.reservations.map((x) => {
            const canIssue = x.held && x.status === 'ACTIVE' && x.unitStatus === 'RESERVED' && can('inventory.issue');
            const issuer = canIssue && (r.local || r.own);
            const needsMatch = r.requireCrossmatch && ['RED_CELLS', 'WHOLE_BLOOD'].includes(x.component) && x.crossmatchResult !== 'COMPATIBLE';
            return (
              <li key={x.id} className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3.5', x.status === 'RELEASED' && 'opacity-65')}><GroupTag group={x.bloodGroup} />
                <span className="min-w-44 grow">{x.held && can('inventory.view') ? <Link to={`/app/inventory/${x.unitId}`} className="link font-medium">{x.unitNo}</Link> : <span className="font-medium text-ink">{x.unitNo}</span>}<span className="block text-sm text-muted">{t('Expires')} {date(x.unitExpiresAt)}, {x.holder}</span>{x.crossmatchResult && <span className="block text-sm">{t('Crossmatch')} {x.crossmatchReference}: {label(x.crossmatchResult)}</span>}{x.issuedTo && <span className="block text-sm">{t('Issued to')} {x.issuedTo}, {t('authorized by')} {x.authorizedBy}</span>}</span>
                <Status value={x.status === 'RELEASED' ? 'CANCELLED' : x.status === 'ISSUED' ? 'ISSUED' : x.unitStatus} text={x.status === 'RELEASED' ? 'Reservation ended' : undefined} />
                {issuer && !x.crossmatchResult && <Button size="sm" variant="secondary" onClick={() => setTarget({ kind: 'crossmatch', r: x })}>Record crossmatch</Button>}
                {issuer && <Button size="sm" disabled={needsMatch} title={needsMatch ? t('Record a compatible crossmatch first.') : undefined} onClick={() => setTarget({ kind: 'issue', r: x })}>Issue</Button>}
                {x.held && x.status === 'ACTIVE' && x.unitStatus === 'RESERVED' && can('requests.allocate', 'inventory.issue') && <Button size="sm" variant="ghost" onClick={() => setTarget({ kind: 'release', r: x })}>End reservation</Button>}</li>
            );
          })}</ul>}</Panel>}
          {r.transfers.length > 0 && <Panel title="Transfers" flush><ul className="divide-y divide-line">{r.transfers.map((x) => <li key={x.id} className="flex items-center justify-between px-6 py-3">{can('transfers.view') ? <Link className="link" to={`/app/transfers/${x.id}`}>{x.transferNo}</Link> : x.transferNo}<Status value={x.status} /></li>)}</ul></Panel>}
        </div>
        <div className="space-y-5">
          <Panel title="Details"><Details items={[
            ['Hospital', r.hospitalName], ['Department', r.department], ['Needed by', <>{dateTime(r.requiredBy)} <span className="text-muted">({relative(r.requiredBy)})</span></>], ['Supplier', r.fulfiller ?? t('Open to blood banks')], ['Patient reference', r.patientReference ?? t('Hidden until you take this request')],
            ...(r.patient ? [['Patient', <Link className="link" to={`/app/patients?open=${r.patient.id}`}>{r.patient.fullName}</Link>] as [string, React.ReactNode]] : []), ['Place', [r.location, r.city, countryName(r.country)].filter(Boolean).join(', ')], ['Contact', <>{r.contactName}<br /><a className="link" dir="ltr" href={`tel:${r.contactPhone}`}>{r.contactPhone}</a></>], ['Created', dateTime(r.createdAt)], ['Notes', r.notes],
          ]} /></Panel>
          <Panel title="Progress"><Timeline events={r.history.map((h) => ({ id: h.id, title: label(h.toStatus), when: h.createdAt, detail: [h.organization, h.note].filter(Boolean).join(', ') }))} /></Panel>
        </div>
      </div>
      {reserve && <ReserveDialog request={r} item={reserve} onClose={() => setReserve(null)} />}
      {open === 'verify' && <FormDialog title="Verify request" onClose={close} submit="Confirm as genuine" done="Request verified" intro={<p>{t('Call the contact person if you are not sure this request is real.')}</p>} fields={r.priority === 'EMERGENCY' ? [{ name: 'publicVisible', type: 'checkbox', label: 'Show on the emergency page for donors and patients (hospital, blood group and organization phone only).' }] : []} onSubmit={(v) => send('POST', `/requests/${r.id}/verification`, { verified: true, ...v })} />}
      {open === 'publish' && <FormDialog title={r.publicVisible ? 'Remove from emergency page' : 'Show on emergency page'} onClose={close} submit={r.publicVisible ? 'Remove' : 'Publish'} done="Saved" fields={[]} intro={<p>{t('The emergency page shows the hospital, city, blood group and organization phone. It never shows patient details.')}</p>} onSubmit={() => send('POST', `/requests/${r.id}/verification`, { verified: true, publicVisible: !r.publicVisible })} />}
      {open === 'reject' && <FormDialog title="Reject request" danger onClose={close} submit="Reject request" done="Request rejected" fields={[{ name: 'note', label: 'Reason', type: 'textarea', required: true, hint: 'The requester sees this.' }]} onSubmit={review('REJECT')} />}
      {open === 'return' && <FormDialog title="Hand back this request" onClose={close} submit="Hand back" done="Request is open to other blood banks" intro={<p>{t('Reserved units go back to your stock, and every blood bank can take the request.')}</p>} fields={[{ name: 'note', label: 'Note', type: 'textarea' }]} onSubmit={review('RETURN')} />}
      {open === 'cancel' && <FormDialog title="Cancel request" danger onClose={close} submit="Cancel this request" done="Request cancelled" fields={[{ name: 'note', label: 'Reason', type: 'textarea' }]} onSubmit={(v) => send('POST', `/requests/${r.id}/cancel`, v)} />}
      {open === 'dispatch' && <FormDialog title="Dispatch units" onClose={close} submit="Dispatch" done="Units are on their way" intro={<Notice>{`${sendable.map((x) => x.unitNo).join(', ')} → ${r.requester}`}</Notice>} fields={[{ name: 'courier', label: 'Courier or driver', full: true }, { name: 'dispatchTemperatureC', label: `${t('Temperature')} (°${units().temperatureUnit})`, type: 'number' }, { name: 'notes', label: 'Notes', type: 'textarea' }]} onSubmit={(v) => send('POST', '/transfers', { ...v, dispatchTemperatureC: toCelsius(v.dispatchTemperatureC), requestId: r.id, unitIds: sendable.map((x) => x.unitId) })} />}
      {target?.kind === 'crossmatch' && <FormDialog title={`${t('Crossmatch')} ${target.r.unitNo}`} onClose={() => setTarget(null)} submit="Save crossmatch" done="Crossmatch saved" intro={<Notice tone="warn">Enter the result of a laboratory crossmatch. An incompatible unit goes back to general stock.</Notice>} fields={[{ name: 'result', label: 'Result', type: 'select', required: true, full: true, options: [{ value: 'COMPATIBLE', label: 'Compatible' }, { value: 'INCOMPATIBLE', label: 'Incompatible' }] }, { name: 'reference', label: 'Laboratory reference', required: true, full: true }]} onSubmit={(v) => send('POST', `/reservations/${target.r.id}/crossmatch`, v)} />}
      {target?.kind === 'issue' && <FormDialog title={`${t('Issue')} ${target.r.unitNo}`} onClose={() => setTarget(null)} submit="Issue unit" done="Unit issued" intro={<Notice tone="warn">Issuing is final. SoftBloodBridge does not approve transfusions. The named clinician does.</Notice>} fields={[{ name: 'authorizedBy', label: 'Authorizing clinician', required: true, full: true }, { name: 'issuedTo', label: 'Issued to (ward or person)', required: true, full: true }, { name: 'confirmed', type: 'checkbox', required: true, label: 'Unit label, patient reference and paperwork were checked.' }]} onSubmit={(v) => send('POST', `/reservations/${target.r.id}/issue`, v)} />}
      {target?.kind === 'release' && <FormDialog title="End reservation" onClose={() => setTarget(null)} submit="Return to stock" done="Unit is available again" fields={[]} intro={<p>{target.r.unitNo}: {t('the unit goes back to your available stock.')}</p>} onSubmit={() => send('POST', `/reservations/${target.r.id}/release`)} />}
    </>
  );
}

interface Candidate { id: string; unitNo: string; bloodGroup: string; volumeMl: number; expiresAt: string; storageLocation: string | null; identical: boolean }
function ReserveDialog({ request, item, onClose }: { request: RequestData; item: Item; onClose: () => void }) {
  const toast = useToast();
  const client = useQueryClient();
  const [picked, setPicked] = useState<string[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const q = useQuery({ queryKey: ['candidates', request.id, item.id], queryFn: () => get<{ units: Candidate[]; open: number }>(`/requests/${request.id}/candidates?itemId=${item.id}`), staleTime: 0 });
  const substitute = q.data?.units.some((u) => picked.includes(u.id) && !u.identical);
  const save = async () => {
    setBusy(true); setError('');
    try { await send('POST', `/requests/${request.id}/reservations`, { requestItemId: item.id, unitIds: picked, acknowledgeSubstitution: reviewed }); toast('Units reserved'); await client.invalidateQueries(); onClose(); } catch (e) { setError(errorText(e)); void q.refetch(); } finally { setBusy(false); }
  };
  return (
    <Dialog title={`${t('Reserve')} ${item.bloodGroup} ${label(item.component)}`} onClose={onClose} wide>
      <Notice tone="warn">Suggestions use ABO/Rh groups only. They do not replace crossmatching or a clinical decision.</Notice>
      {q.isPending ? <Skeleton /> : q.isError ? <Failure error={q.error} /> : q.data.units.length === 0 ? <Empty title="No suitable units in stock">Hand the request back, or transfer units from another organization first.</Empty> : (
        <>
          <p className="my-4 text-ink">{number(picked.length)} {t('of')} {number(q.data.open)} {t('selected. Units that expire first are listed first.')}</p>
          <ul className="panel max-h-80 divide-y divide-line overflow-y-auto">{q.data.units.map((u) => {
            const on = picked.includes(u.id);
            return <li key={u.id}><label className="flex cursor-pointer flex-wrap items-center gap-4 px-4 py-3 hover:bg-sunken"><input type="checkbox" checked={on} disabled={!on && picked.length >= q.data.open} onChange={() => setPicked(on ? picked.filter((x) => x !== u.id) : [...picked, u.id])} className="size-4 accent-[#d93045]" /><GroupTag group={u.bloodGroup} /><span className="grow"><span className="font-medium text-ink">{u.unitNo}</span><span className="block text-sm text-muted">{volume(u.volumeMl)}{u.storageLocation && `, ${u.storageLocation}`}</span></span><span className="text-sm">{t('Expires')} {date(u.expiresAt)}</span>{!u.identical && <Status value="LIMITED" text="Different group" />}</label></li>;
          })}</ul>
          {substitute && <label className="mt-4 flex gap-3"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-1 size-4" /><span className="text-ink">{t('A qualified person reviewed the use of a different blood group for this patient.')}</span></label>}
        </>
      )}
      {error && <div className="mt-4"><Notice tone="bad">{error}</Notice></div>}
      <div className="mt-6 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!picked.length || (substitute && !reviewed)} onClick={save}>Reserve units</Button></div>
    </Dialog>
  );
}
