import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BLOOD_GROUPS } from '../../../shared/domain.ts';
import { Button, cx, Empty, errorText, Failure, PageHeader, Panel, Skeleton, useToast } from '../../components/ui.tsx';
import { get, query, saveFile } from '../../lib/api.ts';
import { number } from '../../lib/format.ts';
import { label, t } from '../../lib/i18n.ts';
import { useUser } from '../../lib/session.tsx';
import { componentOptions, useOrganizations } from './shared.tsx';

const BarChart = lazy(() => import('../../components/BarChart.tsx'));
interface Column { key: string; label: string }
interface Entry { key: string; title: string; description: string; dated: boolean }
interface Result { title: string; columns: Column[]; rows: Record<string, string | number | null>[]; from: string; to: string }
/** Reports whose first number is worth seeing as bars: category column and value column. */
const CHARTS: Record<string, [string, string, string]> = { 'monthly-donations': ['period', 'donations', 'Donations'], 'yearly-donations': ['period', 'donations', 'Donations'], 'blood-groups': ['bloodGroup', 'donations', 'Donations'], 'hospital-activity': ['hospital', 'requests', 'Requests'] };
const ENUMS = ['component', 'status', 'priority'];

export default function Reports() {
  const user = useUser();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const hospitals = useOrganizations('HOSPITAL');
  const list = useQuery({ queryKey: ['reports'], queryFn: () => get<Entry[]>('/reports') });
  const key = params.get('report') ?? 'monthly-donations';
  const report = list.data?.find((r) => r.key === key);
  const f = { from: params.get('from'), to: params.get('to'), hospitalId: params.get('hospitalId'), bloodGroup: params.get('bloodGroup'), component: params.get('component') };
  const path = `/reports/${key}${query(f)}`;
  const q = useQuery({ queryKey: ['report', path], queryFn: () => get<Result>(path) });
  const set = (name: string, value: string) => setParams((old) => { const n = new URLSearchParams(old); if (value) n.set(name, value); else n.delete(name); return n; }, { replace: true });
  const download = async (format: 'csv' | 'pdf') => {
    try { const name = await saveFile(`/reports/${key}${query({ ...f, format })}`); if (name) toast(`${t('Saved as')} ${name}`); } catch (e) { toast(errorText(e), 'bad'); }
  };
  const chart = CHARTS[key];
  return (
    <>
      <PageHeader title="Reports" description={user.organization ? undefined : 'Totals across all organizations.'} actions={<><Button variant="secondary" icon={Download} onClick={() => download('csv')}>Save as CSV</Button><Button variant="secondary" icon={Download} onClick={() => download('pdf')}>Save as PDF</Button></>} />
      <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label={t('Reports')} className="max-lg:hidden"><ul>{list.data?.map((r) => <li key={r.key}><button type="button" aria-current={r.key === key ? 'page' : undefined} onClick={() => set('report', r.key)} className={cx('w-full rounded-full px-3 py-2 text-start', r.key === key ? 'bg-ink font-semibold text-surface' : 'hover:bg-sunken')}>{t(r.title)}</button></li>)}</ul></nav>
        <div className="min-w-0 space-y-5">
          <select aria-label={t('Report')} value={key} onChange={(e) => set('report', e.target.value)} className="control lg:hidden">{list.data?.map((r) => <option key={r.key} value={r.key}>{t(r.title)}</option>)}</select>
          <div className="panel flex flex-wrap items-end gap-3 p-4">
            {report?.dated && (['from', 'to'] as const).map((n) => <label key={n} className="text-sm"><span className="mb-1 block text-muted">{t(n === 'from' ? 'From' : 'To')}</span><input type="date" value={f[n] ?? q.data?.[n] ?? ''} onChange={(e) => set(n, e.target.value)} className="control w-auto" /></label>)}
            <label className="text-sm"><span className="mb-1 block text-muted">{t('Blood group')}</span><select className="control w-auto" value={f.bloodGroup ?? ''} onChange={(e) => set('bloodGroup', e.target.value)}><option value="">{t('All')}</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</select></label>
            <label className="text-sm"><span className="mb-1 block text-muted">{t('Component')}</span><select className="control w-auto" value={f.component ?? ''} onChange={(e) => set('component', e.target.value)}><option value="">{t('All')}</option>{componentOptions().map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
            {['distribution', 'hospital-activity', 'blood-bank-activity', 'pending-requests', 'emergency-requests'].includes(key) && <label className="min-w-0 text-sm"><span className="mb-1 block text-muted">{t('Hospital')}</span><select className="control max-w-64" value={f.hospitalId ?? ''} onChange={(e) => set('hospitalId', e.target.value)}><option value="">{t('All')}</option>{hospitals.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}</select></label>}
          </div>
          <Panel title={report?.title} flush>
            {report && <p className="px-6 text-muted">{t(report.description)}</p>}
            {q.isPending ? <Skeleton rows={7} /> : q.isError ? <Failure error={q.error} retry={() => q.refetch()} /> : q.data.rows.length === 0 ? <Empty title="No records for these filters">Try a longer period.</Empty> : <>
              {chart && q.data.rows.length > 1 && <div className="p-5"><Suspense fallback={<div className="skeleton h-60" />}><BarChart name={chart[2]} data={q.data.rows.map((r) => ({ label: String(r[chart[0]]), value: Number(r[chart[1]]) }))} /></Suspense></div>}
              <div className="mt-3 max-h-[36rem] overflow-auto"><table className="w-full text-[14.5px]"><thead className="sticky top-0 bg-sunken"><tr>{q.data.columns.map((c) => <th key={c.key} scope="col" className={cx('px-4 py-2.5 font-medium whitespace-nowrap text-muted', typeof q.data.rows[0]![c.key] === 'number' ? 'text-end' : 'text-start')}>{t(c.label)}</th>)}</tr></thead>
                <tbody>{q.data.rows.map((r, i) => <tr key={i} className="border-t border-line">{q.data.columns.map((c) => { const v = r[c.key]; return <td key={c.key} className={cx('px-4 py-2.5', typeof v === 'number' ? 'text-end' : 'text-start')}>{v === null || v === '' ? '–' : typeof v === 'number' ? number(v) : ENUMS.includes(c.key) ? label(v) : v}</td>; })}</tr>)}</tbody></table></div></>}
          </Panel>
        </div>
      </div>
    </>
  );
}
