import { useQuery } from '@tanstack/react-query';
import { Building2, HeartHandshake, UserRound } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ORG_TYPES } from '../../../shared/domain.ts';
import { Form, options, type FieldDef, type Values } from '../../components/form.tsx';
import { Empty, PageHeader } from '../../components/ui.tsx';
import { ApiError, getPage, send } from '../../lib/api.ts';
import { countryName } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useSession } from '../../lib/session.tsx';
import { AuthPage } from '../../layouts/PublicLayout.tsx';

export const accountFields: FieldDef[] = [
  { name: 'fullName', label: 'Full name', required: true, full: true, autoComplete: 'name' }, { name: 'email', label: 'Email', type: 'email', required: true, autoComplete: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel', required: true, placeholder: '+92 300 1234567', autoComplete: 'tel' },
  { name: 'password', label: 'Password', type: 'password', required: true, full: true, hint: 'At least 10 characters, with a letter and a number.', autoComplete: 'new-password' },
];
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export default function Register() {
  const { user, config } = useSession();
  const as = useSearchParams()[0].get('as');
  if (user) return <Navigate to="/app" replace />;
  if (as === 'organization' ? !config.allowOrganizationRegistration : !config.allowRegistration && as) return <AuthPage><Empty title="Registration is closed">Contact the administrator of this program if you need an account.</Empty></AuthPage>;
  if (as === 'donor') return <Donor />;
  if (as === 'patient') return <Patient />;
  if (as === 'organization') return <Organization />;
  return (
    <AuthPage>
      <PageHeader title="Create an account" description="Which of these describes you?" />
      <ul className="space-y-3">{([[HeartHandshake, 'donor', 'Donor', 'I want to give blood and follow my donations.'], [UserRound, 'patient', 'Patient', 'I need blood, or I am helping someone who does.'], [Building2, 'organization', 'Organization', 'I run a hospital, blood bank, laboratory or NGO.']] as const).map(([Icon, value, title, text]) => (
        <li key={value}><Link to={`/register?as=${value}`} className="flex items-center gap-5 rounded-[22px] bg-sunken p-6 shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_2px_var(--ink)]"><Icon size={26} className="shrink-0 text-red-ink" aria-hidden /><span><span className="block text-[20px] font-semibold text-ink">{t(title)}</span><span className="text-muted">{t(text)}</span></span></Link></li>
      ))}</ul>
      <p className="mt-6 text-muted">{t('Hospital or blood bank staff: ask your administrator for a one-time code.')}</p>
    </AuthPage>
  );
}
function Frame({ title, text, fields, submit, initial }: { title: string; text: string; fields: FieldDef[]; initial?: Values; submit: (v: Values) => Promise<unknown> }) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  return (
    <AuthPage>
      <PageHeader title={title} description={text} back={{ to: '/register', label: 'Choose another account type' }} />
      <div><Form fields={fields} initial={initial} submit="Create account" onSubmit={async (v) => { await submit(v); await refresh(); navigate('/app', { replace: true }); }} /></div>
      <p className="mt-5"><Link to="/privacy" className="link">{t('How your data is used')}</Link></p>
    </AuthPage>
  );
}
function Donor() {
  const places = useQuery({ queryKey: ['donor-places'], queryFn: () => getPage<{ id: string; name: string; city: string; country: string }>('/public/organizations?type=BLOOD_BANK&pageSize=100') });
  return <Frame title="Create a donor profile" text="Registering does not decide whether you can donate. Staff review that in person." initial={{ consentSearch: false, consentPhone: false, consentEmail: false, consentReminders: false }} submit={(v) => send('POST', '/auth/register/donor', v)} fields={[
    ...accountFields, { name: 'about', label: 'About you', type: 'heading' },
    { name: 'dateOfBirth', label: 'Date of birth', type: 'date', required: true }, { name: 'sex', label: 'Sex', type: 'select', options: options(['FEMALE', 'MALE', 'OTHER']), required: true },
    { name: 'country', label: 'Country', type: 'country', required: true }, { name: 'city', label: 'City', required: true }, { name: 'area', label: 'Area' }, { name: 'bloodGroup', label: 'Blood group', type: 'group', placeholder: 'I do not know' },
    { name: 'organizationId', label: 'Blood bank near you', type: 'select', full: true, options: (places.data?.data ?? []).map((o) => ({ value: o.id, label: `${o.name}, ${o.city}, ${countryName(o.country)}` })), hint: 'This blood bank can open your full donor record.' },
    { name: 'choices', label: 'What you agree to', type: 'heading' }, { name: 'consentData', label: 'SoftBloodBridge may store and process my donor record. (needed)', type: 'checkbox', required: true },
    { name: 'consentSearch', label: 'Verified organizations may find me in donor search.', type: 'checkbox', hint: 'They see your first name, blood group and city.' },
    { name: 'consentPhone', label: 'Show my phone number in search results.', type: 'checkbox', show: (v) => v.consentSearch }, { name: 'consentEmail', label: 'Show my email in search results.', type: 'checkbox', show: (v) => v.consentSearch },
    { name: 'consentReminders', label: 'Remind me when I may be able to donate again.', type: 'checkbox' },
  ]} />;
}
const Patient = () => <Frame title="Create a patient account" text="Send blood requests to a hospital or blood bank and follow their progress." submit={(v) => send('POST', '/auth/register/patient', v)} fields={accountFields} />;

export const orgFields: FieldDef[] = [
  { name: 'name', label: 'Organization name', required: true, full: true }, { name: 'registrationNo', label: 'Official registration number' }, { name: 'phone', label: 'Public phone', type: 'tel' }, { name: 'email', label: 'Public email', type: 'email' }, { name: 'website', label: 'Website', type: 'url', placeholder: 'https://' },
  { name: 'country', label: 'Country', type: 'country', required: true }, { name: 'city', label: 'City', required: true }, { name: 'address', label: 'Address', full: true },
];
function Organization() {
  const admin = accountFields.map((f) => ({ ...f, name: `admin.${f.name}` }));
  return <Frame title="Register an organization" text="An administrator checks each registration before the workspace opens." submit={async (v) => {
    const organization: Values = {}; const adminValues: Values = {};
    for (const [k, value] of Object.entries(v)) if (k.startsWith('admin.')) adminValues[k.slice(6)] = value; else organization[k] = value;
    try { await send('POST', '/auth/register/organization', { organization, admin: adminValues, timezone: browserZone() }); } catch (e) {
      if (e instanceof ApiError) e.fields = Object.fromEntries(Object.entries(e.fields).map(([k, m]) => [k.replace('organization.', ''), m]));
      throw e;
    }
  }} fields={[{ name: 'type', label: 'Type', type: 'select', options: options(ORG_TYPES), required: true, full: true }, ...orgFields, { name: 'person', label: 'Your administrator account', type: 'heading' }, ...admin]} />;
}
