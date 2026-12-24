import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { cx } from './ui.tsx';

interface Hit { kind: string; id: string; title: string; detail: string; to: string }

/** Ctrl+K from anywhere. A barcode scanner works too: it types the number and presses Enter. */
export function QuickSearch({ pages, records }: { pages: { label: string; to: string }[]; records: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); setOpen(true); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('Search or scan a number')} className="flex min-h-11 items-center gap-2 rounded-full bg-surface text-muted hover:text-ink max-md:size-10 max-md:justify-center md:w-64 md:px-4">
        <Search size={17} aria-hidden /><span className="grow text-start text-[14.5px] max-md:hidden">{t(records ? 'Search or scan a number' : 'Go to a page')}</span><kbd className="font-sans text-xs max-md:hidden" dir="ltr">Ctrl K</kbd>
      </button>
      {open && <Box pages={pages} records={records} onClose={() => setOpen(false)} />}
    </>
  );
}

function Box({ pages, records, onClose }: { pages: { label: string; to: string }[]; records: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const [pressed, setPressed] = useState(false);
  useEffect(() => { const d = dialog.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => { const timer = setTimeout(() => setTerm(text.trim()), 150); return () => clearTimeout(timer); }, [text]);
  const q = useQuery({ queryKey: ['search', term], queryFn: () => get<Hit[]>(`/search?q=${encodeURIComponent(term)}`), enabled: records && term.length >= 2 });
  const fresh = term === text.trim() && (!q.isFetching || !records || term.length < 2);
  const matching = pages.filter((p) => !text.trim() || t(p.label).toLowerCase().includes(text.trim().toLowerCase()));
  const hits: Hit[] = [...(term.length >= 2 && fresh ? (q.data ?? []) : []), ...matching.map((p) => ({ kind: 'Page', id: p.to, title: t(p.label), detail: '', to: p.to }))];
  const go = (hit?: Hit) => { if (hit) { onClose(); navigate(hit.to); } };
  // Enter pressed before the answer arrived (scanners are fast): open the first result when it does.
  useEffect(() => { if (pressed && fresh) { setPressed(false); go(hits[0]); } });
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((n) => Math.min(n + 1, hits.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((n) => Math.max(n - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); if (fresh) go(hits[active]); else setPressed(true); }
  };
  return (
    <dialog ref={dialog} aria-label={t('Search')} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === dialog.current) onClose(); }} className="mx-auto mt-[12dvh] w-[calc(100%-1.5rem)] max-w-xl rounded-[26px] bg-surface p-0 text-body shadow-2xl">
      <label className="flex items-center gap-3 border-b border-line px-4"><Search size={18} className="text-muted" aria-hidden /><input autoFocus type="search" role="combobox" aria-expanded aria-controls="quick-hits" aria-activedescendant={hits[active] ? `hit-${active}` : undefined} value={text} onChange={(e) => { setText(e.target.value); setActive(0); }} onKeyDown={keys} placeholder={t(records ? 'Unit, sample, request, donor or patient' : 'Go to a page')} className="min-h-14 w-full bg-transparent text-base text-ink outline-none" /></label>
      <ul id="quick-hits" role="listbox" aria-label={t('Results')} className="max-h-[50dvh] overflow-y-auto p-2">
        {hits.map((h, i) => <li key={h.kind + h.id} id={`hit-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => go(h)} className={cx('flex cursor-pointer items-center gap-4 rounded-2xl px-3 py-2.5', i === active && 'bg-sunken')}><span className="w-20 shrink-0 text-sm text-muted">{t(h.kind)}</span><span className="min-w-0 grow"><span className="font-medium text-ink">{h.title}</span>{h.detail && <span className="block truncate text-sm text-muted">{h.detail}</span>}</span></li>)}
        {hits.length === 0 && <li className="px-3 py-6 text-center text-muted">{t(fresh ? 'Nothing found. Check the number and try again.' : 'Searching')}</li>}
      </ul>
    </dialog>
  );
}
