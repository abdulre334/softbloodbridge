import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Siren } from 'lucide-react';
import { cloneElement, Fragment, lazy, Suspense, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ButtonLink, cx, Empty, Failure, GroupTag, PageHeader, Panel, Skeleton, Status } from '../../components/ui.tsx';
import { get } from '../../lib/api.ts';
import { date, month, number, relative, volume } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';
import { Fridge } from '../../components/Fridge.tsx';
import type { StockSummary } from './StockTable.tsx';

const BarChart = lazy(() => import('../../components/BarChart.tsx'));
const DonorHome = lazy(() => import('./DonorHome.tsx'));
const PatientHome = lazy(() => import('./MyRequests.tsx'));

export default function Dashboard() {
  const user = useUser();
  if (user.role === 'DONOR') return <DonorHome />;
  if (user.role === 'PATIENT') return <PatientHome />;
  if (user.role === 'SUPER_ADMIN') return <System />;
  return <Organization />;
}

/** Key numbers in one quiet strip. Each links to the list behind it. */
function Figures({ items }: { items: { label: string; value: number | null | undefined; to?: string; alert?: boolean }[] }) {
  const shown = items.filter((i) => i.value !== null && i.value !== undefined);
  return (
    <ul className="panel flex flex-wrap gap-y-1 p-2.5">{shown.map((i) => {
      const body = <><span className={cx('figure block text-[34px] leading-none', i.alert && i.value ? 'text-red-ink' : 'text-ink')}>{number(i.value!)}</span><span className="mt-1.5 block text-[14.5px] text-muted">{t(i.label)}</span></>;
      return <li key={i.label} className="min-w-36 grow basis-0">{i.to ? <Link to={i.to} className="block h-full rounded-2xl px-4 py-3.5 hover:bg-sunken">{body}</Link> : <div className="px-4 py-3.5">{body}</div>}</li>;
    })}</ul>
  );
}
/** Every open emergency on its own line, with the time left. */
function Alarm({ rows, count }: { rows: NonNullable<OrgData['recentRequests']>; count: number }) {
  const list = rows.filter((r) => r.priority === 'EMERGENCY').slice(0, 3);
  return (
    <section className="deep col-span-full rounded-[26px] bg-red! p-5 sm:p-7" aria-label={t('Emergency requests')}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="wide flex items-center gap-3 text-[24px] leading-none"><Siren size={26} aria-hidden />{number(count)} {t(count === 1 ? 'open emergency request' : 'open emergency requests')}</h2><Link to="/app/requests?priority=EMERGENCY" className="inline-flex min-h-11 items-center rounded-full bg-white px-5 font-semibold text-[#ba2338] hover:bg-white/90">{t('See who can help')}</Link></div>
      <ul className="mt-4">{list.map((r) => <li key={r.id}><Link to={`/app/requests/${r.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-white/30 py-3.5 hover:bg-white/8"><span className="figure min-w-28 text-[21px]">{relative(r.requiredBy)}</span><span className="grow text-[17px] font-semibold">{r.hospitalName}</span><span className="text-white/80">{r.requestNo}, {label(r.status).toLowerCase()}</span></Link></li>)}</ul>
    </section>
  );
}
function List<T extends { id: string | number }>({ rows, empty, children }: { rows: T[]; empty: string; children: (row: T) => ReactNode }) {
  return rows.length ? <ul className="divide-y divide-line pb-1.5">{rows.map((r) => <li key={r.id}>{children(r)}</li>)}</ul> : <Empty title={empty} />;
}
const Trend = ({ rows }: { rows: { month: string; donations: number }[] }) => <Suspense fallback={<div className="skeleton h-60" />}><BarChart name="Donations" height={290} current data={rows.map((r) => ({ label: month(r.month), value: r.donations }))} /></Suspense>;
const row = 'flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3.5 hover:bg-sunken';

interface Task { key: string; count: number; to: string; urgent: boolean }
const TASKS: Record<string, string> = { verifyRequests: 'Requests to verify', review: 'Requests waiting for your decision', open: 'Open requests you could take', supply: 'Approved requests to supply', receive: 'Deliveries to confirm', issue: 'Reserved units to crossmatch or issue', verifyResults: 'Samples with results to verify', enterResults: 'Samples waiting for results', release: 'Tested units to release', verifyDonors: 'Donor identities to check', dispose: 'Expired units to dispose of' };
interface OrgData {
  tasks: Task[];
  stock: StockSummary | null; donors: number | null; donations: number | null; pending: number | null; emergencies: number | null; awaitingLab: number | null; inTransit: number | null;
  expiring: { id: string; unitNo: string; bloodGroup: string; component: string; expiresAt: string; storageLocation: string | null }[] | null;
  trend: { month: string; donations: number }[] | null;
  recentDonations: { id: string; donationNo: string; bloodGroup: string; volumeMl: number; collectedAt: string; testingStatus: string }[] | null;
  recentRequests: { id: string; requestNo: string; hospitalName: string; priority: string; status: string; requiredBy: string }[] | null;
  activity: { id: number; type: string; unitNo: string; unitId: string; bloodGroup: string; by: string | null; createdAt: string }[] | null;
}
function Organization() {
  const user = useUser();
  const can = useCan();
  const active = user.organization!.status === 'ACTIVE';
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => get<OrgData>('/dashboard'), enabled: active, refetchInterval: 60_000 });
  if (!active) return <><PageHeader title="Dashboard" /><div className="panel"><Empty title="Prepare your workspace" action={can('org.profile') && <ButtonLink to="/app/organization">Complete the profile</ButtonLink>}>Blood records open after approval.</Empty></div></>;
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const bank = user.organization!.type === 'BLOOD_BANK';
  const requests = d.recentRequests && (
    <Panel key="requests" title="Open requests" className={bank ? 'xl:col-span-5' : 'xl:col-span-8'} flush action={<Link className="link text-sm" to="/app/requests">{t('Open the queue')}</Link>}><List rows={d.recentRequests} empty="No open requests">{(r) => <Link to={`/app/requests/${r.id}`} className={cx(row, r.priority === 'EMERGENCY' && 'shadow-[inset_3px_0_0_var(--red)] rtl:shadow-[inset_-3px_0_0_var(--red)]')}><span className="min-w-40 grow"><span className="block font-medium text-ink">{r.hospitalName}</span><span className="text-sm text-muted">{r.requestNo}, {t('needed')} {relative(r.requiredBy)}</span></span><span className="flex flex-wrap gap-2">{r.priority !== 'ROUTINE' && <Status value={r.priority} />}<Status value={r.status} /></span></Link>}</List></Panel>
  );
  const stock = d.stock && <Fridge key="stock" summary={d.stock} className="xl:col-span-8" />;
  const expiring = d.expiring && <Panel key="expiring" title="Expiring soon" className="xl:col-span-5" flush action={<Link className="link text-sm" to={`/app/inventory?view=units&expiringDays=${user.organization!.settings.expiryWarningDays}`}>{t('See all')}</Link>}><List rows={d.expiring} empty="Nothing expires soon">{(u) => <Link to={`/app/inventory/${u.id}`} className={row}><GroupTag group={u.bloodGroup} /><span className="min-w-32 grow"><span className="block text-ink">{label(u.component)}</span><span className="text-sm text-muted">{u.unitNo}{u.storageLocation && `, ${u.storageLocation}`}</span></span><span className="text-sm font-medium text-amber-ink" title={date(u.expiresAt)}>{relative(u.expiresAt)}</span></Link>}</List></Panel>;
  const donations = d.recentDonations && <RecentDonations key="donations" rows={d.recentDonations} className={bank ? 'xl:col-span-12' : 'xl:col-span-5'} />;
  const activity = d.activity && <Panel key="activity" title="Recent stock activity" className={bank ? 'xl:col-span-7' : 'xl:col-span-12'} flush action={<Link className="link text-sm" to="/app/inventory?view=history">{t('Full history')}</Link>}><List rows={d.activity.slice(0, 6)} empty="No activity yet">{(a) => <Link to={`/app/inventory/${a.unitId}`} className={row}><span className="min-w-40 grow"><span className="text-ink">{label(a.type)}</span> <span className="text-muted">{a.unitNo} ({a.bloodGroup})</span></span><span className="text-sm text-muted">{a.by ?? t('System')}, {relative(a.createdAt)}</span></Link>}</List></Panel>;
  const trend = d.trend && <Panel key="trend" title="Donations per month" className="xl:col-span-7"><Trend rows={d.trend} /></Panel>;
  const todo = (
    <Panel title="To do now" flush className={requests || stock ? 'xl:col-span-4' : 'xl:col-span-12'}>{d.tasks.length ? <ul className="px-2.5 pb-3">{d.tasks.map((x) => <li key={x.key}><Link to={x.to} className="group/todo flex min-h-13 items-center gap-4 rounded-2xl px-3 py-1.5 hover:bg-sunken"><span className={cx('figure grid h-9 min-w-11 place-items-center rounded-full px-2 text-[18px]', x.urgent ? 'bg-red text-white' : 'bg-sunken text-ink group-hover/todo:bg-surface')}>{number(x.count)}</span><span className="grow leading-snug font-medium text-ink">{t(TASKS[x.key]!)}</span><ChevronRight size={18} className="shrink-0 text-muted rtl:rotate-180" aria-hidden /></Link></li>)}</ul> : <Empty title="You are up to date">New work appears here by itself.</Empty>}</Panel>
  );
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: user.organization!.settings.timezone }).format(new Date()));
  const first = user.fullName.replace(/^Dr /, '').split(' ')[0];
  return (
    <>
      <PageHeader title={`${t(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')}, ${first}`} actions={<>{can('donations.record') && <ButtonLink to="/app/donations?new=1" variant="secondary" className="bg-surface">Record donation</ButtonLink>}{can('requests.create') && <ButtonLink to="/app/requests/new" variant="danger">New request</ButtonLink>}</>} />
      <div className="grid gap-5 xl:grid-cols-12">
        {Boolean(d.emergencies) && d.recentRequests && <Alarm rows={d.recentRequests} count={d.emergencies!} />}
        {bank ? <>{stock}{todo}</> : <>{requests}{todo}{stock}{expiring && <Fragment key="x">{narrow(expiring)}</Fragment>}</>}
        <div className="col-span-full"><Figures items={[
          { label: 'Donations, 30 days', value: d.donations, to: can('inventory.view') ? '/app/donations' : undefined }, { label: 'Registered donors', value: d.donors, to: '/app/donors' }, { label: 'Open requests', value: d.pending, to: '/app/requests' }, { label: 'Samples in testing', value: d.awaitingLab, to: can('lab.view') ? '/app/lab' : undefined }, { label: 'Low-stock alerts', value: d.stock?.rows.filter((r) => r.low).length, to: '/app/inventory', alert: true },
        ]} /></div>
        {bank ? <>{requests}{trend}{expiring}{activity}</> : <>{trend}{donations}{activity}</>}
        {bank && donations}
      </div>
    </>
  );
}
const narrow = (panel: ReactElement<{ className?: string }>) => cloneElement(panel, { className: 'xl:col-span-4' });
const RecentDonations = ({ rows, className }: { rows: NonNullable<OrgData['recentDonations']>; className: string }) => <Panel title="Recent donations" className={className} flush><List rows={rows} empty="No donations yet">{(x) => <div className={row}><GroupTag group={x.bloodGroup} /><span className="min-w-32 grow"><span className="block text-ink">{x.donationNo}</span><span className="text-sm text-muted">{volume(x.volumeMl)}, {relative(x.collectedAt)}</span></span><Status value={x.testingStatus} text={x.testingStatus === 'PENDING' ? 'Waiting for tests' : undefined} /></div>}</List></Panel>;

interface SystemData { totals: Record<string, number>; groups: { bloodGroup: string; available: number }[]; trend: { month: string; donations: number }[]; recentOrganizations: { id: string; name: string; type: string; status: string; city: string; createdAt: string }[] }
function System() {
  const q = useQuery({ queryKey: ['dashboard', 'system'], queryFn: () => get<SystemData>('/dashboard/system') });
  if (q.isPending) return <Skeleton rows={9} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const { totals, groups, trend, recentOrganizations } = q.data;
  return (
    <>
      <PageHeader title="Platform overview" description="Totals across all organizations. Donor, patient and laboratory records stay inside each organization." />
      <Figures items={[
        { label: 'Waiting for approval', value: totals.pendingOrganizations, to: '/app/admin/organizations?status=PENDING', alert: true }, { label: 'Hospitals', value: totals.hospitals, to: '/app/admin/organizations?type=HOSPITAL' }, { label: 'Blood banks', value: totals.bloodBanks, to: '/app/admin/organizations?type=BLOOD_BANK' },
        { label: 'Registered donors', value: totals.donors }, { label: 'Available units', value: totals.availableUnits, to: '/app/reports?report=inventory' }, { label: 'Open requests', value: totals.openRequests }, { label: 'Emergency requests', value: totals.emergencies, alert: true }, { label: 'Unread messages', value: totals.messages, to: '/app/admin/messages' },
      ]} />
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Panel title="Available units by blood group"><Suspense fallback={<div className="skeleton h-60" />}><BarChart name="Units" data={groups.map((g) => ({ label: g.bloodGroup, value: g.available })).sort((a, b) => a.label.localeCompare(b.label))} /></Suspense></Panel>
        <Panel title="Donations per month"><Trend rows={trend} /></Panel>
        <Panel title="Organizations" className="xl:col-span-2" flush action={<Link className="link text-sm" to="/app/admin/organizations">{t('Manage')}</Link>}><List rows={recentOrganizations} empty="No organizations yet">{(o) => <Link to={`/app/admin/organizations?q=${encodeURIComponent(o.name)}`} className={row}><span className="min-w-48 grow"><span className="block font-medium text-ink">{o.name}</span><span className="text-sm text-muted">{label(o.type)}, {o.city}</span></span><span className="text-sm text-muted">{date(o.createdAt)}</span><Status value={o.status} /></Link>}</List></Panel>
      </div>
    </>
  );
}
