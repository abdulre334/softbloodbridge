import { AlertTriangle, Check, ChevronLeft, CircleAlert, Loader2, Siren, X, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, useSearchParams, type LinkProps } from 'react-router-dom';
import { ApiError } from '../lib/api.ts';
import { label, t } from '../lib/i18n.ts';
import { useSession } from '../lib/session.tsx';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/* ── Buttons ── */
type Variant = 'primary' | 'danger' | 'secondary' | 'ghost' | 'onNavy';
const variants: Record<Variant, string> = {
  primary: 'bg-primary text-white dark:text-[#0d1c2f] hover:bg-primary-hover', danger: 'bg-red text-white hover:bg-red-dark',
  secondary: 'bg-sunken text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:shadow-[inset_0_0_0_1px_var(--control)]', ghost: 'text-ink hover:bg-ink/6', onNavy: 'bg-white/12 text-white backdrop-blur-sm hover:bg-white/22',
};
const buttonClass = (variant: Variant, size: 'sm' | 'md' | 'lg') => cx(
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-colors disabled:opacity-55', variants[variant],
  size === 'sm' ? 'min-h-9 px-4 text-sm' : size === 'lg' ? 'min-h-14 px-7 text-[17px]' : 'min-h-11 px-5 text-[15px]');
interface Look { variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon }

