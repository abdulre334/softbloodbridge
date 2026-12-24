import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { COMPONENTS, DATE_FORMATS, LANGUAGES, TEST_TYPES } from '../../../shared/domain.ts';
import { Form, FormDialog, type FieldDef, type Values } from '../../components/form.tsx';
import { Button, Empty, errorText, Failure, PageHeader, Panel, Skeleton, Status, Tabs, useTab, useToast } from '../../components/ui.tsx';
import { OrgLogo } from '../../components/OrgLogo.tsx';
import { ApiError, get, send } from '../../lib/api.ts';
import { label, t } from '../../lib/i18n.ts';
import { useSession, type OrgSettings } from '../../lib/session.tsx';
import { orgFields } from '../auth/Register.tsx';

interface Data extends Values { id: string; type: string; logoFileId: string | null; settings: OrgSettings; hospital: Values | null; bloodBank: Values | null }
export const zoneOptions = () => Intl.supportedValuesOf('timeZone').concat('UTC').map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
export const dateFormatOptions = DATE_FORMATS.map((f) => ({ value: f, label: ({ 'd MMM yyyy': '31 Jan 2026', 'dd/MM/yyyy': '31/01/2026', 'MM/dd/yyyy': '01/31/2026', 'yyyy-MM-dd': '2026-01-31' })[f] }));
export const languageOptions = Object.entries(LANGUAGES).map(([value, l]) => ({ value, label: l }));

