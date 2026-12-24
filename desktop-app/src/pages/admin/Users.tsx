import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { ROLES, rolesForOrgType, type OrgType } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, errorText, PageHeader, Status, useToast } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { CodeDialog } from '../app/shared.tsx';

interface Row { id: string; fullName: string; email: string; role: string; status: string; verifiedAt: string | null; lastLoginAt: string | null; organization: string | null; organizationType: OrgType | null }
interface OneTime { code: string; expiresAt: string }
export default function Users() {
  const can = useCan();
  const toast = useToast();
  const [edit, setEdit] = useState<Row | null>(null);
  const [invite, setInvite] = useState(false);
  const [code, setCode] = useState<(OneTime & { title: string; note: string }) | null>(null);
  const reset = async (u: Row) => { try { setCode({ ...(await send<OneTime>('POST', `/platform/users/${u.id}/reset-link`)), title: `${t('Password reset for')} ${u.fullName}`, note: 'Confirm the person’s identity, then give them this code yourself. They choose "I have a code" on the login page.' }); } catch (e) { toast(errorText(e), 'bad'); } };
  return (
    <>
      <PageHeader title="Users" actions={can('platform.security') && <Button icon={UserPlus} variant="secondary" onClick={() => setInvite(true)}>Invite administrator</Button>} />
      <DataTable<Row> endpoint="/platform/users" search="Search name or email" filters={[{ name: 'role', label: 'Any role', options: options(Object.keys(ROLES)) }, { name: 'status', label: 'Any status', options: options(['ACTIVE', 'SUSPENDED']) }]} empty={{ title: 'No users yet' }} columns={[
        { header: 'Name', sort: 'name', cell: (u) => <><span className="block font-medium text-ink">{u.fullName}</span><span className="text-sm text-muted">{u.email}</span></> }, { header: 'Role', sort: 'role', cell: (u) => <>{label(u.role)}{u.organization && <span className="block text-sm text-muted">{u.organization}</span>}</> }, { header: 'Verified', cell: (u) => <Status value={u.verifiedAt ? 'VERIFIED' : 'UNVERIFIED'} />, hide: 'lg' }, { header: 'Last login', sort: 'login', cell: (u) => (u.lastLoginAt ? relative(u.lastLoginAt) : t('Never')), hide: 'md' }, { header: 'Status', sort: 'status', cell: (u) => <Status value={u.status} />, hide: 'sm' },
        { header: 'Actions', end: true, cell: (u) => <span className="inline-flex flex-wrap justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setEdit(u)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => reset(u)}>Reset password</Button></span> },
      ]} />
      {edit && <FormDialog title={edit.fullName} onClose={() => setEdit(null)} submit="Save changes" done="User saved" initial={{ role: edit.role, status: edit.status, verified: Boolean(edit.verifiedAt) }} onSubmit={(v) => send('PATCH', `/platform/users/${edit.id}`, v)} fields={[{ name: 'role', label: 'Role', type: 'select', required: true, full: true, options: options(edit.organizationType ? rolesForOrgType(edit.organizationType) : [edit.role]) }, { name: 'status', label: 'Status', type: 'select', required: true, full: true, options: options(['ACTIVE', 'SUSPENDED']) }, { name: 'verified', label: 'This account is verified.', type: 'checkbox' }]} />}
      {invite && <FormDialog title="Invite administrator" onClose={() => setInvite(false)} submit="Create invitation" fields={[{ name: 'email', label: 'Email', type: 'email', required: true, full: true, hint: 'Super administrators can manage every organization and account.' }]} onSubmit={async (v) => setCode({ ...(await send<OneTime>('POST', '/platform/administrators', v)), title: 'Invitation ready', note: 'Give this code to the person. On the login page they choose "I have a code" and create their own password.' })} />}
      {code && <CodeDialog {...code} onClose={() => setCode(null)} />}
    </>
  );
}
