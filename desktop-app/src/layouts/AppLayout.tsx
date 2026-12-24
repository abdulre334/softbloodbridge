import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Bell, Building2, ClipboardList, DatabaseBackup, Droplets, FileBarChart, FlaskConical, HeartHandshake, Hospital, LayoutGrid, LogOut, Menu, Refrigerator, ScrollText, ScanSearch, Search, Settings, ShieldCheck, Siren, UserRound, Users, X, type LucideIcon } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import type { Permission, RoleCode } from '../../shared/domain.ts';
import { useUrgentAlert } from '../components/Desktop.tsx';
import { Logo, Mark } from '../components/Logo.tsx';
import { OrgLogo } from '../components/OrgLogo.tsx';
import { QuickSearch } from '../components/QuickSearch.tsx';
import { ThemeToggle } from '../components/Preferences.tsx';
import { cx, IconButton, Notice, Skeleton } from '../components/ui.tsx';
import { get, send } from '../lib/api.ts';
import { label, t } from '../lib/i18n.ts';
import { useCan, useSession, useUser } from '../lib/session.tsx';
import { DemoBanner } from './PublicLayout.tsx';

interface Item { to: string; label: string; short?: string; icon: LucideIcon; any?: Permission[]; roles?: RoleCode[] }
/** Donors and patients have no blood bank tools, so these pages are their view of the network. */
const PEOPLE: RoleCode[] = ['DONOR', 'PATIENT'];
const GROUPS: { title: string; items: Item[] }[] = [
  { title: '', items: [
    { to: '/app', label: 'Dashboard', short: 'Today', icon: LayoutGrid }, { to: '/app/my-requests', label: 'My requests', short: 'Requests', icon: ClipboardList, roles: ['PATIENT'] }, { to: '/app/find-blood', label: 'Find blood', short: 'Find', icon: Search, roles: PEOPLE }, { to: '/app/emergencies', label: 'Emergencies', short: 'Urgent', icon: Siren, roles: PEOPLE }, { to: '/app/blood-banks', label: 'Blood banks', short: 'Banks', icon: Droplets, roles: PEOPLE }, { to: '/app/hospitals', label: 'Hospitals', icon: Hospital, roles: PEOPLE }] },
  { title: 'Blood', items: [
    { to: '/app/requests', label: 'Requests', icon: ClipboardList, any: ['requests.view'] }, { to: '/app/inventory', label: 'Inventory', short: 'Stock', icon: Refrigerator, any: ['inventory.view'] }, { to: '/app/lab', label: 'Laboratory', short: 'Lab', icon: FlaskConical, any: ['lab.view'] },
    { to: '/app/donations', label: 'Donations', icon: Droplets, any: ['donations.record', 'inventory.view'] }, { to: '/app/transfers', label: 'Transfers', icon: ArrowLeftRight, any: ['transfers.view'] }] },
  { title: 'People', items: [
    { to: '/app/donors', label: 'Donors', icon: HeartHandshake, any: ['donors.view'] }, { to: '/app/donor-search', label: 'Donor search', short: 'Find', icon: ScanSearch, any: ['donors.search'] }, { to: '/app/patients', label: 'Patients', icon: UserRound, any: ['patients.view'] }] },
  { title: 'Platform', items: [
    { to: '/app/admin/organizations', label: 'Organizations', short: 'Places', icon: Hospital, any: ['platform.organizations'] }, { to: '/app/admin/users', label: 'Users', icon: Users, any: ['platform.users'] },
    { to: '/app/admin/roles', label: 'Roles', icon: ShieldCheck, any: ['platform.security'] }, { to: '/app/admin/settings', label: 'Settings', icon: Settings, any: ['platform.settings'] }, { to: '/app/data', label: 'Backup and restore', short: 'Backup', icon: DatabaseBackup, any: ['platform.settings'] }] },
  { title: 'Organization', items: [
    { to: '/app/reports', label: 'Reports', icon: FileBarChart, any: ['reports.view', 'platform.stats'] }, { to: '/app/staff', label: 'Staff', icon: Users, any: ['org.staff'] }, { to: '/app/organization', label: 'Profile and settings', short: 'Settings', icon: Building2, any: ['org.profile'] }, { to: '/app/audit', label: 'Audit log', short: 'Audit', icon: ScrollText, any: ['org.audit', 'platform.security'] }] },
];

