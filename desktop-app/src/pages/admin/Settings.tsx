import { useQuery } from '@tanstack/react-query';
import { Form, type Values } from '../../components/form.tsx';
import { Failure, PageHeader, Panel, Skeleton, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { useSession } from '../../lib/session.tsx';
import { dateFormatOptions, languageOptions, zoneOptions } from '../app/Organization.tsx';

export default function Settings() {
  const toast = useToast();
  const { refresh } = useSession();
  const q = useQuery({ queryKey: ['platform-settings'], queryFn: () => get<Values>('/platform/settings') });
  if (q.isPending) return <Skeleton rows={8} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Platform settings" />
      <Panel><Form submit="Save settings" initial={q.data} onSubmit={async (v) => { await send('PUT', '/platform/settings', v); await refresh(); toast('Settings saved'); }} fields={[
        { name: 'platformName', label: 'Name shown in the program', required: true }, { name: 'supportEmail', label: 'Support email', type: 'email' }, { name: 'h1', label: 'Defaults for new organizations', type: 'heading' }, { name: 'defaultTimezone', label: 'Time zone', type: 'select', options: zoneOptions(), required: true }, { name: 'defaultLanguage', label: 'Language', type: 'select', options: languageOptions, required: true }, { name: 'defaultDateFormat', label: 'Date format', type: 'select', options: dateFormatOptions, required: true },
        { name: 'h2', label: 'Access', type: 'heading' }, { name: 'allowRegistration', label: 'Donors and patients can register.', type: 'checkbox' }, { name: 'allowOrganizationRegistration', label: 'Organizations can register. You approve each one.', type: 'checkbox' }, { name: 'publicEmergencyBoard', label: 'Show verified emergency requests to donors and patients.', type: 'checkbox' }, { name: 'h3', label: 'Shared computers', type: 'heading' }, { name: 'autoLockMinutes', label: 'Lock after minutes without use', type: 'number', min: 0, max: 480, step: 1, required: true, hint: '0 turns the lock off.' }, { name: 'sessionHours', label: 'Log people out after (hours)', type: 'number', min: 1, max: 168, step: 1, required: true },
      ]} /></Panel>
    </div>
  );
}
