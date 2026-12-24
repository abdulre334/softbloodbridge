import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TEST_TYPES } from '../../../shared/domain.ts';
import { BloodBag } from '../../components/BloodBag.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, cx, errorText, Failure, GroupTag, Notice, PageHeader, Panel, Skeleton, Status, useToast } from '../../components/ui.tsx';
import { get, send } from '../../lib/api.ts';
import { dateTime } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';
import { groupOptions } from './shared.tsx';

interface Test { id: string; testType: string; status: string; result: string | null; method: string | null; notes: string | null; performedAt: string | null; verifiedAt: string | null; superseded: boolean; assignedTo: string | null; assignee: string | null; performedById: string | null; performedBy: string | null; verifiedBy: string | null }
interface SampleData { id: string; donationNo: string; collectedAt: string; bloodGroup: string; testingStatus: string; canWork: boolean; requireSecondVerifier: boolean; tests: Test[]; units: { id: string; unitNo: string; component: string; status: string }[]; technicians: { id: string; fullName: string }[] }

export default function SamplePage() {
  const { id } = useParams();
  const can = useCan();
  const user = useUser();
  const toast = useToast();
  const client = useQueryClient();
  const [result, setResult] = useState<Test | null>(null);
  const [assign, setAssign] = useState<Test | null>(null);
  const [repeat, setRepeat] = useState(false);
  const q = useQuery({ queryKey: ['sample', id], queryFn: () => get<SampleData>(`/lab/samples/${id}`) });
  if (q.isPending) return <Skeleton rows={8} />;
  if (q.isError) return <Failure error={q.error} retry={() => q.refetch()} />;
  const s = q.data;
  const record = s.canWork && can('lab.record');
  const verify = async (test: Test) => {
    try { await send('POST', `/lab/tests/${test.id}/verify`); toast('Result verified'); } catch (e) { toast(errorText(e), 'bad'); }
    await client.invalidateQueries();
  };
  return (
    <>
      <PageHeader title={s.donationNo} back={{ to: '/app/lab', label: 'Laboratory' }} description={<span className="flex flex-wrap items-center gap-2"><Status value={s.testingStatus} />{t('Collected')} {dateTime(s.collectedAt)}</span>} actions={record && <Button variant="secondary" onClick={() => setRepeat(true)}>Order a test</Button>} />
      {!s.canWork && <div className="mb-6"><Notice>Another laboratory tests this sample. You can follow its progress here.</Notice></div>}
      {s.testingStatus === 'FAILED' && <div className="mb-6"><Notice tone="bad">At least one verified result is reactive. All units of this donation are blocked.</Notice></div>}
      <div className="grid items-start gap-5 xl:grid-cols-[2.2fr_1fr]">
        <Panel title="Tests" flush>
          <ul className="divide-y divide-line">{s.tests.map((x) => (
            <li key={x.id} className={cx('flex flex-wrap items-center gap-x-5 gap-y-2 px-6 py-4', x.superseded && 'bg-sunken/60')}>
              <div className="min-w-56 grow"><p className="font-medium text-ink">{label(x.testType)}{x.superseded && <span className="font-normal text-muted"> ({t('replaced by a repeat test')})</span>}</p>
                <p className="text-sm text-muted">{x.performedAt ? `${x.performedBy}, ${dateTime(x.performedAt)}${x.method ? `, ${x.method}` : ''}` : x.assignee ? `${t('Assigned to')} ${x.assignee}` : t('Not assigned')}</p>
                {x.verifiedAt && <p className="text-sm text-muted">{t('Verified by')} {x.verifiedBy}, {dateTime(x.verifiedAt)}</p>}{x.notes && <p className="mt-1 text-sm">{x.notes}</p>}</div>
              {x.result && (x.testType === 'ABO_RH' ? <GroupTag group={x.result} /> : <Status value={x.result === 'NEGATIVE' ? 'PASSED' : x.result} text={x.result === 'NEGATIVE' ? 'Non-reactive' : x.result === 'POSITIVE' ? 'Reactive' : 'Indeterminate'} />)}
              {!x.superseded && x.status === 'ASSIGNED' && (record ? <span className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setAssign(x)}>Assign</Button><Button size="sm" onClick={() => setResult(x)}>Enter result</Button></span> : <Status value="PENDING" text="Waiting" />)}
              {!x.superseded && x.status === 'RESULTED' && (s.canWork && can('lab.verify') && !(s.requireSecondVerifier && x.performedById === user.id) ? <Button size="sm" variant="secondary" onClick={() => verify(x)}>Verify</Button> : <Status value="RESULTED" text="Needs verification" />)}
              {x.status === 'VERIFIED' && <Status value="VERIFIED" />}
            </li>
          ))}</ul>
        </Panel>
        <div className="space-y-5">
          <Panel title="Labelled blood group"><BloodBag group={s.bloodGroup} level={0.25 + 0.7 * (s.tests.filter((x) => !x.superseded && x.status === 'VERIFIED').length / Math.max(1, s.tests.filter((x) => !x.superseded).length))} className="mx-auto w-32" /></Panel>
          <Panel title="Units" flush><ul className="divide-y divide-line">{s.units.map((u) => <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3"><span>{can('inventory.view') && !(!s.canWork && user.organization!.type === 'LABORATORY') ? <Link to={`/app/inventory/${u.id}`} className="link">{u.unitNo}</Link> : u.unitNo} {label(u.component)}</span><Status value={u.status} /></li>)}</ul></Panel>
        </div>
      </div>
      {result && <FormDialog title={label(result.testType)} onClose={() => setResult(null)} submit="Save result" done={s.requireSecondVerifier ? 'Result saved. A second technician must verify it.' : 'Result saved'} onSubmit={(v) => send('POST', `/lab/tests/${result.id}/result`, v)}
        fields={[{ name: 'result', label: 'Result', type: 'select', required: true, full: true, options: result.testType === 'ABO_RH' ? groupOptions : [{ value: 'NEGATIVE', label: 'Non-reactive' }, { value: 'POSITIVE', label: 'Reactive' }, { value: 'INDETERMINATE', label: 'Indeterminate' }] }, { name: 'method', label: 'Method or kit', full: true }, { name: 'notes', label: 'Notes', type: 'textarea' }]} />}
      {assign && <FormDialog title="Assign test" onClose={() => setAssign(null)} submit="Assign" done="Test assigned" initial={{ userId: assign.assignedTo ?? user.id }} onSubmit={(v) => send('POST', `/lab/tests/${assign.id}/assign`, v)} fields={[{ name: 'userId', label: 'Technician', type: 'select', required: true, full: true, options: s.technicians.map((x) => ({ value: x.id, label: x.fullName })) }]} />}
      {repeat && <FormDialog title="Order a test" onClose={() => setRepeat(false)} submit="Order test" done="Test ordered" intro={<Notice tone="warn">Units of this donation that are already released go back to quarantine. The earlier result stays on record.</Notice>} onSubmit={(v) => send('POST', `/lab/samples/${s.id}/tests`, v)} fields={[{ name: 'testType', label: 'Test', type: 'select', required: true, full: true, options: options(TEST_TYPES) }, { name: 'reason', label: 'Reason', type: 'textarea' }]} />}
    </>
  );
}
