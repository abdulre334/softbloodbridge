import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CONSENT_TYPES } from '../../../shared/domain.ts';
import { FormDialog } from '../../components/form.tsx';
import { BloodBag } from '../../components/BloodBag.tsx';
import { Bloodstream } from '../../components/Bloodstream.tsx';
import { Button, Details, Empty, errorText, Failure, Notice, PageHeader, Panel, Skeleton, Status, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { countryName, date, number, relative, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { donorFields, ELIGIBILITY } from './Donors.tsx';
import { useOrganizations } from './shared.tsx';

interface Data {
  donorNo: string; fullName: string; phone: string | null; email: string | null; area: string | null; city: string; country: string; bloodGroup: string | null; groupConfirmed: boolean; availability: string; verificationStatus: string; eligibilityStatus: string; deferredUntil: string | null; lastDonationAt: string | null; consents: Record<string, boolean>;
  donations: { id: string; donationNo: string; collectedAt: string; volumeMl: number; organization: string; city: string }[]; contactRequests: { id: string; message: string; status: string; createdAt: string; organization: string; city: string; phone: string | null }[]; organizations: { id: string; name: string; city: string }[];
}
const CHOICES = CONSENT_TYPES.filter((c) => c !== 'DATA_PROCESSING');
export default function DonorHome() {
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState<'edit' | 'privacy' | 'join' | null>(null);
  const banks = useOrganizations('BLOOD_BANK,HOSPITAL,NGO');
  const q = useQuery({ queryKey: ['my-donor'], queryFn: () => get<Data>('/me/donor') });
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const run = async (job: () => Promise<unknown>, done: string) => { try { await job(); toast(done); } catch (e) { toast(errorText(e), 'bad'); } await client.invalidateQueries(); };
  const available = d.availability === 'AVAILABLE';
  const waiting = d.contactRequests.filter((r) => r.status === 'PENDING');
  const others = d.contactRequests.filter((r) => r.status !== 'PENDING');
  return (
    <>
      <PageHeader title={`${t('Hello')}, ${d.fullName.split(' ')[0]}`} description={<span className="flex flex-wrap items-center gap-2">{d.donorNo}<Status value={d.verificationStatus} /></span>} actions={<><Button variant={available ? 'secondary' : 'primary'} onClick={() => run(() => send('PATCH', '/me/donor', { ...d, availability: available ? 'UNAVAILABLE' : 'AVAILABLE' }), available ? 'You are set as unavailable' : 'You are set as available')}>{available ? 'Set me as unavailable' : 'Set me as available'}</Button><Button variant="secondary" onClick={() => setOpen('edit')}>Edit profile</Button></>} />
      {waiting.length > 0 && <section className="mb-6 space-y-3" aria-label={t('Contact requests')}>{waiting.map((r) => <div key={r.id} className="deep rounded-[26px] bg-red! p-6"><p className="text-[20px] font-semibold">{r.organization}, {r.city}</p><p className="mt-1">{r.message}</p><p className="mt-1 text-white/80">{t('If you accept, they can open your donor record and contact details.')}</p><div className="mt-4 flex flex-wrap gap-2"><Button className="bg-white! text-[#ba2338]!" onClick={() => run(() => send('POST', `/me/donor/contact-requests/${r.id}`, { accept: true }), 'Your details were shared')}>Accept</Button><Button variant="onNavy" onClick={() => run(() => send('POST', `/me/donor/contact-requests/${r.id}`, { accept: false }), 'Request declined')}>Decline</Button></div></div>)}</section>}
      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <section className="deep relative isolate overflow-hidden rounded-[26px] p-6 sm:p-9" style={{ '--glass': 'rgb(255 255 255 / 0.18)', '--bag-hole': '#0a1626', '--control': '#8296ad' } as React.CSSProperties}>
            <Bloodstream className="-z-10" /><div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0a1626_30%,transparent)] rtl:bg-[linear-gradient(-90deg,#0a1626_30%,transparent)]" aria-hidden />
            <div className="flex flex-wrap items-center gap-x-10 gap-y-6"><BloodBag group={d.bloodGroup ?? '?'} level={d.bloodGroup ? 0.88 : 0.1} className="w-32 sm:w-40" />
              <div className="min-w-56 flex-1"><p className="figure text-[clamp(2.4rem,5vw,3.8rem)] leading-none">{number(d.donations.length)}</p><p className="mt-1 text-[18px] text-white/80">{t(d.donations.length === 1 ? 'donation so far' : 'donations so far')}</p>
                <dl className="mt-6 flex flex-wrap gap-x-9 gap-y-3"><div><dt className="text-[14px] text-white/65">{t('Last donation')}</dt><dd className="text-[17px] font-semibold">{d.lastDonationAt ? relative(d.lastDonationAt) : '–'}</dd></div><div><dt className="text-[14px] text-white/65">{t('Blood group')}</dt><dd className="text-[17px] font-semibold">{t(!d.bloodGroup ? 'Not known yet' : d.groupConfirmed ? 'Laboratory confirmed' : 'Not confirmed yet')}</dd></div></dl></div></div>
          </section>
          <Panel><Details items={[['Availability', <Status value={d.availability} />], ['Last screening', t(ELIGIBILITY[d.eligibilityStatus]!)], ...(d.deferredUntil ? [['Deferred until', date(d.deferredUntil)] as [string, React.ReactNode]] : []), ['Phone', <span dir="ltr">{d.phone}</span>], ['Place', [d.area, d.city, countryName(d.country)].filter(Boolean).join(', ')]]} /></Panel>
          <Panel title="My donations" flush>{d.donations.length === 0 ? <Empty title="No donations yet">After your first donation, it appears here.</Empty> : <ul className="divide-y divide-line">{d.donations.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5"><span><span className="font-medium text-ink">{x.organization}</span><span className="block text-sm text-muted">{x.city}, {x.donationNo}</span></span><span className="text-end">{date(x.collectedAt)}<span className="block text-sm text-muted">{volume(x.volumeMl)}</span></span></li>)}</ul>}</Panel>
          {others.length > 0 && <Panel title="Earlier contact requests" flush><ul className="divide-y divide-line">{others.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3"><span>{r.organization}<span className="block text-sm text-muted">{relative(r.createdAt)}</span></span><Status value={r.status} /></li>)}</ul></Panel>}
        </div>
        <div className="space-y-5">
          <Panel title="My privacy choices" action={<Button size="sm" variant="secondary" onClick={() => setOpen('privacy')}>Change</Button>}><ul className="space-y-2">{CHOICES.map((c) => <li key={c} className="flex justify-between gap-4"><span>{label(c)}</span><b className="font-medium text-ink">{t(d.consents[c] ? 'Yes' : 'No')}</b></li>)}</ul></Panel>
          <Panel title="Who can open my record" action={<Button size="sm" variant="secondary" onClick={() => setOpen('join')}>Add</Button>}>{d.organizations.length ? <ul className="space-y-2">{d.organizations.map((o) => <li key={o.id} className="text-ink">{o.name}, {o.city}</li>)}</ul> : <p className="text-muted">{t('No organization yet')}</p>}</Panel>
          <Notice>Staff check your eligibility in person before every donation.</Notice>
        </div>
      </div>
      {open === 'edit' && <FormDialog title="Edit profile" wide onClose={() => setOpen(null)} submit="Save profile" done="Profile saved" initial={d} fields={donorFields} onSubmit={(v) => send('PATCH', '/me/donor', v)} />}
      {open === 'privacy' && <FormDialog title="My privacy choices" onClose={() => setOpen(null)} submit="Save choices" done="Choices saved" initial={d.consents} fields={CHOICES.map((c) => ({ name: c, label: label(c), type: 'checkbox' as const }))} onSubmit={(v) => send('PUT', '/me/donor/consents', Object.fromEntries(CHOICES.map((c) => [c, Boolean(v[c])])))} />}
      {open === 'join' && <FormDialog title="Share my record" onClose={() => setOpen(null)} submit="Share record" done="Record shared" intro={<p>{t('Staff of this organization can open your profile and contact you.')}</p>} fields={[{ name: 'organizationId', label: 'Organization', type: 'select', options: banks, required: true, full: true }]} onSubmit={(v) => send('POST', '/me/donor/organizations', v)} />}
    </>
  );
}
