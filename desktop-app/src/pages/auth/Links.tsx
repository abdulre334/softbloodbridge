import { useMutation } from '@tanstack/react-query';
import { ArrowRight, FolderOpen, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Form, type FieldDef } from '../../components/form.tsx';
import { Button, ButtonLink, Empty, errorText, Notice, PageHeader, useToast } from '../../components/ui.tsx';
import { AuthPage } from '../../layouts/PublicLayout.tsx';
import { native, send } from '../../lib/api.ts';
import { label, t } from '../../lib/i18n.ts';
import { useSession } from '../../lib/session.tsx';
import { accountFields, browserZone } from './Register.tsx';

const Frame = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => <AuthPage><PageHeader title={title} description={text} />{children}</AuthPage>;
const code: FieldDef = { name: 'token', label: 'One-time code', required: true, full: true, placeholder: 'XXXX-XXXX-XXXX-XXXX', hint: 'Your administrator gave you this code. It works once.', autoComplete: 'off' };
const newPassword: FieldDef = { name: 'password', label: 'New password', type: 'password', required: true, full: true, hint: 'At least 10 characters, with a letter and a number.', autoComplete: 'new-password' };

/** Opens the demo, or goes back to the real records. The two never share a file. */
export function useDemo() {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  return useMutation({ mutationFn: (demo: boolean) => native('switch_mode', { demo }), onSuccess: async (_, demo) => { await refresh(); navigate(demo ? '/login' : '/'); }, onError: (e) => toast(errorText(e), 'bad') });
}
export function useRestore(onDone?: () => Promise<unknown> | void) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  return useMutation({ mutationFn: (file: string | null) => native<object | null>('restore_backup', { file }), onSuccess: async (r) => { if (!r) return; await onDone?.(); await refresh(); toast('Backup restored. Log in again.'); navigate('/login'); }, onError: (e) => toast(errorText(e), 'bad') });
}

