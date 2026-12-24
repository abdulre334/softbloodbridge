import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BLOOD_GROUPS, TEST_TYPES } from '../../../shared/domain.ts';
import { FormDialog } from '../../components/form.tsx';
import { Button, cx, Empty, Failure, Notice, Skeleton } from '../../components/ui.tsx';
import { getPage, send } from '../../lib/api.ts';
import { number, relative } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';

interface Test { id: string; testType: string; status: 'ASSIGNED' | 'RESULTED' | 'VERIFIED'; result: string | null; performedBy: string | null }
export interface BenchSample { id: string; donationNo: string; collectedAt: string; bloodGroup: string; testingStatus: string; tests: Test[]; canWork: boolean }
const SHORT: Record<string, string> = { ABO_RH: 'ABO/Rh', HIV: 'HIV', HBSAG: 'HBsAg', HCV: 'HCV', SYPHILIS: 'Syphilis', MALARIA: 'Malaria' };
const RESULT: Record<string, string> = { NEGATIVE: 'Non-reactive', POSITIVE: 'Reactive', INDETERMINATE: 'Unclear' };

/** The technician's bench: samples down, tests across, results entered per sample in one step. */
export function LabBench() {
  const can = useCan();
  const user = useUser();
  const [enter, setEnter] = useState<BenchSample | null>(null);
  const [check, setCheck] = useState<BenchSample | null>(null);
  const q = useQuery({ queryKey: ['bench'], queryFn: () => getPage<BenchSample>('/lab/samples?testing=OPEN&pageSize=100&sort=collected:asc'), refetchInterval: 30_000 });
  if (q.isPending) return <div className="panel"><Skeleton rows={8} /></div>;
  if (q.isError) return <div className="panel"><Failure error={q.error} retry={() => q.refetch()} /></div>;
  const samples = q.data.data;
  const second = user.organization!.settings.requireSecondVerifier;
  const verifiable = (s: BenchSample) => s.tests.filter((x) => x.status === 'RESULTED' && !(second && x.performedBy === user.id));
  const columns = TEST_TYPES.filter((type) => samples.some((s) => s.tests.some((x) => x.testType === type)));
  if (!samples.length) return <div className="panel"><Empty title="The bench is clear">New samples appear here when a donation is recorded.</Empty></div>;
  return (
    <div className="panel relative overflow-x-auto pt-3">
      <p className="flex flex-wrap gap-x-6 gap-y-1.5 px-6 pb-2 text-[14px] text-muted" aria-hidden><span className="inline-flex items-center gap-2"><i className="size-4 rounded-full bg-sunken shadow-[inset_0_1px_3px_rgb(13_28_47/0.25)]" />{t('No result yet')}</span><span className="inline-flex items-center gap-2"><i className="size-4 rounded-full shadow-[inset_0_0_0_2px_var(--green-ink)]" />{t('Waiting for a second check')}</span><span className="inline-flex items-center gap-2"><i className="size-4 rounded-full bg-green" />{t('Verified')}</span></p>
      <table className="w-full text-[14.5px]">
        <caption className="sr-only">{t('Samples waiting for results or verification')}</caption>
        <thead><tr className="border-b border-line text-[13.5px] text-muted"><th scope="col" className="sticky start-0 bg-surface px-6 py-2.5 text-start font-medium">{t('Sample')}</th>{columns.map((c) => <th key={c} scope="col" className="px-2 py-2.5 text-center font-medium whitespace-nowrap" title={label(c)}>{SHORT[c]}</th>)}<th scope="col" className="px-4 py-2.5 text-end font-medium">{t('Next')}</th></tr></thead>
        <tbody>{samples.map((s) => {
          const open = s.tests.filter((x) => x.status === 'ASSIGNED');
          const ready = verifiable(s);
          return (
            <tr key={s.id} className="border-b border-line last:border-0">
              <th scope="row" className="sticky start-0 bg-surface px-4 py-3 text-start font-normal whitespace-nowrap"><Link to={`/app/lab/${s.id}`} className="font-medium text-ink hover:underline">{s.donationNo}</Link><span className="block text-sm text-muted">{s.bloodGroup}, {relative(s.collectedAt)}</span></th>
              {columns.map((c) => <td key={c} className="px-2 py-3 text-center"><Cell test={s.tests.find((x) => x.testType === c)} /></td>)}
              <td className="px-4 py-3"><span className="flex justify-end gap-2">
                {s.canWork && can('lab.record') && open.length > 0 && <Button size="sm" variant={ready.length ? 'secondary' : 'primary'} onClick={() => setEnter(s)}>Enter results</Button>}
                {s.canWork && can('lab.verify') && ready.length > 0 && <Button size="sm" onClick={() => setCheck(s)}>{`${t('Verify')} ${number(ready.length)}`}</Button>}
                {s.canWork && !open.length && !ready.length && <span className="text-sm text-muted">{t('Needs a second technician')}</span>}
              </span></td>
            </tr>
          );
        })}</tbody>
      </table>
      {enter && <FormDialog title={`${t('Results for')} ${enter.donationNo}`} wide onClose={() => setEnter(null)} submit="Save results" done={second ? 'Results saved. A second technician must verify them.' : 'Results saved'}
        intro={<p className="text-muted">{t('Leave a test empty if you have no result yet.')}</p>}
        fields={[...enter.tests.filter((x) => x.status === 'ASSIGNED').map((x) => ({ name: x.id, label: label(x.testType), type: 'custom' as const, render: (value: string | undefined, set: (v: string) => void) => <Choice name={label(x.testType)} value={value} set={set} options={x.testType === 'ABO_RH' ? BLOOD_GROUPS.map((g) => [g, g]) : Object.entries(RESULT)} /> })), { name: 'method', label: 'Method or kit', full: true }]}
        onSubmit={({ method, ...v }) => send('POST', `/lab/samples/${enter.id}/results`, { method, results: Object.entries(v).filter(([, r]) => r).map(([testId, result]) => ({ testId, result })) })} />}
      {check && <FormDialog title={`${t('Verify')} ${check.donationNo}`} onClose={() => setCheck(null)} submit="Verify results" done="Results verified" intro={<><Notice>Compare each result with the analyser printout or test card.</Notice><ul className="panel divide-y divide-line">{verifiable(check).map((x) => <li key={x.id} className="flex items-center justify-between px-4 py-2.5"><span className="text-ink">{label(x.testType)}</span><Cell test={x} full /></li>)}</ul></>}
        fields={[{ name: 'confirmed', type: 'checkbox', required: true, label: 'I compared every result above with its source.' }]} onSubmit={(v) => send('POST', `/lab/samples/${check.id}/verify`, { ...v, testIds: verifiable(check).map((x) => x.id) })} />}
    </div>
  );
}
/** A well on the test plate: empty, read once, or read and confirmed by a second person. */
function Cell({ test, full }: { test?: Test; full?: boolean }) {
  if (!test) return <span className="text-muted">–</span>;
  if (!test.result) return <span className="inline-block size-10 rounded-full align-middle bg-sunken shadow-[inset_0_2px_5px_rgb(13_28_47/0.16)]" title={t('No result yet')}><span className="sr-only">{t('No result yet')}</span></span>;
  const verified = test.status === 'VERIFIED';
  const words = `${test.testType === 'ABO_RH' ? test.result : t(RESULT[test.result]!)}${full ? '' : `, ${t(verified ? 'verified' : 'to verify')}`}`;
  if (full) return <span className={cx('font-semibold', test.result === 'POSITIVE' && 'text-red-ink')}>{words}</span>;
  const tone = test.testType === 'ABO_RH' ? ['#0d1c2f', 'var(--ink)'] : test.result === 'POSITIVE' ? ['#d93045', 'var(--red-ink)'] : test.result === 'NEGATIVE' ? ['#239b70', 'var(--green-ink)'] : ['#b9770e', 'var(--amber-ink)'];
  return <span title={words} className="inline-grid size-10 place-items-center align-middle rounded-full text-[17px] font-bold" style={verified ? { background: tone[0], color: '#fff' } : { color: tone[1], boxShadow: `inset 0 0 0 2.5px ${tone[1]}` }}><span className="sr-only">{words}</span><span aria-hidden dir="ltr" className={test.testType === 'ABO_RH' ? 'abo' : ''}>{test.testType === 'ABO_RH' ? test.result.replace('-', '−') : test.result === 'POSITIVE' ? '+' : test.result === 'NEGATIVE' ? '−' : '?'}</span></span>;
}
/** One tap per result instead of opening a drop-down for each test. */
function Choice({ name, value, set, options }: { name: string; value?: string; set: (v: string) => void; options: [string, string][] }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line pb-3"><legend className="float-start min-w-44 font-medium text-ink">{name}</legend>
      <div className="flex flex-wrap gap-1.5">{options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => set(value === v ? '' : v)} className={cx('min-h-11 rounded-full px-4.5 font-semibold', value === v ? (v === 'POSITIVE' ? 'bg-red text-white' : 'bg-ink text-surface') : 'bg-sunken text-ink hover:bg-line')}>{t(text)}</button>)}</div>
    </fieldset>
  );
}
