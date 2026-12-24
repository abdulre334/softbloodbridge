import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Permission } from '../shared/domain.ts';
import { Button, Empty, Failure, Skeleton } from './components/ui.tsx';
import { useQuery } from '@tanstack/react-query';
import { Mark } from './components/Logo.tsx';
import { Desktop } from './components/Desktop.tsx';
import { appInfo } from './lib/api.ts';
import { SessionProvider, useCan, useSession } from './lib/session.tsx';
import { PublicLayout } from './layouts/PublicLayout.tsx';

const AppLayout = lazy(() => import('./layouts/AppLayout.tsx'));
const Privacy = lazy(() => import('./pages/public/Info.tsx').then((m) => ({ default: m.Privacy })));
const FindBlood = lazy(() => import('./pages/app/FindBlood.tsx'));
const Directory = lazy(() => import('./pages/app/Directory.tsx'));
const Emergencies = lazy(() => import('./pages/app/Emergencies.tsx'));
const Login = lazy(() => import('./pages/auth/Login.tsx'));
const Register = lazy(() => import('./pages/auth/Register.tsx'));
const links = () => import('./pages/auth/Links.tsx');
const Setup = lazy(() => links().then((m) => ({ default: m.Setup })));
const ForgotPassword = lazy(() => links().then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => links().then((m) => ({ default: m.ResetPassword })));
const Recovery = lazy(() => links().then((m) => ({ default: m.Recovery })));
const AcceptInvite = lazy(() => links().then((m) => ({ default: m.AcceptInvite })));

const Dashboard = lazy(() => import('./pages/app/Dashboard.tsx'));
const Inventory = lazy(() => import('./pages/app/Inventory.tsx'));
const Unit = lazy(() => import('./pages/app/Unit.tsx'));
const Donations = lazy(() => import('./pages/app/Donations.tsx'));
const Donors = lazy(() => import('./pages/app/Donors.tsx'));
const Donor = lazy(() => import('./pages/app/Donor.tsx'));
const DonorSearch = lazy(() => import('./pages/app/DonorSearch.tsx'));
const Lab = lazy(() => import('./pages/app/Lab.tsx'));
const Sample = lazy(() => import('./pages/app/Sample.tsx'));
const Requests = lazy(() => import('./pages/app/Requests.tsx'));
const NewRequest = lazy(() => import('./pages/app/NewRequest.tsx'));
const RequestPage = lazy(() => import('./pages/app/Request.tsx'));
const Transfers = lazy(() => import('./pages/app/Transfers.tsx'));
const Transfer = lazy(() => import('./pages/app/Transfer.tsx'));
const Patients = lazy(() => import('./pages/app/Patients.tsx'));
const Reports = lazy(() => import('./pages/app/Reports.tsx'));
const Notifications = lazy(() => import('./pages/app/Notifications.tsx'));
const Organization = lazy(() => import('./pages/app/Organization.tsx'));
const Staff = lazy(() => import('./pages/app/Staff.tsx'));
const Audit = lazy(() => import('./pages/app/Audit.tsx'));
const Account = lazy(() => import('./pages/app/Account.tsx'));
const MyRequests = lazy(() => import('./pages/app/MyRequests.tsx'));
const MyRequest = lazy(() => import('./pages/app/MyRequest.tsx'));
const Organizations = lazy(() => import('./pages/admin/Organizations.tsx'));
const Users = lazy(() => import('./pages/admin/Users.tsx'));
const Roles = lazy(() => import('./pages/admin/Roles.tsx'));
const Settings = lazy(() => import('./pages/admin/Settings.tsx'));
const Data = lazy(() => import('./pages/admin/Data.tsx'));

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <Empty title="This page stopped working" action={<Button onClick={() => location.reload()}>Reload the page</Button>}>Your saved data is safe. Reload to continue.</Empty>;
  }
}
function RequireUser() {
  const { user } = useSession();
  const { pathname, search } = useLocation();
  return user ? <Outlet /> : <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
}
/** Friendly message only. The API checks every permission again. */
function Need({ any, children }: { any: Permission[]; children: ReactNode }) {
  return useCan()(...any) ? children : <Empty title="You do not have access to this page">Ask your administrator if you need it for your work.</Empty>;
}
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}
const loading = <div className="mx-auto max-w-6xl p-6"><Skeleton rows={6} /></div>;
/** Same picture as index.html, so the start has no flash. */
const starting = <div className="loading"><Mark className="size-18" /><p>SoftBloodBridge</p></div>;

