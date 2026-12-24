import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { rolesForOrgType } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, errorText, PageHeader, Panel, Status, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { dateTime, relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useUser } from '../../lib/session.tsx';
import { CodeDialog, useDepartments } from './shared.tsx';

interface Row { id: string; fullName: string; email: string; role: string; status: string; lastLoginAt: string | null; departmentId: string | null; department: string | null; jobTitle: string | null; professionalLicense: string | null }
interface OneTime { code: string; expiresAt: string }
export default function Staff() {
  const user = useUser();
  const toast = useToast();
  const client = useQueryClient();
  const departments = useDepartments();
  const roles = options(rolesForOrgType(user.organization!.type));
  const [inviting, setInviting] = useState(false);
  const [edit, setEdit] = useState<Row | null>(null);
  const [code, setCode] = useState<(OneTime & { title: string; note: string }) | null>(null);
  const invites = useQuery({ queryKey: ['invitations'], queryFn: () => get<{ id: string; email: string; role: string; expiresAt: string }[]>('/staff/invitations') });
  const reset = async (r: Row) => { try { setCode({ ...(await send<OneTime>('POST', `/staff/${r.id}/reset-link`)), title: `${t('Password reset for')} ${r.fullName}`, note: 'Confirm the person’s identity, then give them this code yourself. They choose "I have a code" on the login page.' }); } catch (e) { toast(errorText(e), 'bad'); } };
  const cancel = async (id: string) => { try { await send('DELETE', `/staff/invitations/${id}`); toast('Invitation cancelled'); } catch (e) { toast(errorText(e), 'bad'); } await client.invalidateQueries({ queryKey: ['invitations'] }); };
  return (
    <>
      <PageHeader title="Staff" actions={<Button icon={UserPlus} onClick={() => setInviting(true)}>Invite staff</Button>} />
      {invites.data && invites.data.length > 0 && <Panel title="Open invitations" flush className="mb-6"><ul className="divide-y divide-line">{invites.data.map((i) => <li key={i.id} className="flex flex-wrap items-center gap-4 px-6 py-3"><span className="grow"><span className="text-ink">{i.email}</span><span className="block text-sm text-muted">{label(i.role)}, {t('valid until')} {dateTime(i.expiresAt)}</span></span><Button size="sm" variant="ghost" onClick={() => cancel(i.id)}>Cancel invitation</Button></li>)}</ul></Panel>}
      <DataTable<Row> endpoint="/staff" search="Search name or email" filters={[{ name: 'role', label: 'Any role', options: roles }, { name: 'status', label: 'Any status', options: options(['ACTIVE', 'SUSPENDED']) }]} empty={{ title: 'No staff yet' }} columns={[
        { header: 'Name', sort: 'name', cell: (r) => <><span className="block font-medium text-ink">{r.fullName}</span><span className="text-sm text-muted">{r.email}</span></> }, { header: 'Role', sort: 'role', cell: (r) => <>{label(r.role)}{r.jobTitle && <span className="block text-sm text-muted">{r.jobTitle}</span>}</> }, { header: 'Department', cell: (r) => r.department ?? '–', hide: 'lg' }, { header: 'Last login', sort: 'login', cell: (r) => (r.lastLoginAt ? relative(r.lastLoginAt) : t('Never')), hide: 'md' }, { header: 'Status', cell: (r) => <Status value={r.status} />, hide: 'sm' },
        { header: 'Actions', end: true, cell: (r) => <span className="inline-flex flex-wrap justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => reset(r)}>Reset password</Button></span> },
      ]} />
      {inviting && <FormDialog title="Invite staff" onClose={() => setInviting(false)} submit="Create invitation" onSubmit={async (v) => { const x = await send<OneTime>('POST', '/staff/invitations', v); setCode({ ...x, title: 'Invitation ready', note: 'Give this code to the person. On the login page they choose "I have a code" and create their own password.' }); }} fields={[{ name: 'email', label: 'Email', type: 'email', required: true, full: true }, { name: 'role', label: 'Role', type: 'select', options: roles, required: true, full: true }, ...(departments.length ? [{ name: 'departmentId', label: 'Department', type: 'select' as const, options: departments, full: true }] : [])]} />}
      {edit && <FormDialog title={edit.fullName} onClose={() => setEdit(null)} submit="Save changes" done="Staff member saved" initial={edit} onSubmit={(v) => send('PATCH', `/staff/${edit.id}`, v)} fields={[{ name: 'role', label: 'Role', type: 'select', options: roles, required: true, full: true }, { name: 'jobTitle', label: 'Job title' }, { name: 'professionalLicense', label: 'Professional license number' }, ...(departments.length ? [{ name: 'departmentId', label: 'Department', type: 'select' as const, options: departments }] : []), { name: 'status', label: 'Status', type: 'select', options: options(['ACTIVE', 'SUSPENDED']), required: true, hint: 'Suspended people are logged out at once.' }]} />}
      {code && <CodeDialog {...code} onClose={() => setCode(null)} />}
    </>
  );
}
