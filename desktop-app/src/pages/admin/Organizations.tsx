import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ORG_TYPES } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, Details, PageHeader, Status } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { countryName, date, number } from '../../lib/format.ts';
import { label } from '../../lib/i18n.ts';
import { CodeDialog } from '../app/shared.tsx';

interface Row { id: string; name: string; type: string; status: string; registrationNo: string | null; address: string | null; city: string; country: string; phone: string | null; email: string | null; website: string | null; createdAt: string; staff: number }
export default function Organizations() {
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(params.has('new'));
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [action, setAction] = useState<{ row: Row; to: 'ACTIVE' | 'SUSPENDED' } | null>(null);
  return (
    <>
      <PageHeader title="Organizations" description="Check that a registration is genuine before you approve it." actions={<Button icon={Plus} onClick={() => setAdding(true)}>Add organization</Button>} />
      <DataTable<Row> endpoint="/platform/organizations" search="Search name, city or registration number" filters={[{ name: 'type', label: 'Any type', options: options(ORG_TYPES) }, { name: 'status', label: 'Any status', options: options(['PENDING', 'ACTIVE', 'SUSPENDED']) }]} empty={{ title: 'No organizations yet' }} columns={[
        { header: 'Organization', sort: 'name', cell: (o) => <><span className="block font-medium text-ink">{o.name}</span><span className="text-sm text-muted">{label(o.type)}, {o.city}, {countryName(o.country)}</span></> }, { header: 'Registration', cell: (o) => o.registrationNo ?? '–', hide: 'lg' }, { header: 'Accounts', sort: 'staff', cell: (o) => number(o.staff), end: true, hide: 'md' }, { header: 'Since', sort: 'since', cell: (o) => date(o.createdAt), hide: 'md' }, { header: 'Status', sort: 'status', cell: (o) => <Status value={o.status} /> },
        { header: 'Action', end: true, cell: (o) => (o.status === 'ACTIVE' ? <Button size="sm" variant="ghost" onClick={() => setAction({ row: o, to: 'SUSPENDED' })}>Suspend</Button> : <Button size="sm" onClick={() => setAction({ row: o, to: 'ACTIVE' })}>{o.status === 'PENDING' ? 'Review' : 'Restore'}</Button>) },
      ]} />
      {adding && <FormDialog title="Add organization" wide onClose={() => setAdding(false)} submit="Add organization" onSubmit={async (v) => setCode(await send('POST', '/platform/organizations', v))} fields={[{ name: 'type', label: 'Type', type: 'select', options: options(ORG_TYPES), required: true }, { name: 'name', label: 'Name', required: true }, { name: 'country', label: 'Country', type: 'country', required: true }, { name: 'city', label: 'City', required: true }, { name: 'address', label: 'Address', full: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'registrationNo', label: 'Registration number' }, { name: 'adminEmail', label: 'Email of its first administrator', type: 'email', required: true, full: true, hint: 'It must differ from your own. You get a one-time code to hand over.' }]} />}
      {code && <CodeDialog {...code} title="Organization added" note={'Give this code to its administrator. On the login page they choose "I have a code" and create their own password.'} onClose={() => setCode(null)} />}
      {action && <FormDialog title={action.to === 'ACTIVE' ? 'Approve organization' : 'Suspend organization'} danger={action.to === 'SUSPENDED'} onClose={() => setAction(null)} submit={action.to === 'ACTIVE' ? 'Approve' : 'Suspend'} done={action.to === 'ACTIVE' ? 'Organization approved' : 'Organization suspended'} onSubmit={() => send('POST', `/platform/organizations/${action.row.id}/status`, { status: action.to })}
        intro={<Details items={[['Name', action.row.name], ['Registration number', action.row.registrationNo], ['Address', [action.row.address, action.row.city, countryName(action.row.country)].filter(Boolean).join(', ')], ['Phone', action.row.phone], ['Email', action.row.email], ['Website', action.row.website]]} />}
        fields={action.to === 'ACTIVE' ? [{ name: 'ok', type: 'checkbox', required: true, label: 'I checked that this organization is real and allowed to handle blood records.' }] : [{ name: 'ok', type: 'checkbox', required: true, label: 'I understand that its staff lose access to blood records at once.' }]} />}
    </>
  );
}
