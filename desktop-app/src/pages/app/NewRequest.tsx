import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PRIORITIES } from '../../../shared/domain.ts';
import { Form, options, type FieldDef } from '../../components/form.tsx';
import { Button, IconButton, Notice, PageHeader, useToast } from '../../components/ui.tsx';
import { get, getPage, send } from '../../lib/api.ts';
import { isoToZoned, zonedToIso } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';
import { componentOptions, groupOptions, useDepartments, useOrganizations } from './shared.tsx';

interface Line { bloodGroup: string; component: string; quantity: number | string }
interface Patient { id: string; reference: string; fullName: string; bloodGroup: string | null }
const blank: Line = { bloodGroup: '', component: 'RED_CELLS', quantity: 1 };

function Lines({ value, set }: { value: Line[]; set: (v: Line[]) => void }) {
  const update = (i: number, part: Partial<Line>) => set(value.map((l, n) => (n === i ? { ...l, ...part } : l)));
  return (
    <fieldset><legend className="mb-1 text-[14.5px] font-medium text-ink">{t('Blood needed')}</legend>
      <div className="space-y-2">{value.map((l, i) => (
        <div key={i} className="grid grid-cols-[5.5rem_1fr_5rem_2.5rem] gap-2">
          <select aria-label={t('Blood group')} required value={l.bloodGroup} onChange={(e) => update(i, { bloodGroup: e.target.value })} className="control ps-3"><option value="">{t('Group')}</option>{groupOptions.map((g) => <option key={g.value}>{g.value}</option>)}</select>
          <select aria-label={t('Component')} required value={l.component} onChange={(e) => update(i, { component: e.target.value })} className="control">{componentOptions().map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
          <input aria-label={t('Units')} type="number" required min={1} max={100} value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} className="control" />
          <IconButton icon={Trash2} label="Remove line" disabled={value.length === 1} onClick={() => set(value.filter((_, n) => n !== i))} />
        </div>
      ))}</div>
      {value.length < 8 && <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => set([...value, { ...blank }])}>Add another component</Button>}
    </fieldset>
  );
}

export default function NewRequest() {
  const user = useUser();
  const can = useCan();
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const patientId = useSearchParams()[0].get('patient');
  const self = user.role === 'PATIENT';
  const org = user.organization;
  const patients = useQuery({ queryKey: ['patients-picker'], enabled: Boolean(org) && can('patients.view'), queryFn: () => getPage<Patient>('/patients?pageSize=100') });
  const chosen = useQuery({ queryKey: ['patient', patientId], enabled: Boolean(patientId) && can('patients.view'), queryFn: () => get<Patient>(`/patients/${patientId}`) });
  const departments = useDepartments(Boolean(org));
  const suppliers = useOrganizations('BLOOD_BANK,HOSPITAL', org?.type === 'HOSPITAL' ? undefined : org?.id);
  if (!self && !org) return <Navigate to="/app" replace />;
  if (patientId && chosen.isPending && can('patients.view')) return null;
  const list = new Map([...(patients.data?.data ?? []), ...(chosen.data ? [chosen.data] : [])].map((p) => [p.id, p]));

  const shared: FieldDef[] = [
    { name: 'items', label: 'Blood needed', type: 'custom', render: (v, set) => <Lines value={v} set={set} /> },
    { name: 'priority', label: 'Priority', type: 'select', options: options(PRIORITIES), required: true }, { name: 'requiredBy', label: 'Needed by', type: 'datetime-local', required: true },
  ];
  const contact: FieldDef[] = [
    { name: 'h2', label: 'Place and contact', type: 'heading' }, { name: 'country', label: 'Country', type: 'country', required: true }, { name: 'city', label: 'City', required: true }, { name: 'location', label: 'Building, floor or ward', full: true }, { name: 'contactName', label: 'Contact person', required: true }, { name: 'contactPhone', label: 'Contact phone', type: 'tel', required: true }, { name: 'notes', label: 'Notes', type: 'textarea' },
  ];
  const fields: FieldDef[] = self ? [
    { name: 'organizationId', label: 'Send to', type: 'select', required: true, full: true, options: suppliers, hint: 'This organization checks your request before acting on it.' }, { name: 'hospitalName', label: 'Hospital where the patient is treated', required: true, full: true }, { name: 'patientReference', label: 'Hospital file number', full: true }, ...shared, ...contact,
  ] : [
    ...shared, { name: 'fulfillerOrgId', label: 'Supplier', type: 'select', full: true, options: suppliers, placeholder: 'Open to every blood bank', hint: 'Choose your own organization to use your own stock.' }, { name: 'h1', label: 'Patient', type: 'heading' },
    ...(can('patients.view') ? [{ name: 'patientId', label: 'Patient record', type: 'select' as const, options: [...list.values()].map((p) => ({ value: p.id, label: `${p.reference}, ${p.fullName}` })), hint: 'The name is never sent to the supplier.' }] : []),
    { name: 'patientReference', label: 'Patient reference', required: true, show: (v) => !v.patientId, hint: 'A file number, not a name.' }, ...(departments.length ? [{ name: 'departmentId', label: 'Department', type: 'select' as const, options: departments }] : []), ...contact,
    ...(can('requests.review') ? [{ name: 'publicVisible', label: 'Show on the emergency page for donors and patients (hospital, blood group and organization phone only).', type: 'checkbox' as const, show: (v: any) => v.priority === 'EMERGENCY' }] : []),
  ];
  const patient = chosen.data;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New blood request" back={{ to: self ? '/app/my-requests' : '/app/requests', label: self ? 'My requests' : 'Requests' }} />
      <div className="panel p-5 sm:p-7">
        <Form fields={fields} submit="Send request" onCancel={() => navigate(-1)}
          intro={self ? <Notice tone="warn">In a life-threatening emergency, call your local emergency number or the hospital first.</Notice> : !can('requests.review') ? <Notice>A reviewer in your organization verifies this request before it is sent out.</Notice> : undefined}
          initial={{ items: [{ ...blank, bloodGroup: patient?.bloodGroup ?? '' }], priority: 'ROUTINE', requiredBy: isoToZoned(new Date(Date.now() + 86400_000)), country: org?.country ?? '', city: org?.city ?? '', contactName: user.fullName, contactPhone: user.phone ?? '', patientId: patientId ?? '' }}
          onSubmit={async (v) => {
            const body = { ...v, requiredBy: zonedToIso(v.requiredBy), ...(!self && v.patientId && { patientReference: list.get(v.patientId)?.reference }), publicVisible: v.priority === 'EMERGENCY' && Boolean(v.publicVisible) };
            const created = await send<{ id: string; requestNo: string }>('POST', self ? '/me/requests' : '/requests', body);
            toast(`${t('Request sent:')} ${created.requestNo}`);
            await client.invalidateQueries();
            navigate(`${self ? '/app/my-requests' : '/app/requests'}/${created.id}`, { replace: true });
          }} />
      </div>
    </div>
  );
}