export function App() {
  const [, setLanguageTick] = useState(0);
  useEffect(() => {
    const update = () => setLanguageTick((n) => n + 1);
    window.addEventListener('bb-language', update);
    return () => window.removeEventListener('bb-language', update);
  }, []);
  const info = useQuery({ queryKey: ['app-info'], queryFn: appInfo });
  if (info.isPending) return starting;
  if (info.data?.problem) return <Suspense fallback={loading}><Recovery problem={info.data.problem} /></Suspense>;
  return (
    <SessionProvider fallback={starting} failed={(retry) => <Failure error={null} retry={retry} />}>
      <Desktop />
      <ScrollToTop />
      <ErrorBoundary><Suspense fallback={loading}><Pages /></Suspense></ErrorBoundary>
    </SessionProvider>
  );
}

function Pages() {
  const { user, config } = useSession();
  const { pathname } = useLocation();
  if (config.needsSetup && !user && ['/', '/login', '/register'].includes(pathname)) return <Navigate to="/setup" replace />;
  return (
    <Routes>
      <Route index element={<Navigate to={user ? '/app' : '/login'} replace />} />
      <Route element={<PublicLayout />}>
        <Route path="privacy" element={<Privacy />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="setup" element={<Setup />} />
        <Route path="forgot-password" element={<ForgotPassword />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="accept-invite" element={<AcceptInvite />} />
        <Route path="*" element={<Empty title="Page not found">Go back to the login.</Empty>} />
      </Route>
      <Route path="app" element={<RequireUser />}>
        <Route element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="inventory" element={<Need any={['inventory.view']}><Inventory /></Need>} />
          <Route path="inventory/:id" element={<Need any={['inventory.view']}><Unit /></Need>} />
          <Route path="donations" element={<Need any={['donations.record', 'inventory.view']}><Donations /></Need>} />
          <Route path="donors" element={<Need any={['donors.view']}><Donors /></Need>} />
          <Route path="donors/:id" element={<Need any={['donors.view']}><Donor /></Need>} />
          <Route path="donor-search" element={<Need any={['donors.search']}><DonorSearch /></Need>} />
          <Route path="lab" element={<Need any={['lab.view']}><Lab /></Need>} />
          <Route path="lab/:id" element={<Need any={['lab.view']}><Sample /></Need>} />
          <Route path="requests" element={<Need any={['requests.view']}><Requests /></Need>} />
          <Route path="requests/new" element={<Need any={['requests.create']}><NewRequest /></Need>} />
          <Route path="requests/:id" element={<Need any={['requests.view']}><RequestPage /></Need>} />
          <Route path="transfers" element={<Need any={['transfers.view']}><Transfers /></Need>} />
          <Route path="transfers/:id" element={<Need any={['transfers.view']}><Transfer /></Need>} />
          <Route path="patients" element={<Need any={['patients.view']}><Patients /></Need>} />
          <Route path="reports" element={<Need any={['reports.view', 'platform.stats']}><Reports /></Need>} />
          <Route path="organization" element={<Need any={['org.profile']}><Organization /></Need>} />
          <Route path="staff" element={<Need any={['org.staff']}><Staff /></Need>} />
          <Route path="audit" element={<Need any={['org.audit', 'platform.security']}><Audit /></Need>} />
          <Route path="find-blood" element={<FindBlood />} />
          <Route path="hospitals" element={<Directory key="h" type="HOSPITAL" />} />
          <Route path="blood-banks" element={<Directory key="b" type="BLOOD_BANK" />} />
          <Route path="emergencies" element={<Emergencies />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="account" element={<Account />} />
          <Route path="my-requests" element={<MyRequests />} />
          <Route path="my-requests/new" element={<NewRequest />} />
          <Route path="my-requests/:id" element={<MyRequest />} />
          <Route path="admin/organizations" element={<Need any={['platform.organizations']}><Organizations /></Need>} />
          <Route path="admin/users" element={<Need any={['platform.users']}><Users /></Need>} />
          <Route path="admin/roles" element={<Need any={['platform.security']}><Roles /></Need>} />
          <Route path="admin/settings" element={<Need any={['platform.settings']}><Settings /></Need>} />
          <Route path="data" element={<Need any={['platform.settings']}><Data /></Need>} />
          <Route path="*" element={<Empty title="Page not found">Use the menu to continue.</Empty>} />
        </Route>
      </Route>
    </Routes>
  );
}
