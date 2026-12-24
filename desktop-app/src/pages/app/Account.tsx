import { useState } from 'react';
import { Form } from '../../components/form.tsx';
import { PageHeader, Panel, Status, useToast } from '../../components/ui.tsx';
import { CalmToggle, LanguagePicker, ThemeToggle } from '../../components/Preferences.tsx';
import { send } from '../../lib/api.ts';
import { chooseLanguage, label, t } from '../../lib/i18n.ts';
import { useSession, useUser } from '../../lib/session.tsx';
import { languageOptions } from './Organization.tsx';

const SHORTCUTS: [string, string][] = [['Ctrl K', 'Search'], ['Ctrl N', 'New request'], ['Ctrl D', 'Record donation'], ['Ctrl P', 'Print'], ['Ctrl L', 'Log out'], ['F5', 'Refresh'], ['Ctrl +', 'Larger text'], ['Ctrl −', 'Smaller text']];
export default function Account() {
  const user = useUser();
  const { refresh } = useSession();
  const toast = useToast();
  const [round, setRound] = useState(0);
  return (
    <div className="max-w-3xl">
      <PageHeader title="My account" description={<span className="flex flex-wrap items-center gap-2">{user.email}, {label(user.role)}<Status value={user.verified ? 'VERIFIED' : 'UNVERIFIED'} /></span>} />
      <div className="space-y-5">
        <Panel title="Profile"><Form submit="Save profile" initial={{ ...user, language: user.language ?? '' }} onSubmit={async (v) => { await send('PATCH', '/auth/profile', v); if (v.language) chooseLanguage(v.language); await refresh(); toast('Profile saved'); }} fields={[{ name: 'fullName', label: 'Full name', required: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'language', label: 'Language', type: 'select', options: languageOptions, placeholder: 'Same as organization' }]} /></Panel>
        <Panel title="On this computer"><div className="space-y-5"><div className="flex flex-wrap items-center gap-4"><LanguagePicker className="control w-auto" /><ThemeToggle className="bg-sunken" /></div><CalmToggle /></div></Panel>
        <Panel title="Keyboard shortcuts"><dl className="grid gap-x-10 gap-y-2.5 sm:grid-cols-2">{SHORTCUTS.map(([keys, name]) => <div key={keys} className="flex items-center justify-between gap-4"><dt className="text-ink">{t(name)}</dt><dd dir="ltr" className="rounded-lg bg-sunken px-2.5 py-1 text-[13.5px] font-semibold text-body">{keys}</dd></div>)}</dl></Panel>
        <Panel title="Password"><Form key={round} submit="Change password" onSubmit={async (v) => { await send('POST', '/auth/change-password', v); toast('Password changed'); setRound(round + 1); }} fields={[{ name: 'currentPassword', label: 'Current password', type: 'password', required: true, autoComplete: 'current-password' }, { name: 'password', label: 'New password', type: 'password', required: true, autoComplete: 'new-password', hint: 'At least 10 characters, with a letter and a number.' }]} /></Panel>
      </div>
    </div>
  );
}
