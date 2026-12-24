import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Permission } from '../../../shared/domain.ts';
import { Button, cx, errorText, Failure, Notice, PageHeader, Panel, Skeleton, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { label, t } from '../../lib/i18n.ts';

interface Data { permissions: Record<Permission, string>; roles: { code: string; name: string; permissions: Permission[] }[] }
const FIXED = ['SUPER_ADMIN', 'DONOR', 'PATIENT'];
const AREAS: Record<string, string> = { org: 'Organization', donors: 'Donors', donations: 'Donations', inventory: 'Inventory', lab: 'Laboratory', requests: 'Requests', transfers: 'Transfers', patients: 'Patients', reports: 'Reports' };
export default function Roles() {
  const q = useQuery({ queryKey: ['roles'], queryFn: () => get<Data>('/platform/roles') });
  const [code, setCode] = useState('BLOOD_BANK_MANAGER');
  const [draft, setDraft] = useState<Permission[] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const client = useQueryClient();
  if (q.isPending) return <Skeleton rows={8} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const role = q.data.roles.find((r) => r.code === code)!;
  const selected = draft ?? role.permissions;
  const entries = (Object.entries(q.data.permissions) as [Permission, string][]).filter(([p]) => !p.startsWith('platform.'));
  const save = async () => { setBusy(true); try { await send('PUT', `/platform/roles/${code}`, { permissions: selected }); toast('Permissions saved'); await client.invalidateQueries({ queryKey: ['roles'] }); setDraft(null); } catch (e) { toast(errorText(e), 'bad'); } finally { setBusy(false); } };
  return (
    <>
      <PageHeader title="Roles" description="What each staff role may do inside its own organization. Changes apply to every organization at once." />
      <div className="grid items-start gap-5 lg:grid-cols-[16rem_1fr]">
        <ul className="panel p-2">{q.data.roles.filter((r) => !FIXED.includes(r.code)).map((r) => <li key={r.code}><button type="button" aria-pressed={r.code === code} onClick={() => { setCode(r.code); setDraft(null); }} className={cx('w-full rounded-full px-3 py-2 text-start', r.code === code ? 'bg-ink font-semibold text-surface' : 'hover:bg-sunken')}>{label(r.code)}</button></li>)}</ul>
        <Panel title={label(code)} action={<Button size="sm" busy={busy} disabled={!draft} onClick={save}>Save permissions</Button>}>
          <Notice tone="warn">Laboratory results, release and issue are clinical steps. Give them only to qualified roles.</Notice>
          <div className="mt-5 grid gap-x-8 gap-y-6 md:grid-cols-2">{Object.entries(AREAS).map(([area, name]) => <fieldset key={area}><legend className="mb-2 font-semibold text-ink">{t(name)}</legend><div className="space-y-2">{entries.filter(([p]) => p.startsWith(`${area}.`)).map(([p, text]) => <label key={p} className="flex gap-3"><input type="checkbox" checked={selected.includes(p)} onChange={(e) => setDraft(e.target.checked ? [...selected, p] : selected.filter((x) => x !== p))} className="mt-1 size-4 shrink-0 accent-[#d93045]" /><span>{t(text)}</span></label>)}</div></fieldset>)}</div>
        </Panel>
      </div>
    </>
  );
}