/** First start: begin with your own records, look around in the demo, or bring back a backup. */
export function Setup() {
  const { user, config, refresh } = useSession();
  const [own, setOwn] = useState(false);
  const demo = useDemo();
  const restore = useRestore();
  if (!config.needsSetup) return <Navigate to={user ? '/app/admin/organizations?new=1' : '/login'} replace />;
  if (own) return (
    <Frame title="Create the administrator" text="This person manages organizations, accounts and backups on this computer.">
      <Form submit="Create administrator" onCancel={() => setOwn(false)} onSubmit={async (v) => { await send('POST', '/auth/setup', { ...v, timezone: browserZone() }); await refresh(); }} fields={accountFields.map((f) => (f.name === 'phone' ? { ...f, required: false } : f))} />
      <div className="mt-6"><Notice>Write the password down and keep it safe. Nobody can recover it for you, because this program has no online account.</Notice></div>
    </Frame>
  );
  const choices = [
    { icon: ArrowRight, title: 'Start with my own records', text: 'Create the administrator, then add your hospital or blood bank.', go: () => setOwn(true), busy: false },
    { icon: Play, title: 'Look around with demo data', text: 'Fictional hospitals, donors and stock in a separate file. Nothing mixes with your records.', go: () => demo.mutate(true), busy: demo.isPending },
    { icon: FolderOpen, title: 'Restore a backup', text: 'Bring back records from an earlier computer or installation.', go: () => restore.mutate(null), busy: restore.isPending },
  ];
  return (
    <Frame title="Welcome to SoftBloodBridge" text="Everything stays on this computer. No internet or online account is needed.">
      <ul className="space-y-3">{choices.map(({ icon: Icon, title, text, go, busy }) => <li key={title}><button type="button" onClick={go} disabled={busy || demo.isPending} className="flex w-full items-center gap-5 rounded-[22px] bg-sunken p-6 text-start shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_2px_var(--ink)] disabled:opacity-60"><Icon size={26} className="shrink-0 text-red-ink rtl:rotate-180" aria-hidden /><span><span className="block text-[19px] font-semibold text-ink">{t(title)}</span><span className="text-muted">{t(busy ? 'One moment. This takes a few seconds.' : text)}</span></span></button></li>)}</ul>
      <p className="mt-8 text-[14.5px] text-muted">{t('An administrative tool, not a certified medical device. Qualified staff make every clinical decision.')}</p>
    </Frame>
  );
}
export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  return (
    <Frame title="Reset your password">
      {sent ? <Empty title="Request received" action={<div className="flex gap-2"><ButtonLink to="/login" variant="secondary">Back to login</ButtonLink><ButtonLink to="/reset-password">I have a code</ButtonLink></div>}>If the account exists, your administrator has been told. They will confirm who you are and give you a one-time code.</Empty>
        : <Form submit="Request reset" onSubmit={async (v) => { await send('POST', '/auth/forgot-password', v); setSent(true); }} fields={[{ name: 'email', label: 'Email', type: 'email', required: true, full: true, autoComplete: 'username' }]} />}
    </Frame>
  );
}
export function ResetPassword() {
  const [done, setDone] = useState(false);
  return (
    <Frame title="Choose a new password">
      {done ? <Empty title="Password changed" action={<ButtonLink to="/login">Log in</ButtonLink>}>You can log in with the new password now.</Empty> : <Form submit="Change password" onSubmit={async (v) => { await send('POST', '/auth/reset-password', v); setDone(true); }} fields={[code, newPassword]} />}
    </Frame>
  );
}
export function AcceptInvite() {
  const { user, refresh } = useSession();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<{ token: string; email: string; role: string; organization: string | null } | null>(null);
  if (user) return <Frame title="You are already logged in"><Empty title="Log out first">A code creates a new account.</Empty></Frame>;
  if (!invite) return <Frame title="Join with a code" text="Use the code from your administrator to create your account."><Form key="code" submit="Continue" fields={[code]} onSubmit={async (v) => setInvite({ token: v.token, ...(await send<{ email: string; role: string; organization: string | null }>('POST', '/auth/invite-details', v)) })} /></Frame>;
  return (
    <Frame title="Create your account">
      <Form key="account" submit="Create account" intro={<Notice>{`${invite.organization ?? 'SoftBloodBridge'}: ${label(invite.role)} (${invite.email})`}</Notice>} onSubmit={async (v) => { await send('POST', '/auth/accept-invite', { ...v, token: invite.token }); await refresh(); navigate('/app'); }}
        fields={[{ name: 'fullName', label: 'Full name', required: true, autoComplete: 'name' }, { name: 'phone', label: 'Phone', type: 'tel', autoComplete: 'tel' }, { name: 'professionalLicense', label: 'Professional license number', full: true }, { ...newPassword, label: 'Password' }]} />
      <Button variant="ghost" className="mt-3" onClick={() => setInvite(null)}>Use another code</Button>
    </Frame>
  );
}
/** Shown instead of everything else when the database file cannot be opened. */
export function Recovery({ problem }: { problem: string }) {
  const restore = useMutation({ mutationFn: () => native<object | null>('restore_backup', { file: null }), onSuccess: (r) => { if (r) location.reload(); } });
  return (
    <main className="mx-auto max-w-xl p-10">
      <h1 className="wide mb-4 text-[34px] leading-tight">{t('Your records could not be opened')}</h1>
      <Notice tone="bad">{problem}</Notice>
      <p className="my-6">{t('Nothing was deleted. Restore the latest backup, and the damaged file is kept next to it for a specialist.')}</p>
      {restore.isError && <div className="mb-4"><Notice tone="bad">{errorText(restore.error)}</Notice></div>}
      <div className="flex flex-wrap gap-2"><Button icon={FolderOpen} busy={restore.isPending} onClick={() => restore.mutate()}>Restore a backup</Button><Button variant="secondary" onClick={() => native('open_place', { place: 'backups' })}>Open the backup folder</Button><Button variant="ghost" onClick={() => location.reload()}>Try again</Button></div>
    </main>
  );
}
