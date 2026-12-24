import { SYMBOL } from './logo-path.ts';

/** A red cell with a bridge across it. The outline comes from brand-assets. */
export function Mark({ className = 'size-9' }: { className?: string }) {
  return <svg viewBox="0 0 64 64" className={className} aria-hidden><circle cx="32" cy="32" r="31.4" fill="#fff" /><path d={SYMBOL} fill="#d93045" /></svg>;
}
export function Logo({ name, onDark }: { name: string; onDark?: boolean }) {
  return <span className={`wide inline-flex items-center gap-2.5 text-[19px] ${onDark ? 'text-white' : 'text-ink'}`}><Mark />{name}</span>;
}
