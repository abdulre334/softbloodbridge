import { useQuery } from '@tanstack/react-query';
import { BLOOD_GROUPS, COMPONENTS } from '../../../shared/domain.ts';
import { options, type Option } from '../../components/form.tsx';
import { Button, Dialog, Notice, useToast } from '../../components/ui.tsx';
import { get } from '../../lib/api.ts';
import { countryName, dateTime } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';

export const groupOptions: Option[] = BLOOD_GROUPS.map((g) => ({ value: g, label: g }));
export const componentOptions = () => options(COMPONENTS);

interface Entry { id: string; name: string; type: string; city: string; country: string }
/** Approved organizations for a picker. */
export function useOrganizations(types: string, exclude?: string): Option[] {
  const q = useQuery({ queryKey: ['org-directory', types], queryFn: () => get<Entry[]>(`/organization/directory?type=${types}`), staleTime: 300_000 });
  return (q.data ?? []).filter((o) => o.id !== exclude).map((o) => ({ value: o.id, label: `${o.name} (${label(o.type)}, ${o.city}, ${countryName(o.country)})` }));
}
export function useDepartments(enabled = true): Option[] {
  const q = useQuery({ queryKey: ['departments'], queryFn: () => get<{ id: string; name: string; active: boolean }[]>('/organization/departments'), enabled });
  return (q.data ?? []).filter((d) => d.active).map((d) => ({ value: d.id, label: d.name }));
}

export interface Event { id: number | string; title: string; when: string; detail?: string | null }
/** Append-only history, oldest first. */
export function Timeline({ events }: { events: Event[] }) {
  return (
    <ol className="relative ms-1.5 border-s-2 border-line">{events.map((e, i) => (
      <li key={e.id} className="relative ps-6 pb-5 last:pb-0"><span className={`absolute -start-[7px] top-1.5 size-3 rounded-full border-2 ${i === events.length - 1 ? 'border-red bg-red' : 'border-control bg-surface'}`} aria-hidden /><p className="font-medium text-ink">{e.title}</p><p className="text-sm text-muted">{dateTime(e.when)}{e.detail && `, ${e.detail}`}</p></li>
    ))}</ol>
  );
}

/** Shows a one-time link exactly once, with a copy button. */
export function CodeDialog({ title, code, expiresAt, note, onClose }: { title: string; code: string; expiresAt: string; note: string; onClose: () => void }) {
  const toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); toast('Code copied'); } catch { toast('Select the code and copy it by hand.', 'bad'); }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{t(note)}</p>
      <output aria-label={t('One-time code')} dir="ltr" className="figure my-5 block rounded-2xl bg-sunken px-4 py-5 text-center text-[26px] text-ink select-all">{code}</output>
      <Notice tone="warn">{`${t('This code is shown only once. It works until')} ${dateTime(expiresAt)}.`}</Notice>
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Close</Button><Button onClick={copy}>Copy code</Button></div>
    </Dialog>
  );
}