export function Button({ variant = 'primary', size = 'md', icon: Icon, busy, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & Look & { busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled} className={cx(buttonClass(variant, size), className)}>
      {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : Icon && <Icon size={16} aria-hidden />}{typeof children === 'string' ? t(children) : children}
    </button>
  );
}
export function ButtonLink({ variant = 'primary', size = 'md', icon: Icon, children, className, ...rest }: LinkProps & Look) {
  return <Link {...rest} className={cx(buttonClass(variant, size), className)}>{Icon && <Icon size={16} aria-hidden />}{typeof children === 'string' ? t(children) : children}</Link>;
}
export function IconButton({ icon: Icon, label: name, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return <button type="button" title={t(name)} aria-label={t(name)} {...rest} className={cx('grid size-11 shrink-0 place-items-center rounded-full hover:bg-ink/6 disabled:opacity-40', className)}><Icon size={18} aria-hidden /></button>;
}

/* ── Status ── */
type Tone = 'good' | 'warn' | 'bad' | 'info' | 'plain';
const TONES: Record<string, Tone> = {
  AVAILABLE: 'good', PASSED: 'good', VERIFIED: 'good', ACTIVE: 'good', FULFILLED: 'good', RECEIVED: 'good', CLEARED: 'good', ACCEPTED: 'good', COMPATIBLE: 'good', GOOD: 'good',
  QUARANTINED: 'warn', PENDING: 'warn', IN_PROGRESS: 'warn', UNVERIFIED: 'warn', NOT_REVIEWED: 'warn', PARTIALLY_FULFILLED: 'warn', LIMITED: 'warn', URGENT: 'warn', RESULTED: 'warn', INDETERMINATE: 'warn', UNDER_REVIEW: 'info',
  EXPIRED: 'bad', FAILED: 'bad', REJECTED: 'bad', SUSPENDED: 'bad', DEFERRED: 'bad', EMERGENCY: 'bad', POSITIVE: 'bad', INCOMPATIBLE: 'bad', LOW: 'bad',
  RESERVED: 'info', IN_TRANSIT: 'info', APPROVED: 'info', DISPATCHED: 'info',
};
const toneClass: Record<Tone, string> = { good: 'bg-green-soft text-green-ink', warn: 'bg-amber-soft text-amber-ink', bad: 'bg-red-soft text-red-ink', info: 'bg-blue-soft text-blue-ink', plain: 'bg-sunken text-body' };
const dot: Record<Tone, string> = { good: 'bg-green', warn: 'bg-[#e0a32c]', bad: 'bg-red', info: 'bg-[#3d86c9]', plain: 'bg-control' };
/** A dot and a word. Only an emergency gets a solid block, so it stays the loudest thing on the page. */
export function Status({ value, text }: { value: string; text?: string }) {
  const words = text ? t(text) : label(value);
  if (value === 'EMERGENCY') return <span className="inline-flex items-center gap-1.5 rounded-full bg-red px-3 py-1 text-[13px] leading-4 font-semibold whitespace-nowrap text-white"><Siren size={13} aria-hidden />{words}</span>;
  return <span className="inline-flex items-center gap-2 text-[14px] font-medium whitespace-nowrap text-ink"><span className={cx('size-2.5 shrink-0 rounded-full', dot[TONES[value] ?? 'plain'])} aria-hidden />{words}</span>;
}

/** Blood group as a solid tile. Rh negative is outlined, because mixing the two up is the costly mistake. */
export function GroupTag({ group }: { group: string | null | undefined }) {
  if (!group) return <span className="text-muted">{t('Unknown')}</span>;
  return <span dir="ltr" className={cx('abo inline-grid h-8 min-w-11 place-items-center rounded-[9px] px-2 text-[19px] leading-none', group.endsWith('-') ? 'bg-surface text-ink shadow-[inset_0_0_0_2px_var(--ink)]' : 'bg-ink text-surface')}><span className="sr-only">{group}</span><span aria-hidden>{group.replace('-', '−')}</span></span>;
}

/* ── Layout ── */
export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  const text = typeof title === 'string' ? t(title) : undefined;
  const { config } = useSession();
  useEffect(() => { if (text) document.title = `${text} | ${config.platformName}`; }, [text, config.platformName]);
  return (
    <header className="mb-7">
      {back && <Link to={back.to} className="mb-3 inline-flex items-center gap-1 text-[14.5px] font-medium text-muted hover:text-ink"><ChevronLeft size={17} className="rtl:rotate-180" aria-hidden />{t(back.label)}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0"><h1 className="wide text-[clamp(1.75rem,3.2vw,2.6rem)] leading-[1.05]">{text ?? title}</h1>{description && <div className="mt-2.5 max-w-[64ch] text-[16px] text-muted">{typeof description === 'string' ? t(description) : description}</div>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}
export function Panel({ title, action, children, className, flush }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx('panel min-w-0 overflow-hidden', className)}>
      {title && <div className="flex min-h-15 items-center justify-between gap-3 px-6 pt-3.5 pb-1.5"><h2 className="text-[17px]">{t(title)}</h2>{action}</div>}
      <div className={flush ? '' : title ? 'px-6 pt-2 pb-6' : 'p-6'}>{children}</div>
    </section>
  );
}
export function Details({ items }: { items: [string, ReactNode][] }) {
  return <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{items.map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-[13.5px] text-muted">{t(name)}</dt><dd className="mt-0.5 font-medium break-words text-ink">{value ?? '–'}</dd></div>)}</dl>;
}
export function Notice({ tone = 'info', title, children }: { tone?: 'info' | 'warn' | 'bad'; title?: string; children: ReactNode }) {
  return <div role={tone === 'bad' ? 'alert' : undefined} className={cx('flex gap-3 rounded-2xl px-4 py-3.5 text-[14.5px]', toneClass[tone])}><AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden /><div className="min-w-0">{title && <p className="font-semibold">{t(title)}</p>}{typeof children === 'string' ? t(children) : children}</div></div>;
}
export function Tabs({ tabs, param = 'view' }: { tabs: { value: string; label: string }[]; param?: string }) {
  const [params, setParams] = useSearchParams();
  const active = params.get(param) ?? tabs[0]!.value;
  return (
    <div className="no-bar mb-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-ink/6 p-1" role="group">
      {tabs.map((x) => <button key={x.value} type="button" aria-pressed={active === x.value} onClick={() => setParams({ [param]: x.value })} className={cx('min-h-10 rounded-full px-5 font-semibold whitespace-nowrap', active === x.value ? 'bg-surface text-ink shadow-[0_1px_4px_rgb(13_28_47/0.14)]' : 'text-muted hover:text-ink')}>{t(x.label)}</button>)}
    </div>
  );
}
export const useTab = (fallback: string, param = 'view') => useSearchParams()[0].get(param) ?? fallback;

/* ── Loading, empty and error states ── */
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <div role="status" aria-label={t('Loading')} className="space-y-3 p-6">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-5" style={{ width: `${92 - ((i * 17) % 40)}%` }} />)}</div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-12 text-center"><svg viewBox="0 0 100 152" className="mb-4 h-20 opacity-70" aria-hidden><path d="M22 22C22 16 26 13 32 13H68C74 13 78 16 78 22V28C84 31 88 37 88 45V104C88 117 79 126 66 126H34C21 126 12 117 12 104V45C12 37 16 31 22 28Z" fill="var(--sunken)" stroke="var(--control)" strokeWidth="2.5" strokeDasharray="5 5" /><path d="M34 128v10M66 128v10M50 128v18" stroke="var(--control)" strokeWidth="4" strokeLinecap="round" /></svg><p className="text-[17px] font-semibold text-ink">{t(title)}</p>{children && <div className="mt-1.5 max-w-[48ch] text-muted">{typeof children === 'string' ? t(children) : children}</div>}{action && <div className="mt-4">{action}</div>}</div>;
}
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  const missing = error instanceof ApiError && error.status === 404;
  return <div role="alert" className="flex flex-col items-center px-6 py-12 text-center"><CircleAlert size={28} className="mb-3 text-red-ink" aria-hidden /><p className="font-semibold text-ink">{t(missing ? 'Not found' : 'This could not be loaded')}</p><p className="mt-1 max-w-[52ch] text-muted">{errorText(error)}</p>{retry && !missing && <Button variant="secondary" className="mt-4" onClick={retry}>Try again</Button>}</div>;
}
export const errorText = (e: unknown) => {
  if (!(e instanceof ApiError)) return t('Something went wrong. Try again.');
  const details = Object.values(e.fields);
  return details.length ? `${t(e.message)} ${details.join(' ')}` : t(e.message);
};

