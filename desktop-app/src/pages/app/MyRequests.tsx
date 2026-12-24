import { Plus } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { Bloodstream } from '../../components/Bloodstream.tsx';
import { DataTable } from '../../components/DataTable.tsx';
import { ButtonLink, PageHeader, Status } from '../../components/ui.tsx';
import { dateTime } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useUser } from '../../lib/session.tsx';
import { ItemList, type Item } from './Requests.tsx';

interface Row { id: string; requestNo: string; hospitalName: string; priority: string; status: string; requiredBy: string; createdAt: string; items: Item[]; fulfiller: string | null }
export default function MyRequests() {
  if (useUser().role !== 'PATIENT') return <Navigate to="/app" replace />;
  return (
    <>
      <PageHeader title="My blood requests" actions={<><ButtonLink to="/app/find-blood" variant="secondary">Find blood</ButtonLink><ButtonLink to="/app/my-requests/new" icon={Plus} variant="danger">New request</ButtonLink></>} />
      <section className="deep relative isolate mb-6 overflow-hidden rounded-[26px] px-6 py-10 sm:px-10"><Bloodstream className="-z-10" /><h2 className="wide max-w-[16ch] text-[clamp(1.7rem,3.6vw,2.8rem)] leading-none">{t('Need blood for someone?')}</h2><p className="mt-3 max-w-[40ch] text-[17px] text-white/85">{t('Send one request. The organization checks it, and you see every step here.')}</p></section>
      <DataTable<Row> endpoint="/me/requests" rowLink={(r) => `/app/my-requests/${r.id}`} empty={{ title: 'No requests yet', text: 'Send your first request to a hospital or blood bank near you.', action: <ButtonLink to="/app/my-requests/new">New request</ButtonLink> }}
        columns={[{ header: 'Request', cell: (r) => <><span className="block font-medium text-ink">{r.requestNo}</span><span className="text-sm text-muted">{r.fulfiller}</span></> }, { header: 'Needed', cell: (r) => <ItemList items={r.items} /> }, { header: 'Needed by', cell: (r) => dateTime(r.requiredBy), hide: 'md' }, { header: 'Priority', cell: (r) => <Status value={r.priority} />, hide: 'sm' }, { header: 'Status', cell: (r) => <Status value={r.status} /> }]} />
    </>
  );
}