export default function Organization() {
  const tab = useTab('profile');
  const { refresh } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const q = useQuery({ queryKey: ['organization'], queryFn: () => get<Data>('/organization') });
  if (q.isPending) return <Skeleton rows={8} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const o = q.data;
  const saved = async () => { toast('Changes saved'); await Promise.all([client.invalidateQueries({ queryKey: ['organization'] }), refresh()]); };
  const profile: FieldDef[] = [
    ...orgFields, { name: 'description', label: 'Short description', type: 'textarea' }, { name: 'latitude', label: 'Latitude', type: 'number', hint: 'For the map that donors and patients see.' }, { name: 'longitude', label: 'Longitude', type: 'number' },
    ...(o.type === 'HOSPITAL' ? [{ name: 'bedCount', label: 'Number of beds', type: 'number' as const, min: 0 }, { name: 'emergencyDepartment', label: 'We have an emergency department.', type: 'checkbox' as const }] : []),
    ...(o.type === 'BLOOD_BANK' ? [{ name: 'licenseNo', label: 'Blood bank license number' }, { name: 'openingHours', label: 'Opening hours' }, { name: 'acceptsWalkIns', label: 'Donors can come without an appointment.', type: 'checkbox' as const }] : []),
    { name: 'h', label: 'Public website', type: 'heading' }, { name: 'publicListing', label: 'Show our organization to donors and patients.', type: 'checkbox' }, { name: 'publicStock', label: 'Publish which blood groups we have in stock.', type: 'checkbox', hint: 'Visitors see a rough level, not exact numbers. Totals on the home page include your units.' },
  ];
  const s = o.settings;
  const settings: FieldDef[] = [
    { name: 'h1', label: 'Region and language', type: 'heading' }, { name: 'timezone', label: 'Time zone', type: 'select', options: zoneOptions(), required: true }, { name: 'language', label: 'Default language', type: 'select', options: languageOptions, required: true }, { name: 'dateFormat', label: 'Date format', type: 'select', options: dateFormatOptions, required: true }, { name: 'volumeUnit', label: 'Volume', type: 'select', options: [{ value: 'mL', label: 'Millilitres (mL)' }, { value: 'fl oz', label: 'US fluid ounces' }], required: true }, { name: 'temperatureUnit', label: 'Temperature', type: 'select', options: [{ value: 'C', label: 'Celsius' }, { value: 'F', label: 'Fahrenheit' }], required: true }, { name: 'hemoglobinUnit', label: 'Hemoglobin', type: 'select', options: [{ value: 'g/dL', label: 'g/dL' }, { value: 'g/L', label: 'g/L' }], required: true },
    { name: 'h2', label: 'Stock', type: 'heading' }, { name: 'lowStockThreshold', label: 'Alert when fewer units than', type: 'number', min: 0, step: 1, required: true, hint: 'Per blood group and component.' }, { name: 'expiryWarningDays', label: 'Warn before expiry (days)', type: 'number', min: 1, step: 1, required: true }, { name: 'reservationHours', label: 'Reservations end after (hours)', type: 'number', min: 1, step: 1, required: true }, { name: 'donationIntervalDays', label: 'Days between donations', type: 'number', min: 0, step: 1, required: true },
    { name: 'h3', label: 'Shelf life in days', type: 'heading' }, ...COMPONENTS.map((c) => ({ name: `life-${c}`, label: label(c), type: 'number' as const, min: 1, step: 1, required: true })),
    { name: 'h4', label: 'Required laboratory tests', type: 'heading' }, ...TEST_TYPES.map((x) => ({ name: `test-${x}`, label: label(x), type: 'checkbox' as const, ...(x === 'ABO_RH' && { hint: 'Always required.' }) })),
    { name: 'h5', label: 'Safety checks', type: 'heading' }, { name: 'requireSecondVerifier', label: 'A second technician must verify each result.', type: 'checkbox' }, { name: 'requireCrossmatch', label: 'Red cells and whole blood need a compatible crossmatch before issue.', type: 'checkbox' },
  ];
  return (
    <>
      <PageHeader title="Profile and settings" />
      <Tabs tabs={[{ value: 'profile', label: 'Profile' }, { value: 'departments', label: 'Departments' }, { value: 'settings', label: 'Settings' }]} />
      {tab === 'profile' && <div className="max-w-3xl space-y-6"><Logo id={o.logoFileId} onSaved={saved} /><Panel><Form fields={profile} submit="Save profile" initial={{ ...o, ...o.hospital, ...o.bloodBank }} onSubmit={async (v) => { await send('PATCH', '/organization', v); await saved(); }} /></Panel></div>}
      {tab === 'departments' && <Departments />}
      {tab === 'settings' && <div className="max-w-3xl"><Panel><Form fields={settings} submit="Save settings" initial={{ ...s, ...Object.fromEntries(COMPONENTS.map((c) => [`life-${c}`, s.shelfLifeDays[c]])), ...Object.fromEntries(TEST_TYPES.map((x) => [`test-${x}`, s.requiredTests.includes(x)])) }} onSubmit={async (v) => {
        await send('PATCH', '/organization/settings', { ...v, requiredTests: TEST_TYPES.filter((x) => x === 'ABO_RH' || v[`test-${x}`]), shelfLifeDays: Object.fromEntries(COMPONENTS.map((c) => [c, v[`life-${c}`]])) });
        await saved();
      }} /></Panel></div>}
    </>
  );
}
function Logo({ id, onSaved }: { id: string | null; onSaved: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const upload = async (file?: File) => { if (!file) return; setBusy(true); try { if (file.size > 1_048_576) throw new ApiError(400, 'BAD_REQUEST', 'Upload a PNG, JPEG or WebP image up to 1 MB.'); const bytes = new Uint8Array(await file.arrayBuffer()); let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); await send('PUT', '/organization/logo', { base64: btoa(text) }); await onSaved(); } catch (e) { toast(errorText(e), 'bad'); } finally { setBusy(false); if (input.current) input.current.value = ''; } };
  return <Panel title="Logo"><div className="flex flex-wrap items-center gap-5">{id ? <OrgLogo id={id} alt={t('Current logo')} className="size-16 rounded border border-line object-contain" /> : <span className="grid size-16 place-items-center rounded border border-dashed border-control text-sm text-muted">{t('None')}</span>}<div><input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="logo" tabIndex={-1} aria-label={t('Logo file')} onChange={(e) => upload(e.target.files?.[0])} /><Button variant="secondary" busy={busy} onClick={() => input.current?.click()}>{id ? 'Replace logo' : 'Upload logo'}</Button><p className="mt-1 text-sm text-muted">{t('PNG, JPEG or WebP, up to 1 MB.')}</p></div></div></Panel>;
}
interface Department { id: string; name: string; phone: string | null; active: boolean }
function Departments() {
  const [edit, setEdit] = useState<Department | 'new' | null>(null);
  const q = useQuery({ queryKey: ['departments'], queryFn: () => get<Department[]>('/organization/departments') });
  return (
    <div className="max-w-3xl">
      <Panel title="Departments" flush action={<Button size="sm" icon={Plus} onClick={() => setEdit('new')}>Add department</Button>}>{q.isPending ? <Skeleton /> : q.isError ? <Failure error={q.error} /> : q.data.length === 0 ? <Empty title="No departments yet">Add wards or units that request and store blood.</Empty> : <ul className="divide-y divide-line">{q.data.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-4 px-6 py-3"><span className="grow"><span className="font-medium text-ink">{d.name}</span>{d.phone && <span className="block text-sm text-muted" dir="ltr">{d.phone}</span>}</span><Status value={d.active ? 'ACTIVE' : 'CANCELLED'} text={d.active ? 'Active' : 'Closed'} /><Button size="sm" variant="ghost" onClick={() => setEdit(d)}>Edit</Button></li>)}</ul>}</Panel>
      {edit && <FormDialog title={edit === 'new' ? 'Add department' : 'Edit department'} onClose={() => setEdit(null)} submit="Save department" done="Department saved" initial={edit === 'new' ? { active: true } : edit} fields={[{ name: 'name', label: 'Name', required: true, full: true }, { name: 'phone', label: 'Phone', type: 'tel', full: true }, { name: 'active', label: 'This department is active.', type: 'checkbox' }]} onSubmit={(v) => (edit === 'new' ? send('POST', '/organization/departments', v) : send('PATCH', `/organization/departments/${edit.id}`, v))} />}
    </div>
  );
}