export default function AppLayout() {
  const { config, refresh } = useSession();
  const user = useUser();
  const can = useCan();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const unread = useQuery({ queryKey: ['unread'], queryFn: () => get<{ count: number; urgent: { id: string; title: string; body: string } | null }>('/notifications/unread-count'), refetchInterval: 30_000 });
  const count = unread.data?.count ?? 0;
  useUrgentAlert(unread.data?.urgent);
  const org = user.organization;
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => (!i.any || can(...i.any)) && (!i.roles || i.roles.includes(user.role))) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  const logout = async () => { await send('POST', '/auth/logout'); await refresh(); navigate('/login'); };
  const round = 'grid size-11 place-items-center rounded-full bg-surface text-ink hover:text-red-ink';

  return (
    <div className="min-h-dvh lg:ps-27">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-3">{t('Skip to content')}</a>
      <aside className="deep no-bar fixed inset-y-3 start-3 z-30 hidden w-21 flex-col overflow-y-auto rounded-[26px] py-4 lg:flex">
        <Link to="/app" aria-label={config.platformName} className="mx-auto mb-4 shrink-0"><Mark className="size-11" /></Link>
        <nav aria-label={t('Workspace')} className="flex grow flex-col gap-3 px-2">
          {groups.map((g) => <div key={g.title} className="space-y-0.5 border-t border-white/10 pt-3 first:border-0 first:pt-0">{g.items.map(({ to, label: name, short, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/app'} title={t(name)} aria-label={t(name)} className={({ isActive }) => cx('flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11.5px] font-medium', isActive ? 'bg-red text-white' : 'text-white/65 hover:bg-white/8 hover:text-white')}><Icon size={20} strokeWidth={1.9} aria-hidden /><span aria-hidden>{t(short ?? name)}</span></NavLink>))}</div>)}
        </nav>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        {config.demoMode && <DemoBanner />}
        <div className="mx-auto flex w-full max-w-[92rem] items-center gap-2 px-4 pt-4 sm:px-7 lg:px-9 lg:pt-6">
          {org?.logoFileId ? <OrgLogo id={org.logoFileId} className="size-10 rounded-xl bg-white object-contain" /> : <Link to="/app" className="lg:hidden" aria-label={config.platformName}><Mark className="size-10" /></Link>}
          <p className="min-w-0 truncate ps-1 text-[16px] font-semibold text-ink">{org?.name ?? label(user.role)}</p>
          <div className="ms-auto flex shrink-0 items-center gap-2">
            <QuickSearch pages={flat} records={can('inventory.view', 'requests.view', 'donors.view', 'lab.view', 'patients.view', 'transfers.view')} />
            <ThemeToggle className="bg-surface max-md:hidden" />
            <Link to="/app/notifications" aria-label={`${t('Notifications')}, ${count} ${t('unread')}`} className={cx(round, 'relative')}><Bell size={19} aria-hidden />{count > 0 && <span className="absolute -end-0.5 -top-0.5 min-w-5 rounded-full bg-red px-1 text-center text-[11px] leading-5 font-bold text-white">{count > 99 ? '99+' : count}</span>}</Link>
            <Link to="/app/account" className="flex min-h-11 items-center gap-2.5 rounded-full bg-surface p-1 hover:text-red-ink md:pe-4"><span className="grid size-9 place-items-center rounded-full bg-ink text-[15px] font-bold text-surface" aria-hidden>{user.fullName.replace(/^Dr /, '').charAt(0)}</span><span className="hidden text-start leading-tight md:block"><span className="block text-[14px] font-semibold text-ink">{user.fullName}</span><span className="block text-[12.5px] text-muted">{label(user.role)}</span></span><span className="sr-only md:hidden">{t('My account')}</span></Link>
            <IconButton icon={LogOut} label="Log out" onClick={logout} className="bg-surface max-md:hidden" />
          </div>
        </div>
        <main id="main" className="mx-auto w-full max-w-[92rem] min-w-0 grow px-4 pt-7 pb-28 sm:px-7 lg:px-9 lg:pt-9 lg:pb-12">
          {org && org.status !== 'ACTIVE' && <div className="mb-6"><Notice tone="warn" title={org.status === 'PENDING' ? 'Waiting for approval' : 'Organization suspended'}>{org.status === 'PENDING' ? 'The platform administrator is reviewing your registration. You can complete the profile, departments and staff list now. Blood records open after approval.' : 'Contact the platform administrator to restore access.'}</Notice></div>}
          <Suspense fallback={<Skeleton rows={7} />}><Outlet /></Suspense>
        </main>
      </div>

      <nav aria-label={t('Quick menu')} className="deep fixed inset-x-3 bottom-3 z-20 flex rounded-[24px] p-1.5 shadow-2xl lg:hidden">
        {flat.slice(0, 4).map(({ to, label: name, short, icon: Icon }) => <NavLink key={to} to={to} end={to === '/app'} aria-label={t(name)} className={({ isActive }) => cx('flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] px-1 text-[11.5px] font-medium', isActive ? 'bg-red text-white' : 'text-white/70')}><Icon size={20} aria-hidden /><span className="max-w-full truncate">{t(short ?? name)}</span></NavLink>)}
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] text-[11.5px] font-medium text-white/70"><Menu size={20} aria-hidden />{t('Menu')}</button>
      </nav>
      {open && (
        <div className="deep fixed inset-0 z-40 overflow-y-auto p-5 lg:hidden" role="dialog" aria-modal="true" aria-label={t('Menu')}>
          <div className="mb-6 flex items-center justify-between"><Logo name={config.platformName} onDark /><IconButton icon={X} label="Close menu" autoFocus className="bg-white/10 text-white" onClick={() => setOpen(false)} /></div>
          {groups.map((g) => <div key={g.title} className="mb-5">{g.title && <p className="mb-1 px-3 text-sm text-white/55">{t(g.title)}</p>}{g.items.map(({ to, label: name, icon: Icon }) => <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => cx('flex min-h-13 items-center gap-4 rounded-2xl px-3 text-[19px] font-semibold', isActive ? 'bg-red' : 'text-white/85')}><Icon size={21} aria-hidden />{t(name)}</NavLink>)}</div>)}
          <div className="flex items-center gap-3 border-t border-white/12 pt-4"><ThemeToggle className="bg-white/10 text-white" /><button type="button" onClick={logout} className="flex min-h-11 items-center gap-3 rounded-full bg-white/10 px-5 font-semibold"><LogOut size={18} aria-hidden />{t('Log out')}</button></div>
        </div>
      )}
    </div>
  );
}
