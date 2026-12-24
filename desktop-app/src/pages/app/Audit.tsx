import { DataTable } from '../../components/DataTable.tsx';
import { PageHeader } from '../../components/ui.tsx';
import { dateTime } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useUser } from '../../lib/session.tsx';

interface Row { id: number; action: string; entity: string; details: Record<string, unknown> | null; ip: string | null; createdAt: string; userEmail: string | null; organization: string | null }
const readable = (a: string) => { const s = a.replace(/[._]/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const ENTITIES = ['user', 'organization', 'donor', 'patient', 'donation', 'blood_unit', 'lab_test', 'blood_request', 'reservation', 'transfer', 'department', 'invitation', 'role', 'system'];
export default function Audit() {
  const platform = !useUser().organization;
  return (
    <>
      <PageHeader title="Audit log" description="Who did what, and when. Entries cannot be changed or deleted." />
      <DataTable<Row> endpoint="/audit" search="Search action or person" filters={[{ name: 'entity', label: 'Any record type', options: ENTITIES.map((e) => ({ value: e, label: readable(e) })) }]} empty={{ title: 'No entries yet' }} columns={[
        { header: 'Time', cell: (r) => <span className="whitespace-nowrap">{dateTime(r.createdAt)}</span> }, { header: 'Action', cell: (r) => <span className="font-medium text-ink">{readable(r.action)}</span> }, { header: 'Person', cell: (r) => r.userEmail ?? t('System or visitor') }, ...(platform ? [{ header: 'Organization', cell: (r: Row) => r.organization ?? '–', hide: 'md' as const }] : []),
        { header: 'Details', hide: 'lg', cell: (r) => (r.details ? <span className="line-clamp-2 max-w-96 text-sm break-words text-muted">{Object.entries(r.details).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join('; ')}</span> : '–') }, { header: 'IP address', cell: (r) => <span dir="ltr">{r.ip ?? '–'}</span>, hide: 'lg' },
      ]} />
    </>
  );
}
