import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getPage, query } from '../lib/api.ts';
import { number } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import type { Option } from './form.tsx';
import { Button, cx, Empty, Failure, IconButton } from './ui.tsx';

export interface Column<T> { header: string; cell: (row: T) => ReactNode; end?: boolean; sort?: string; hide?: 'sm' | 'md' | 'lg' }
interface Props<T> {
  endpoint: string; columns: Column<T>[]; rowLink?: (row: T) => string | null; fixed?: Record<string, string | undefined>;
  search?: string; filters?: { name: string; label: string; options?: Option[]; type?: 'text' | 'date' }[]; empty: { title: string; text?: string; action?: ReactNode }; pageSize?: number;
}
const hidden = { sm: 'max-sm:hidden', md: 'max-md:hidden', lg: 'max-lg:hidden' };

/** Search, filters and page number live in the address bar, so a view can be bookmarked and "back" works. */
export function DataTable<T extends { id: string | number }>({ endpoint, columns, rowLink, fixed, search, filters = [], empty, pageSize = 20 }: Props<T>) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const page = Number(params.get('page')) || 1;
  const q = params.get('q') ?? '';
  const [typed, setTyped] = useState(q);
  useEffect(() => setTyped(q), [q]);
  const change = (name: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(name, value); else next.delete(name);
    if (name !== 'page') next.delete('page');
    return next;
  }, { replace: true });
  useEffect(() => {
    if (typed === q) return;
    const timer = setTimeout(() => change('q', typed), 300);
    return () => clearTimeout(timer);
  });

  const sort = params.get('sort') ?? '';
  const active = Object.fromEntries(filters.map((f) => [f.name, params.get(f.name) ?? '']));
  const path = `${endpoint}${query({ ...active, ...fixed, q: search ? q : '', sort, page, pageSize })}`;
  const result = useQuery({ queryKey: ['list', path], queryFn: () => getPage<T>(path), placeholderData: keepPreviousData });
  const filtered = Boolean(q || Object.values(active).some(Boolean));
  const pages = result.data ? Math.max(1, Math.ceil(result.data.total / pageSize)) : 1;

  return (
    <div className="panel min-w-0 overflow-hidden">
      {(search || filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-2.5 p-4 sm:p-5">
          {search && <label className="relative min-w-52 grow sm:max-w-sm"><span className="sr-only">{t(search)}</span><Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t(search)} className="control ps-9" /></label>}
          {filters.map((f) => f.options
            ? <select key={f.name} aria-label={t(f.label)} value={active[f.name]} onChange={(e) => change(f.name, e.target.value)} className="control w-auto max-sm:grow"><option value="">{t(f.label)}</option>{f.options.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}</select>
            : <input key={f.name} type={f.type ?? 'text'} aria-label={t(f.label)} placeholder={t(f.label)} title={t(f.label)} value={active[f.name]} onChange={(e) => change(f.name, e.target.value)} className="control w-auto max-sm:grow" />)}
          {filtered && <Button variant="ghost" size="sm" onClick={() => { setTyped(''); setParams((old) => { const next = new URLSearchParams(old); for (const n of ['q', 'page', ...filters.map((f) => f.name)]) next.delete(n); return next; }); }}>Clear filters</Button>}
        </div>
      )}
      {result.isPending ? <TableSkeleton columns={columns.length} />
        : result.isError ? <Failure error={result.error} retry={() => result.refetch()} />
        : result.data.data.length === 0 ? (filtered ? <Empty title="No matches">Try fewer filters or a different search.</Empty> : <Empty title={empty.title} action={empty.action}>{empty.text}</Empty>)
        : (
          <div className={cx('relative overflow-x-auto', result.isPlaceholderData && 'opacity-60')}>
            <table className="w-full text-[15px] max-sm:block">
              <thead className="max-sm:sr-only"><tr>{columns.map((c) => <th key={c.header} scope="col" className={cx('border-b border-line px-3 pt-4 pb-3 text-[13.5px] font-medium whitespace-nowrap text-muted first:ps-6 last:pe-6', c.end ? 'text-end' : 'text-start', c.hide && hidden[c.hide])} aria-sort={!c.sort || !sort.startsWith(`${c.sort}:`) ? undefined : sort.endsWith(':desc') ? 'descending' : 'ascending'}>{c.sort ? <SortButton name={c.header} state={sort.startsWith(`${c.sort}:`) ? (sort.endsWith(':desc') ? 'desc' : 'asc') : null} onClick={() => change('sort', sort === `${c.sort}:asc` ? `${c.sort}:desc` : sort === `${c.sort}:desc` ? '' : `${c.sort}:asc`)} /> : t(c.header)}</th>)}</tr></thead>
              <tbody className="max-sm:block">{result.data.data.map((row) => {
                const to = rowLink?.(row);
                return (
                  <tr key={row.id} className={cx('border-b border-line last:border-0 max-sm:block max-sm:px-4 max-sm:py-3', to && 'cursor-pointer hover:bg-sunken')}
                    onClick={to ? (e) => { if (!(e.target as HTMLElement).closest('a,button,select,input') && !getSelection()?.toString()) navigate(to); } : undefined}>
                    {columns.map((c, i) => <td key={c.header} data-label={i ? t(c.header) : ''} className={cx('px-3 py-3.5 align-middle first:ps-6 last:pe-6 max-sm:flex max-sm:items-start max-sm:justify-between max-sm:gap-4 max-sm:px-0 max-sm:py-1 max-sm:before:text-sm max-sm:before:text-muted max-sm:before:content-[attr(data-label)] max-sm:first:block', c.end && 'text-end', c.hide && hidden[c.hide])}>{c.cell(row)}</td>)}
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      {result.data && result.data.total > 0 && (
        <nav aria-label={t('Pages')} className="flex items-center justify-between gap-3 border-t border-line px-6 py-2 text-sm text-muted">
          <span>{number((page - 1) * pageSize + 1)}–{number(Math.min(page * pageSize, result.data.total))} {t('of')} {number(result.data.total)}</span>
          <span className="flex items-center"><IconButton icon={ChevronLeft} label="Previous page" disabled={page <= 1} onClick={() => change('page', String(page - 1))} className="rtl:rotate-180" /><span className="px-1">{number(page)} / {number(pages)}</span><IconButton icon={ChevronRight} label="Next page" disabled={page >= pages} onClick={() => change('page', String(page + 1))} className="rtl:rotate-180" /></span>
        </nav>
      )}
    </div>
  );
}
function SortButton({ name, state, onClick }: { name: string; state: 'asc' | 'desc' | null; onClick: () => void }) {
  const Icon = state === 'asc' ? ArrowUp : state === 'desc' ? ArrowDown : ArrowUpDown;
  return <button type="button" onClick={onClick} className={cx('inline-flex items-center gap-1.5 hover:text-ink', state && 'text-ink')}>{t(name)}<Icon size={14} className={state ? '' : 'opacity-50'} aria-hidden /></button>;
}
function TableSkeleton({ columns }: { columns: number }) {
  return <div role="status" aria-label={t('Loading')} className="divide-y divide-line">{Array.from({ length: 7 }, (_, r) => <div key={r} className="flex gap-6 px-4 py-4">{Array.from({ length: Math.min(columns, 5) }, (_, c) => <div key={c} className="skeleton h-4 flex-1" />)}</div>)}</div>;
}
