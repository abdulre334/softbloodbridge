import { cx } from '../../components/ui.tsx';
import { number } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';

export interface NextStep { code: 'VERIFY' | 'TAKE' | 'REVIEW' | 'RESERVE' | 'DISPATCH' | 'RECEIVE' | 'ISSUE' | 'NONE'; ours: boolean; count?: number }
const OURS: Record<NextStep['code'], string> = { VERIFY: 'Verify this request', TAKE: 'Take it, or leave it to another blood bank', REVIEW: 'Approve or reject', RESERVE: 'Reserve units', DISPATCH: 'Dispatch reserved units', RECEIVE: 'Confirm the delivery', ISSUE: 'Crossmatch and issue', NONE: '' };
const THEIRS: Record<NextStep['code'], string> = { VERIFY: 'Waiting for verification', TAKE: 'Waiting for a blood bank to take it', REVIEW: 'Waiting for the supplier’s decision', RESERVE: 'The supplier is preparing units', DISPATCH: 'Waiting for dispatch', RECEIVE: 'On the way', ISSUE: 'Waiting for crossmatch and issue', NONE: '' };
export const nextText = (n: NextStep) => { const text = t((n.ours ? OURS : THEIRS)[n.code]); return n.count ? `${text} (${number(n.count)})` : text; };

/** A transfusion line from first call to bedside. It fills as far as the request has come. */
export function Stages({ stages }: { stages: { label: string; done: boolean; note?: string }[] }) {
  const current = stages.findIndex((s) => !s.done);
  return (
    <ol className="panel mb-5 flex overflow-x-auto px-3 py-6 sm:px-5">{stages.map((s, i) => (
      <li key={s.label} aria-current={i === current ? 'step' : undefined} className="min-w-28 flex-1 text-center">
        <span className="relative flex items-center justify-center" aria-hidden>
          {i > 0 && <span className={cx('absolute start-0 end-1/2 h-3', s.done || i === current ? 'bg-red' : 'bg-line')} />}{i < stages.length - 1 && <span className={cx('absolute start-1/2 end-0 h-3', s.done ? 'bg-red' : 'bg-line')} />}
          <span className={cx('relative grid size-9 place-items-center rounded-full text-[14px] font-bold', s.done ? 'bg-red text-white' : i === current ? 'bg-surface text-red-ink shadow-[inset_0_0_0_4px_var(--red)]' : 'bg-line text-muted')}>{s.done ? '✓' : i + 1}</span>
        </span>
        <span className={cx('mt-2.5 block text-[15px] font-semibold', s.done || i === current ? 'text-ink' : 'text-muted')}>{t(s.label)}</span><span className="text-[13.5px] text-muted">{s.note ?? t(s.done ? 'Done' : i === current ? 'Now' : 'Later')}</span>
      </li>
    ))}</ol>
  );
}
