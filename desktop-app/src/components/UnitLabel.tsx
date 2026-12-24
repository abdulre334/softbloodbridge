import { useEffect } from 'react';
import { rhOf, type BloodGroup } from '../../shared/domain.ts';
import { dateTime, volume } from '../lib/format.ts';
import { label, t } from '../lib/i18n.ts';
import { Button, Dialog } from './ui.tsx';

/** Code 39: each character is 9 bars and spaces, "w" is wide. Every common scanner reads it without setup. */
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn', K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn',
  N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '*': 'nwnnwnwnn',
};
export function Barcode({ value }: { value: string }) {
  let x = 10;
  const bars: { x: number; w: number }[] = [];
  for (const ch of `*${value.toUpperCase()}*`) {
    [...CODE39[ch]!].forEach((size, i) => { const w = size === 'w' ? 3 : 1; if (i % 2 === 0) bars.push({ x, w }); x += w; });
    x += 1;
  }
  return <svg viewBox={`0 0 ${x + 9} 40`} preserveAspectRatio="none" className="h-14 w-full" shapeRendering="crispEdges" role="img" aria-label={value}><rect width="100%" height="100%" fill="#fff" />{bars.map((b) => <rect key={b.x} x={b.x} width={b.w} height="40" fill="#000" />)}</svg>;
}

export interface LabelUnit { unitNo: string; bloodGroup: string; component: string; volumeMl: number; collectedAt: string; expiresAt: string; origin: string; status: string }
export function LabelDialog({ unit, onClose }: { unit: LabelUnit; onClose: () => void }) {
  useEffect(() => { document.documentElement.classList.add('printing-label'); return () => document.documentElement.classList.remove('printing-label'); }, []);
  const usable = ['AVAILABLE', 'RESERVED', 'IN_TRANSIT', 'ISSUED'].includes(unit.status);
  return (
    <Dialog title="Unit label" onClose={onClose}>
      <div className="print-label mx-auto max-w-sm border-2 border-black bg-white p-3 text-black" dir="ltr">
        <Barcode value={unit.unitNo} />
        <p className="text-center abo text-lg font-bold">{unit.unitNo}</p>
        <div className="mt-2 grid grid-cols-[1fr_1.2fr] border-t-2 border-black"><div className="border-e-2 border-black py-2 text-center"><p className="abo text-6xl leading-none font-bold">{unit.bloodGroup}</p><p className="abo text-base font-semibold">Rh {rhOf(unit.bloodGroup as BloodGroup).toLowerCase()}</p></div><div className="py-2 ps-3 text-sm"><p className="abo text-lg leading-tight font-bold">{label(unit.component)}</p><p>{volume(unit.volumeMl)}</p><p className="mt-1">{t('Collected')} {dateTime(unit.collectedAt)}</p><p className="font-bold">{t('Expires')} {dateTime(unit.expiresAt)}</p></div></div>
        <p className="border-t-2 border-black pt-1.5 text-center text-xs">{unit.origin}</p>
        {!usable && <p className="mt-1.5 bg-black py-1 text-center abo text-base font-bold text-white">{t('NOT FOR TRANSFUSION')}</p>}
      </div>
      <p className="mt-4 text-sm text-muted">{t('For internal tracking. This is not an ISBT 128 label.')}</p>
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Close</Button><Button onClick={() => window.print()}>Print label</Button></div>
    </Dialog>
  );
}
