import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CONSENT_TYPES } from '../../../shared/domain.ts';
import { FormDialog } from '../../components/form.tsx';
import { BloodBag } from '../../components/BloodBag.tsx';
import { Button, ButtonLink, Details, Empty, Failure, Notice, PageHeader, Panel, Skeleton, Status } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { countryName, date, dateTime, hemoglobin, temperature, toCelsius, toGdl, units, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { donorFields, ELIGIBILITY } from './Donors.tsx';

interface Screening { id: string; decision: string; createdAt: string; deferredUntil: string | null; by: string; hemoglobin?: number | null; weightKg?: number | null; systolic?: number | null; diastolic?: number | null; pulse?: number | null; temperatureC?: number | null; notes?: string | null }
interface DonorData {
  id: string; donorNo: string; fullName: string; email: string | null; phone: string | null; address: string | null; area: string | null; city: string; country: string; dateOfBirth: string | null; sex: string | null; bloodGroup: string | null; groupConfirmed: boolean;
  availability: string; verificationStatus: string; eligibilityStatus: string; deferredUntil: string | null; lastDonationAt: string | null; hasAccount: boolean; consents: Record<string, boolean>; screenings: Screening[]; donations: { id: string; donationNo: string; collectedAt: string; volumeMl: number; testingStatus: string }[];
}

export default function DonorPage() {
  const { id } = useParams();
  const can = useCan();
  const [open, setOpen] = useState<'edit' | 'screen' | 'consent' | 'verify' | 'reject' | null>(null);
  const q = useQuery({ queryKey: ['donor', id], queryFn: () => get<DonorData>(`/donors/${id}`) });
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const close = () => setOpen(null);
  const recent = d.screenings[0]?.decision === 'CLEARED' && Date.now() - +new Date(d.screenings[0].createdAt) < 86400_000 && d.eligibilityStatus === 'CLEARED';
  return (
    <>
      <PageHeader title={d.fullName} back={{ to: '/app/donors', label: 'Donors' }} description={<span className="flex flex-wrap items-center gap-2">{d.donorNo}<Status value={d.verificationStatus} /><Status value={d.eligibilityStatus} text={ELIGIBILITY[d.eligibilityStatus]} /></span>} actions={<>
        {can('donors.review') && <Button onClick={() => setOpen('screen')}>Record screening</Button>}
        {can('donations.record') && recent && <ButtonLink to={`/app/donations?new=1&donor=${d.id}`} variant="danger">Record donation</ButtonLink>}
        {can('donors.manage') && <Button variant="secondary" onClick={() => setOpen('edit')}>Edit</Button>}
        {can('donors.manage') && d.verificationStatus !== 'VERIFIED' && <Button variant="secondary" onClick={() => setOpen('verify')}>Verify identity</Button>}
        {can('donors.manage') && d.verificationStatus === 'UNVERIFIED' && <Button variant="ghost" onClick={() => setOpen('reject')}>Reject</Button>}
      </>} />
      <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          <Panel title="Profile"><div className="flex flex-wrap gap-6">{d.bloodGroup && <div className="w-26 text-center"><BloodBag group={d.bloodGroup} level={d.groupConfirmed ? 0.9 : 0.35} className="mx-auto w-24" /><p className="mt-2 text-sm text-muted">{t(d.groupConfirmed ? 'Laboratory confirmed' : 'Not confirmed')}</p></div>}<div className="min-w-60 flex-1"><Details items={[
            ['Phone', d.phone && <a className="link" href={`tel:${d.phone}`} dir="ltr">{d.phone}</a>], ['Email', d.email && <a className="link" href={`mailto:${d.email}`}>{d.email}</a>], ['Date of birth', date(d.dateOfBirth)], ['Sex', d.sex && label(d.sex)],
            ['Place', [d.address, d.area, d.city, countryName(d.country)].filter(Boolean).join(', ')], ['Availability', label(d.availability)], ['Last donation', date(d.lastDonationAt)], ['Deferred until', d.deferredUntil && date(d.deferredUntil)],
          ]} /></div></div></Panel>
          <Panel title="Screenings" flush>{d.screenings.length === 0 ? <Empty title="No screenings yet">A person must review eligibility before each donation. Nothing is decided automatically.</Empty> : <ul className="divide-y divide-line">{d.screenings.map((s) => {
            const values = [s.hemoglobin != null && `${t('Hemoglobin')} ${hemoglobin(s.hemoglobin)}`, s.weightKg != null && `${t('Weight')} ${s.weightKg} kg`, s.systolic != null && s.diastolic != null && `${t('Blood pressure')} ${s.systolic}/${s.diastolic}`, s.pulse != null && `${t('Pulse')} ${s.pulse}`, s.temperatureC != null && `${t('Temperature')} ${temperature(s.temperatureC)}`].filter(Boolean).join(', ');
            return <li key={s.id} className="px-6 py-3.5"><div className="flex flex-wrap items-center justify-between gap-2"><Status value={s.decision} text={ELIGIBILITY[s.decision]} /><span className="text-sm text-muted">{dateTime(s.createdAt)}, {s.by}</span></div>{values && <p className="mt-1.5">{values}</p>}{s.notes && <p className="mt-1 text-muted">{s.notes}</p>}{s.deferredUntil && <p className="mt-1 text-sm">{t('Until')} {date(s.deferredUntil)}</p>}</li>;
          })}</ul>}</Panel>
        </div>
        <div className="space-y-5">
          <Panel title="Donations here" flush>{d.donations.length === 0 ? <Empty title="No donations yet" /> : <ul className="divide-y divide-line">{d.donations.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3"><span>{can('lab.view') ? <Link className="link" to={`/app/lab/${x.id}`}>{x.donationNo}</Link> : x.donationNo}<span className="block text-sm text-muted">{date(x.collectedAt)}, {volume(x.volumeMl)}</span></span><Status value={x.testingStatus} /></li>)}</ul>}</Panel>
          <Panel title="Consent" action={can('donors.manage') && !d.hasAccount && <Button size="sm" variant="secondary" onClick={() => setOpen('consent')}>Change</Button>}><ul className="space-y-2">{CONSENT_TYPES.map((c) => <li key={c} className="flex justify-between gap-4"><span>{label(c)}</span><b className="font-medium text-ink">{t(d.consents[c] ? 'Yes' : 'No')}</b></li>)}</ul>{d.hasAccount && <p className="mt-4 text-sm text-muted">{t('The donor manages these choices from their own account.')}</p>}</Panel>
        </div>
      </div>
      {open === 'edit' && <FormDialog title="Edit donor" wide onClose={close} submit="Save changes" done="Donor saved" initial={d} fields={donorFields} onSubmit={(v) => send('PATCH', `/donors/${d.id}`, v)} />}
      {open === 'verify' && <FormDialog title="Verify identity" onClose={close} submit="Mark as verified" done="Donor verified" fields={[{ name: 'ok', type: 'checkbox', required: true, label: 'I checked this person’s identity document.' }]} onSubmit={() => send('POST', `/donors/${d.id}/verification`, { status: 'VERIFIED' })} />}
      {open === 'reject' && <FormDialog title="Reject this profile" danger onClose={close} submit="Reject profile" done="Profile rejected" fields={[]} intro={<p>{t('The donor will be told, and will no longer appear in donor search. You can verify them later.')}</p>} onSubmit={() => send('POST', `/donors/${d.id}/verification`, { status: 'REJECTED' })} />}
      {open === 'consent' && <FormDialog title="Change consent" onClose={close} submit="Save consent" done="Consent saved" initial={d.consents} intro={<Notice>Record only what the donor told you.</Notice>} fields={CONSENT_TYPES.filter((c) => c !== 'DATA_PROCESSING').map((c) => ({ name: c, label: label(c), type: 'checkbox' as const }))} onSubmit={({ SEARCH_LISTING, SHARE_PHONE, SHARE_EMAIL, DONATION_REMINDERS }) => send('PUT', `/donors/${d.id}/consents`, { SEARCH_LISTING, SHARE_PHONE, SHARE_EMAIL, DONATION_REMINDERS })} />}
      {open === 'screen' && <FormDialog title="Record screening" wide onClose={close} submit="Save decision" done="Screening saved" intro={<Notice tone="warn">You make the decision. SoftBloodBridge stores these values but does not judge them.</Notice>}
        onSubmit={(v) => send('POST', `/donors/${d.id}/screenings`, { ...v, hemoglobin: toGdl(v.hemoglobin), temperatureC: toCelsius(v.temperatureC) })}
        fields={[
          { name: 'hemoglobin', label: `${t('Hemoglobin')} (${units().hemoglobinUnit})`, type: 'number' }, { name: 'weightKg', label: `${t('Weight')} (kg)`, type: 'number' }, { name: 'systolic', label: 'Blood pressure, systolic', type: 'number' }, { name: 'diastolic', label: 'Blood pressure, diastolic', type: 'number' }, { name: 'pulse', label: 'Pulse per minute', type: 'number' }, { name: 'temperatureC', label: `${t('Temperature')} (°${units().temperatureUnit})`, type: 'number' },
          { name: 'decision', label: 'Your decision', type: 'select', required: true, options: [{ value: 'CLEARED', label: 'Cleared to donate today' }, { value: 'DEFERRED', label: 'Deferred' }] }, { name: 'deferredUntil', label: 'Deferred until', type: 'date', show: (v) => v.decision === 'DEFERRED' }, { name: 'notes', label: 'Notes', type: 'textarea', hint: 'Needed for a deferral.' },
        ]} />}
    </>
  );
}
