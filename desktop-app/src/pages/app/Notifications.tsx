import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DataTable } from '../../components/DataTable.tsx';
import { Button, cx, PageHeader } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { relative } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';

interface Row { id: string; type: string; title: string; body: string; link: string | null; urgent: boolean; readAt: string | null; createdAt: string }
const TYPES: [string, string][] = [['EMERGENCY', 'Emergencies'], ['REQUEST', 'New requests'], ['REQUEST_UPDATE', 'Request updates'], ['LOW_STOCK', 'Low stock'], ['EXPIRING', 'Expiring units'], ['INVENTORY', 'Stock changes'], ['TRANSFER', 'Transfers'], ['DONOR', 'Donors'], ['REMINDER', 'Reminders'], ['ACCOUNT', 'Accounts'], ['PLATFORM', 'Platform']];
export default function Notifications() {
  const client = useQueryClient();
  const run = async (path: string, body: object = {}) => { await send('POST', path, body); await client.invalidateQueries({ queryKey: ['list'] }); await client.invalidateQueries({ queryKey: ['unread'] }); };
  return (
    <>
      <PageHeader title="Notifications" actions={<Button variant="secondary" onClick={() => run('/notifications/read-all')}>Mark all as read</Button>} />
      <DataTable<Row> endpoint="/notifications" empty={{ title: 'Nothing new' }} filters={[{ name: 'unread', label: 'Read and unread', options: [{ value: 'true', label: 'Unread only' }] }, { name: 'type', label: 'All types', options: TYPES.map(([value, label]) => ({ value, label })) }]} columns={[
        { header: 'Message', cell: (n) => <div className={cx('border-s-3 ps-3', n.urgent ? 'border-red' : n.readAt ? 'border-transparent' : 'border-ink')}><p className={cx('text-ink', !n.readAt && 'font-semibold')}>{n.link ? <Link to={n.link} className="hover:underline" onClick={() => { if (!n.readAt) void run(`/notifications/${n.id}/read`, { read: true }); }}>{t(n.title)}</Link> : t(n.title)}</p><p className="text-muted">{n.body}</p></div> },
        { header: 'When', cell: (n) => <span className="whitespace-nowrap">{relative(n.createdAt)}</span>, hide: 'sm' }, { header: 'Action', cell: (n) => <Button size="sm" variant="ghost" onClick={() => run(`/notifications/${n.id}/read`, { read: !n.readAt })}>{n.readAt ? 'Mark as unread' : 'Mark as read'}</Button>, end: true },
      ]} />
    </>
  );
}
