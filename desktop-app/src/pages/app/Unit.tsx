import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DEFAULT_SHELF_LIFE } from '../../../shared/domain.ts';
import { FormDialog, type FieldDef } from '../../components/form.tsx';
import { BloodBag } from '../../components/BloodBag.tsx';
import { Button, ButtonLink, Details, Failure, Notice, PageHeader, Panel, Skeleton, Status } from '../../components/ui.tsx';
import { LabelDialog } from '../../components/UnitLabel.tsx';
import { get, send } from '../../lib/api.ts';
import { dateTime, relative, toMl, units as unitNames, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { Timeline, useDepartments } from './shared.tsx';

interface UnitData {
  id: string; unitNo: string; bloodGroup: string; component: keyof typeof DEFAULT_SHELF_LIFE; volumeMl: number; collectedAt: string; expiresAt: string; status: string; storageLocation: string | null; departmentId: string | null; department: string | null; releasedAt: string | null; releasedByName: string | null;
  donation: { id: string; donationNo: string; testingStatus: string; externalSource: string | null }; holder: string; origin: string; held: boolean;
  history: { id: number; type: string; toStatus: string; reason: string | null; by: string | null; organization: string; createdAt: string; requestNo: string | null; transferNo: string | null }[]; related: { id: string; unitNo: string; component: string; status: string; parent: boolean | null }[];
}
type Action = 'label' | 'release' | 'quarantine' | 'discard' | 'move' | 'separate';

export default function UnitPage() {
  const { id } = useParams();
  const can = useCan();
  const [action, setAction] = useState<Action | null>(null);
  const q = useQuery({ queryKey: ['unit', id], queryFn: () => get<UnitData>(`/inventory/units/${id}`) });
  const departments = useDepartments();
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const u = q.data;
  const live = new Date(u.expiresAt) > new Date();
  const manage = u.held && can('inventory.manage');
  const inStock = ['QUARANTINED', 'AVAILABLE', 'RESERVED'].includes(u.status);
  const post = (path: string) => (v: object) => send('POST', `/inventory/units/${u.id}/${path}`, v);
  const close = () => setAction(null);
  const reason: FieldDef[] = [{ name: 'reason', label: 'Reason', required: true, type: 'textarea' }];
  return (
    <>
      <PageHeader title={u.unitNo} back={{ to: '/app/inventory?view=units', label: 'Units' }} description={<span className="flex flex-wrap items-center gap-2"><Status value={u.status} />{!u.held && <span>{t('Held by')} {u.holder}</span>}</span>} actions={<>
        <Button variant="secondary" onClick={() => setAction('label')}>Print label</Button>
        {u.held && can('inventory.release') && u.status === 'QUARANTINED' && live && <Button onClick={() => setAction('release')} disabled={u.donation.testingStatus !== 'PASSED'} title={u.donation.testingStatus !== 'PASSED' ? t('All required tests must be verified and passed first.') : undefined}>Release for use</Button>}
        {manage && u.component === 'WHOLE_BLOOD' && ['QUARANTINED', 'AVAILABLE'].includes(u.status) && live && <Button variant="secondary" onClick={() => setAction('separate')}>Separate</Button>}
        {manage && (inStock || u.status === 'EXPIRED') && <Button variant="secondary" onClick={() => setAction('move')}>Move</Button>}
        {manage && ['AVAILABLE', 'RESERVED'].includes(u.status) && <Button variant="secondary" onClick={() => setAction('quarantine')}>Quarantine</Button>}
        {manage && (inStock || u.status === 'EXPIRED') && <Button variant="danger" onClick={() => setAction('discard')}>Discard</Button>}
      </>} />
      {u.status === 'QUARANTINED' && <div className="mb-6"><Notice tone="warn">{u.donation.testingStatus === 'PASSED' ? 'Not available for clinical use. Testing is complete, and an authorized person still has to release this unit.' : 'Not available for clinical use. Laboratory testing is not complete.'}</Notice></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-5">
          <section className="deep flex flex-wrap items-center gap-x-9 gap-y-5 rounded-[26px] p-6 sm:p-8" style={{ '--glass': '#24405f', '--bag-hole': 'var(--deep)', '--control': '#5f7896' } as React.CSSProperties}><BloodBag group={u.bloodGroup} component={u.component} level={['DISCARDED', 'EXPIRED', 'ISSUED', 'PROCESSED'].includes(u.status) ? 0 : 0.92} className="w-32 sm:w-40" /><div className="min-w-52 flex-1"><p className="wide text-[clamp(1.7rem,3vw,2.5rem)] leading-none">{label(u.component)}</p><p className="mt-2 text-[17px] text-white/75">{volume(u.volumeMl)}</p><p className="mt-7 text-white/65">{t('Expires')}</p><p className="figure text-[30px] leading-tight">{relative(u.expiresAt)}</p><p className="text-white/75">{dateTime(u.expiresAt)}</p></div></section>
          <Panel><Details items={[
            ['Collected', dateTime(u.collectedAt)],
            ['Storage', [u.storageLocation, u.department].filter(Boolean).join(', ') || '–'], ['Collected by', u.origin], ['Released', u.releasedAt ? `${dateTime(u.releasedAt)}${u.releasedByName ? `, ${u.releasedByName}` : ''}` : t('Not released')], ['Source', u.donation.externalSource ?? t('Registered donor')],
          ]} /></Panel>
          <Panel title="Laboratory" action={<Status value={u.donation.testingStatus} />}><p>{t('Sample')} {can('lab.view') ? <Link className="link" to={`/app/lab/${u.donation.id}`}>{u.donation.donationNo}</Link> : u.donation.donationNo}</p></Panel>
          {u.related.length > 0 && <Panel title="From the same donation" flush><ul className="divide-y divide-line">{u.related.map((r) => <li key={r.id}><Link to={`/app/inventory/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 hover:bg-sunken"><span><span className="font-medium text-ink">{r.unitNo}</span> {label(r.component)}{r.parent && ` (${t('original unit')})`}</span><Status value={r.status} /></Link></li>)}</ul></Panel>}
        </div>
        <Panel title="Unit history"><Timeline events={u.history.map((h) => ({ id: h.id, title: label(h.type), when: h.createdAt, detail: [h.by ?? h.organization, h.requestNo, h.transferNo, h.reason].filter(Boolean).join(', ') }))} /></Panel>
      </div>
      {action === 'label' && <LabelDialog unit={u} onClose={close} />}
      {action === 'release' && <FormDialog title="Release for clinical use" onClose={close} submit="Release unit" done="Unit released" onSubmit={post('release')} intro={<Notice tone="warn">{`${t('You authorize this unit for clinical use. This is recorded under your name.')}`}</Notice>} fields={[{ name: 'confirmed', type: 'checkbox', required: true, label: 'I reviewed the laboratory results and the unit label, and I am authorized to release blood.' }]} />}
      {action === 'quarantine' && <FormDialog title="Move to quarantine" onClose={close} submit="Quarantine unit" done="Unit quarantined" onSubmit={post('quarantine')} fields={reason} intro={u.status === 'RESERVED' ? <Notice tone="warn">This also ends its reservation.</Notice> : undefined} />}
      {action === 'discard' && <FormDialog title="Discard unit" danger onClose={close} submit="Discard unit" done="Unit discarded" onSubmit={post('discard')} fields={reason} intro={<Notice tone="bad">Discarding is permanent.</Notice>} />}
      {action === 'move' && <FormDialog title="Move unit" onClose={close} submit="Move unit" done="Unit moved" initial={{ storageLocation: u.storageLocation, departmentId: u.departmentId }} onSubmit={post('move')} fields={[{ name: 'storageLocation', label: 'Storage place', required: true, full: true }, ...(departments.length ? [{ name: 'departmentId', label: 'Department', type: 'select' as const, options: departments, full: true }] : []), { name: 'reason', label: 'Note', full: true }]} />}
      {action === 'separate' && <FormDialog title="Separate into components" onClose={close} submit="Separate unit" done="Unit separated" initial={unitNames().volumeUnit === 'mL' ? { RED_CELLS: Math.round(u.volumeMl * 0.6), PLASMA: Math.round(u.volumeMl * 0.27), PLATELETS: Math.round(u.volumeMl * 0.11) } : {}}
        intro={<p>{t('Enter the volume of each component you prepared. Leave the others empty. Total available:')} {volume(u.volumeMl)}</p>}
        onSubmit={(v) => post('separate')({ components: ['RED_CELLS', 'PLASMA', 'PLATELETS'].filter((c) => Number(v[c]) > 0).map((c) => ({ component: c, volumeMl: toMl(v[c]), storageLocation: v[`${c}_place`] })) })}
        fields={['RED_CELLS', 'PLASMA', 'PLATELETS'].flatMap((c) => [{ name: c, label: `${label(c)} (${unitNames().volumeUnit})`, type: 'number' as const, min: 0 }, { name: `${c}_place`, label: 'Storage place' }])} />}
      <div className="mt-6"><ButtonLink to="/app/inventory?view=history" variant="ghost" size="sm">All stock movements</ButtonLink></div>
    </>
  );
}
