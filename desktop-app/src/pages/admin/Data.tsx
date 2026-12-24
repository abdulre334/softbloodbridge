import { useQuery } from '@tanstack/react-query';
import { DatabaseBackup, FolderOpen, Save } from 'lucide-react';
import { useState } from 'react';
import { Button, Details, Dialog, Empty, errorText, Failure, Notice, PageHeader, Panel, Skeleton, useToast } from '../../components/ui.tsx';
import { appInfo, native } from '../../lib/api.ts';
import { dateTime, number, relative } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useRestore } from '../auth/Links.tsx';

const size = (bytes: number) => (bytes < 1_048_576 ? `${number(Math.ceil(bytes / 1024))} KB` : `${number(Math.round(bytes / 104_857.6) / 10)} MB`);
export default function Data() {
  const toast = useToast();
  const [chosen, setChosen] = useState<string | null | undefined>();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['app-info'], queryFn: appInfo });
  const restore = useRestore();
  if (q.isPending) return <Skeleton rows={7} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const i = q.data;
  if (i.demo) return <><PageHeader title="Backup and restore" /><Empty title="Demo data is not backed up">Leave the demo to work with your own records.</Empty></>;
  const act = async (work: () => Promise<unknown>, done?: string) => { setBusy(true); try { const r = await work(); if (done && r !== null) toast(done); await q.refetch(); } catch (e) { toast(errorText(e), 'bad'); } finally { setBusy(false); } };
  const options = (o: { daily?: boolean; keep?: number; changeFolder?: boolean }) => act(() => native('backup_options', { daily: o.daily ?? i.options!.dailyBackup, keep: o.keep ?? i.options!.keepBackups, changeFolder: Boolean(o.changeFolder) }));
  const latest = i.backups?.[0];
  return (
    <div className="max-w-4xl">
      <PageHeader title="Backup and restore" description="A backup is one file with every record on this computer. Keep a copy on another drive." actions={<><Button variant="secondary" className="bg-surface" icon={Save} busy={busy} onClick={() => act(() => native('backup_now', { choose: true }), 'Backup saved')}>Save a copy as</Button><Button icon={DatabaseBackup} busy={busy} onClick={() => act(() => native('backup_now', { choose: false }), 'Backup saved')}>Back up now</Button></>} />
      <div className="space-y-5">
        {i.backupProblem && <Notice tone="bad" title="The last automatic backup failed">{i.backupProblem}</Notice>}
        {!latest && <Notice tone="warn">There is no backup yet. Make the first one now.</Notice>}
        <Panel title="Automatic backup"><div className="space-y-5">
          <label className="flex items-start gap-3"><input type="checkbox" checked={i.options!.dailyBackup} disabled={busy} onChange={(e) => options({ daily: e.target.checked })} className="mt-0.5 size-5 shrink-0 accent-[#d93045]" /><span className="text-ink">{t('Make a backup once a day while the program is open.')}</span></label>
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4"><label className="text-sm"><span className="mb-1.5 block font-semibold text-ink">{t('Keep the newest')}</span><select className="control w-auto" value={i.options!.keepBackups} disabled={busy} onChange={(e) => options({ keep: Number(e.target.value) })}>{[7, 14, 30, 90, 365].map((n) => <option key={n} value={n}>{number(n)}</option>)}</select></label>
            <div className="min-w-0 grow"><p className="mb-1.5 text-sm font-semibold text-ink">{t('Backup folder')}</p><p className="font-medium break-all text-body" dir="ltr">{i.backupFolder}</p></div><div className="flex gap-2"><Button size="sm" variant="secondary" disabled={busy} onClick={() => options({ changeFolder: true })}>Change folder</Button><Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => native('open_place', { place: 'backups' })}>Open</Button></div></div>
        </div></Panel>
        <Panel title="Backups in this folder" flush action={<Button size="sm" variant="ghost" onClick={() => setChosen(null)}>Restore another file</Button>}>
          {!i.backups?.length ? <Empty title="No backups here yet" /> : <ul className="max-h-120 divide-y divide-line overflow-y-auto pb-2">{i.backups.map((b) => <li key={b.name} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-6 py-3"><span className="min-w-52 grow"><span className="block font-medium text-ink">{dateTime(new Date(b.at).toISOString())}</span><span className="text-sm text-muted">{relative(new Date(b.at).toISOString())}, {t(b.name.startsWith('auto-') ? 'automatic' : b.name.startsWith('before-') ? 'safety copy' : 'made by hand')}</span></span><span className="figure text-[15px] text-body">{size(b.size)}</span><Button size="sm" variant="ghost" onClick={() => setChosen(b.name)}>Restore</Button></li>)}</ul>}
        </Panel>
        <Panel title="About this installation" action={<Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => native('open_place', { place: 'logs' })}>Open the log folder</Button>}><Details items={[['Version', i.version], ['Records are stored in', <span dir="ltr" className="break-all">{i.folder}</span>]]} /><p className="mt-5 text-muted">{t('Records and backups are not encrypted by this program. Turn on BitLocker or device encryption in Windows, and give each person their own Windows account.')}</p></Panel>
      </div>
      {chosen !== undefined && (
        <Dialog title="Restore a backup" onClose={() => setChosen(undefined)}>
          <p>{t('All records on this computer are replaced by the records in the backup. A safety copy of the current records is saved first. Everyone has to log in again.')}</p>
          <p className="mt-4 font-semibold text-ink">{chosen ?? t('You choose the file in the next step.')}</p>
          <div className="mt-6 flex justify-end gap-2"><Button variant="secondary" onClick={() => setChosen(undefined)}>Cancel</Button><Button variant="danger" busy={restore.isPending} onClick={() => restore.mutate(chosen, { onSettled: () => setChosen(undefined) })}>Restore</Button></div>
        </Dialog>
      )}
    </div>
  );
}
