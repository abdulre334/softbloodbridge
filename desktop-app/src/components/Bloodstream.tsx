import { lazy, Suspense, useEffect, useState } from 'react';
import { isCalm } from './Preferences.tsx';
import { cx } from './ui.tsx';

const Cells = lazy(() => import('./Cells.tsx'));
/** Set once a device proves too slow, so later pages do not try again. */
let slow = false;
/** Dark backdrop with red cells. A rendered picture shows at once; the live version fades in over it when the device can take it. */
export function Bloodstream({ className }: { className?: string }) {
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (slow || isCalm() || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const start = setTimeout(() => setLive(true), 350);
    return () => clearTimeout(start);
  }, []);
  return (
    <div aria-hidden className={cx('pointer-events-none absolute inset-0 overflow-hidden bg-[#0a1626]', className)}>
      <img src="/cells.webp" alt="" className={cx('size-full object-cover object-[72%_50%] transition-opacity duration-700', ready && 'opacity-0')} />
      {live && <div className={cx('absolute inset-0 transition-opacity duration-700', ready ? 'opacity-100' : 'opacity-0')}><Suspense><Cells onReady={() => setReady(true)} onSlow={() => { slow = true; setReady(false); setLive(false); }} /></Suspense></div>}
    </div>
  );
}
