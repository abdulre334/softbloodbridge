import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options, type FieldDef } from '../../components/form.tsx';
import { Button, ButtonLink, Details, Dialog, Failure, GroupTag, PageHeader, Skeleton, Status } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { date } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { groupOptions } from './shared.tsx';

interface Patient { id: string; reference: string; fullName: string; dateOfBirth: string | null; sex: string | null; bloodGroup: string | null; phone: string | null; notes: string | null }
const fields: FieldDef[] = [
  { name: 'reference', label: 'File number', required: true }, { name: 'fullName', label: 'Full name', required: true }, { name: 'dateOfBirth', label: 'Date of birth', type: 'date' }, { name: 'sex', label: 'Sex', type: 'select', options: options(['FEMALE', 'MALE', 'OTHER']) }, { name: 'bloodGroup', label: 'Blood group', type: 'group', placeholder: 'Unknown' }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'notes', label: 'Notes', type: 'textarea' },
];
export default function Patients() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<Patient | 'new' | null>(null);
  const openId = params.get('open');
  const show = (id: string | null) => setParams((old) => { const n = new URLSearchParams(old); if (id) n.set('open', id); else n.delete('open'); return n; });
  return (
    <>
      <PageHeader title="Patients" description="Only your organization can see these records. Each time one is opened, the audit log records it." actions={can('patients.manage') && <Button icon={Plus} onClick={() => setForm('new')}>Add patient</Button>} />
      <DataTable<Patient> endpoint="/patients" search="Search name, file number or phone" rowLink={(p) => `/app/patients?open=${p.id}`} filters={[{ name: 'bloodGroup', label: 'Any group', options: groupOptions }]} empty={{ title: 'No patients yet' }}
        columns={[{ header: 'File number', sort: 'reference', cell: (p) => <button type="button" className="link font-medium" onClick={() => show(p.id)}>{p.reference}</button> }, { header: 'Name', sort: 'name', cell: (p) => p.fullName }, { header: 'Group', sort: 'group', cell: (p) => <GroupTag group={p.bloodGroup} /> }, { header: 'Date of birth', sort: 'born', cell: (p) => date(p.dateOfBirth), hide: 'md' }, { header: 'Phone', cell: (p) => <span dir="ltr">{p.phone ?? '–'}</span>, hide: 'md' }]} />
      {openId && !form && <PatientDialog id={openId} onClose={() => show(null)} onEdit={setForm} />}
      {form && <FormDialog title={form === 'new' ? 'Add patient' : 'Edit patient'} wide onClose={() => setForm(null)} submit="Save patient" done="Patient saved" initial={form === 'new' ? {} : form} fields={fields} onSubmit={(v) => (form === 'new' ? send('POST', '/patients', v) : send('PATCH', `/patients/${form.id}`, v))} />}
    </>
  );
}
function PatientDialog({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (p: Patient) => void }) {
  const can = useCan();
  const q = useQuery({ queryKey: ['patient', id], queryFn: () => get<Patient & { requests: { id: string; requestNo: string; status: string; priority: string; createdAt: string }[] }>(`/patients/${id}`) });
  return (
    <Dialog title={q.data?.fullName ?? 'Patient'} onClose={onClose} wide>
      {q.isPending ? <Skeleton /> : q.isError ? <Failure error={q.error} /> : <>
        <Details items={[['File number', q.data.reference], ['Blood group', <GroupTag group={q.data.bloodGroup} />], ['Date of birth', date(q.data.dateOfBirth)], ['Sex', q.data.sex && label(q.data.sex)], ['Phone', q.data.phone && <span dir="ltr">{q.data.phone}</span>], ['Notes', q.data.notes]]} />
        <h3 className="mt-7 mb-2 text-base">{t('Blood requests')}</h3>{q.data.requests.length === 0 ? <p className="text-muted">{t('No requests yet')}</p> : <ul className="panel divide-y divide-line">{q.data.requests.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"><span><Link className="link" to={`/app/requests/${r.id}`}>{r.requestNo}</Link> <span className="text-sm text-muted">{date(r.createdAt)}</span></span><Status value={r.status} /></li>)}</ul>}
        <div className="mt-6 flex justify-end gap-2">{can('patients.manage') && <Button variant="secondary" onClick={() => onEdit(q.data)}>Edit</Button>}{can('requests.create') && <ButtonLink to={`/app/requests/new?patient=${id}`}>Request blood</ButtonLink>}</div></>}
    </Dialog>
  );
}
