import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import type { RoleCode } from '../../../shared/domain.ts';
import { Form } from '../../components/form.tsx';
import { Button, PageHeader } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { label, t } from '../../lib/i18n.ts';
import { useSession } from '../../lib/session.tsx';
import { useDemo } from './Links.tsx';
import { AuthPage } from '../../layouts/PublicLayout.tsx';

const DEMO: [string, RoleCode][] = [['superadmin', 'SUPER_ADMIN'], ['bank.admin', 'BLOOD_BANK_ADMIN'], ['bank.manager', 'BLOOD_BANK_MANAGER'], ['lab.one', 'LAB_TECHNICIAN'], ['reception', 'RECEPTIONIST'], ['hospital.admin', 'HOSPITAL_ADMIN'], ['doctor', 'DOCTOR'], ['nurse', 'MEDICAL_STAFF'], ['donor', 'DONOR'], ['patient', 'PATIENT']];

export default function Login() {
  const { user, config, refresh } = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [demo, setDemo] = useState('');
  const open = useDemo();
  // Only paths inside this site: "//evil.example" and "/\evil" are not.
  const wanted = params.get('next') ?? '';
  const next = /^\/app(?:[/?]|$)/.test(wanted) ? wanted : '/app';
  if (user) return <Navigate to={next} replace />;
  return (
    <AuthPage>
      <PageHeader title="Log in" />
      <div>
        <Form key={demo} submit="Log in" initial={demo ? { email: `${demo}@demo.softbloodbridge.example`, password: 'DemoBlood2026' } : {}} onSubmit={async (v) => { await send('POST', '/auth/login', v); await refresh(); navigate(next, { replace: true }); }}
          fields={[{ name: 'email', label: 'Email', type: 'email', required: true, full: true, autoComplete: 'username' }, { name: 'password', label: 'Password', type: 'password', required: true, full: true, autoComplete: 'current-password' }]} />
        <p className="mt-6 flex flex-wrap justify-between gap-3"><Link to="/forgot-password" className="link">{t('Forgot your password?')}</Link><Link to="/accept-invite" className="link">{t('I have a code')}</Link><Link to="/register" className="link">{t('Create an account')}</Link></p>
      </div>
      {!config.demoMode && <p className="mt-9 border-t border-line pt-5 text-muted">{t('New here?')} <button type="button" className="link" disabled={open.isPending} onClick={() => open.mutate(true)}>{t(open.isPending ? 'Preparing the demo' : 'Look around with demo data')}</button></p>}
      {config.demoMode && (
        <section className="mt-9 rounded-[22px] bg-sunken p-5"><h2 className="text-[17px]">{t('Try a demo account')}</h2><p className="mb-3 text-muted">{t('Choose a role to fill in the form, then log in.')}</p><div className="flex flex-wrap gap-2">{DEMO.map(([login, role]) => <Button key={login} size="sm" variant={demo === login ? 'primary' : 'secondary'} onClick={() => setDemo(login)}>{label(role)}</Button>)}</div></section>
      )}
    </AuthPage>
  );
}