/* ── Dialog ── */
export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} className={cx('m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-[26px] bg-surface p-0 text-body shadow-2xl', wide ? 'max-w-3xl' : 'max-w-lg')}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 bg-surface pt-5 pb-3 ps-7 pe-4"><h2 id={id} className="text-[22px]">{t(title)}</h2><IconButton icon={X} label="Close" onClick={onClose} /></div>
      <div className="px-7 pt-2 pb-7">{children}</div>
    </dialog>
  );
}

/* ── Toasts ── */
const ToastContext = createContext<(text: string, tone?: 'good' | 'bad') => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; tone: 'good' | 'bad' }[]>([]);
  const dismiss = (id: number) => setItems((all) => all.filter((x) => x.id !== id));
  const show = useCallback((text: string, tone: 'good' | 'bad' = 'good') => {
    const id = Date.now() + Math.random();
    setItems((all) => [...all.slice(-2), { id, text, tone }]);
    setTimeout(() => dismiss(id), tone === 'bad' ? 9000 : 4500);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="fixed inset-x-4 bottom-20 z-50 lg:bottom-4 flex flex-col items-end gap-2 sm:start-auto">
        {items.map((x) => <div key={x.id} className="flex w-full max-w-sm items-center gap-3 rounded-full bg-[#0e1f33] py-1 ps-5 pe-1 text-white shadow-xl ring-1 ring-white/15">{x.tone === 'good' ? <Check size={18} className="shrink-0 text-[#5fd8a9]" aria-hidden /> : <CircleAlert size={18} className="shrink-0 text-[#ff8f9d]" aria-hidden />}<span className="grow text-[14.5px]">{t(x.text)}</span><IconButton icon={X} label="Dismiss" className="text-white hover:bg-white/10" onClick={() => dismiss(x.id)} /></div>)}
      </div>
    </ToastContext.Provider>
  );
}
