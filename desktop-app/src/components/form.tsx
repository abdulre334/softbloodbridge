import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { BLOOD_GROUPS, COMPONENTS, COUNTRY_CODES } from '../../shared/domain.ts';
import { ApiError } from '../lib/api.ts';
import { countryName } from '../lib/format.ts';
import { label as valueLabel, t } from '../lib/i18n.ts';
import { Button, cx, Dialog, errorText, Notice, useToast } from './ui.tsx';

export interface Option { value: string; label: string }
export type Values = Record<string, any>;
export interface FieldDef {
  name: string; label: string;
  type?: 'text' | 'email' | 'tel' | 'url' | 'password' | 'number' | 'date' | 'datetime-local' | 'textarea' | 'select' | 'checkbox' | 'country' | 'group' | 'component' | 'heading' | 'custom';
  options?: Option[]; placeholder?: string; required?: boolean; hint?: string; full?: boolean; min?: number | string; max?: number | string; step?: number | string; autoComplete?: string;
  show?: (values: Values) => boolean;
  /** For type "custom". */
  render?: (value: any, set: (v: any) => void, error?: string) => ReactNode;
}
export const options = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: valueLabel(value) }));

function Field({ field, value, set, error }: { field: FieldDef; value: any; set: (v: any) => void; error?: string }) {
  const id = useId();
  const type = field.type ?? 'text';
  const describe = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const common = { id, name: field.name, required: field.required, 'aria-invalid': Boolean(error), 'aria-describedby': describe };
  const messages = <>{field.hint && <p id={`${id}-hint`} className="mt-1 text-sm text-muted">{t(field.hint)}</p>}{error && <p id={`${id}-error`} className="mt-1 text-sm font-medium text-red-ink">{t(error)}</p>}</>;
  if (type === 'heading') return <h3 className="mt-4 text-[18px] sm:col-span-2">{t(field.label)}</h3>;
  if (type === 'custom') return <div className="sm:col-span-2">{field.render!(value, set, error)}{messages}</div>;
  if (type === 'checkbox') {
    return <div className="sm:col-span-2"><label className="flex items-start gap-3"><input {...common} type="checkbox" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[#d93045]" /><span className="text-ink">{t(field.label)}</span></label><div className="ps-7">{messages}</div></div>;
  }
  const list = type === 'country' ? countries() : type === 'group' ? BLOOD_GROUPS.map((g) => ({ value: g, label: g })) : type === 'component' ? options(COMPONENTS) : field.options;
  return (
    <div className={cx('min-w-0', (field.full || type === 'textarea') && 'sm:col-span-2')}>
      <label htmlFor={id} className="mb-1.5 block text-[14.5px] font-semibold text-ink">{t(field.label)}{!field.required && <span className="font-normal text-muted"> ({t('optional')})</span>}</label>
      {list ? (
        <select {...common} value={value ?? ''} onChange={(e) => set(e.target.value)} className="control"><option value="">{t(field.placeholder ?? (field.required ? 'Choose' : 'Not set'))}</option>{list.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}</select>
      ) : type === 'textarea' ? (
        <textarea {...common} rows={3} value={value ?? ''} placeholder={field.placeholder} onChange={(e) => set(e.target.value)} className="control" />
      ) : (
        <input {...common} type={type} value={value ?? ''} placeholder={field.placeholder} min={field.min} max={field.max} step={type === 'number' ? (field.step ?? 'any') : undefined} autoComplete={field.autoComplete} dir={['email', 'tel', 'url'].includes(type) ? 'ltr' : undefined} onChange={(e) => set(e.target.value)} className="control" />
      )}
      {messages}
    </div>
  );
}
let countryCache: { lang: string; list: Option[] } | null = null;
function countries() {
  const lang = document.documentElement.lang;
  if (countryCache?.lang !== lang) countryCache = { lang, list: COUNTRY_CODES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label, lang)) };
  return countryCache.list;
}

export interface FormProps { fields: FieldDef[]; initial?: Values; submit: string; onSubmit: (values: Values) => Promise<unknown>; onCancel?: () => void; danger?: boolean; intro?: ReactNode; disabled?: boolean }
/** Builds a labelled, accessible form from a field list and shows server validation next to each field. */
export function Form({ fields, initial, submit, onSubmit, onCancel, danger, intro, disabled }: FormProps) {
  const [values, setValues] = useState<Values>(() => ({ ...initial }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  const visible = useMemo(() => fields.filter((f) => !f.show || f.show(values)), [fields, values]);

  async function handle(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErrors({}); setGeneral('');
    try {
      await onSubmit(values);
    } catch (err) {
      const known = err instanceof ApiError ? err.fields : {};
      const here = Object.fromEntries(Object.entries(known).filter(([k]) => visible.some((f) => f.name === k)));
      const elsewhere = Object.entries(known).filter(([k]) => !(k in here)).map(([k, v]) => (k === '_' ? v : `${valueLabel(k.split('.').pop()!)}: ${v}`));
      setErrors(here);
      if (!Object.keys(here).length || elsewhere.length) setGeneral(elsewhere.length ? elsewhere.join(' ') : errorText(err));
      requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    } finally { setBusy(false); }
  }
  return (
    <form ref={ref} onSubmit={handle} className="space-y-5">
      {intro}
      {general && <Notice tone="bad">{general}</Notice>}
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">{visible.map((f) => <Field key={f.name} field={f} value={values[f.name]} error={errors[f.name]} set={(v) => setValues((all) => ({ ...all, [f.name]: v }))} />)}</div>
      <div className="flex flex-wrap justify-end gap-2 pt-1">{onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}<Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy} disabled={disabled}>{submit}</Button></div>
    </form>
  );
}

export interface FormDialogProps extends Omit<FormProps, 'onCancel'> { title: string; onClose: () => void; done?: string; wide?: boolean }
/** A form in a dialog. On success it refreshes every screen that is open and shows a message. */
export function FormDialog({ title, onClose, done, wide, onSubmit, ...form }: FormDialogProps) {
  const client = useQueryClient();
  const toast = useToast();
  return (
    <Dialog title={title} onClose={onClose} wide={wide}>
      <Form {...form} onCancel={onClose} onSubmit={async (v) => { await onSubmit(v); onClose(); if (done) toast(done); await client.invalidateQueries(); }} />
    </Dialog>
  );
}
