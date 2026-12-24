import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { TESTING_STATUSES } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, GroupTag, Notice, PageHeader, Status } from '../../components/ui.tsx';
import { get, getPage, send } from '../../lib/api.ts';
import { dateTime, isoToZoned, number, toMl, units, volume, zonedToIso } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { useCan } from '../../lib/session.tsx';
import { componentOptions, groupOptions, useOrganizations } from './shared.tsx';

interface Row { id: string; donationNo: string; collectedAt: string; bloodGroup: string; volumeMl: number; testingStatus: string; donorId: string | null; donorName: string | null; donorNo: string | null; externalSource: string | null; units: number }

export default function Donations() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const close = () => setParams((old) => { const n = new URLSearchParams(old); n.delete('new'); n.delete('donor'); return n; });
  return (
    <>
      <PageHeader title="Donations" actions={can('donations.record') && <Button icon={Plus} onClick={() => setParams({ new: '1' })}>Record donation</Button>} />
      <DataTable<Row> endpoint="/donations" search="Search donation or donor" rowLink={(d) => (can('lab.view') ? `/app/lab/${d.id}` : `/app/inventory?view=units&q=${d.donationNo}`)}
        filters={[{ name: 'bloodGroup', label: 'Any group', options: groupOptions }, { name: 'testing', label: 'Any test status', options: options(TESTING_STATUSES) }, { name: 'from', label: 'From date', type: 'date' }, { name: 'to', label: 'To date', type: 'date' }]} empty={{ title: 'No donations yet', text: 'Screen a donor first, then record the collection here.' }}
        columns={[
          { header: 'Donation', sort: 'number', cell: (d) => <span className="font-medium text-ink">{d.donationNo}</span> }, { header: 'Group', sort: 'group', cell: (d) => <GroupTag group={d.bloodGroup} /> }, { header: 'Donor', cell: (d) => d.donorName ?? d.donorNo ?? d.externalSource },
          { header: 'Collected', sort: 'collected', cell: (d) => dateTime(d.collectedAt), hide: 'sm' }, { header: 'Volume', sort: 'volume', cell: (d) => volume(d.volumeMl), hide: 'md' }, { header: 'Units', cell: (d) => number(d.units), end: true, hide: 'md' }, { header: 'Tests', sort: 'tests', cell: (d) => <Status value={d.testingStatus} /> },
        ]} />
      {params.get('new') && can('donations.record') && <RecordDonation donorId={params.get('donor')} onClose={close} />}
    </>
  );
}

function RecordDonation({ donorId, onClose }: { donorId: string | null; onClose: () => void }) {
  const donors = useQuery({ queryKey: ['cleared-donors'], queryFn: () => getPage<{ id: string; fullName: string; donorNo: string; bloodGroup: string | null }>('/donors?eligibility=CLEARED&pageSize=100') });
  const chosen = useQuery({ queryKey: ['donor', donorId], enabled: Boolean(donorId), queryFn: () => get<{ id: string; fullName: string; donorNo: string; bloodGroup: string | null }>(`/donors/${donorId}`) });
  const labs = useOrganizations('LABORATORY');
  if (donors.isPending || (donorId && chosen.isPending)) return null;
  const list = new Map([...(donors.data?.data ?? []), ...(chosen.data ? [chosen.data] : [])].map((d) => [d.id, d]));
  return (
    <FormDialog title="Record donation" wide onClose={onClose} submit="Record donation" done="Donation recorded. The unit is in quarantine." initial={{ source: 'donor', donorId: donorId ?? '', bloodGroup: chosen.data?.bloodGroup ?? '', component: 'WHOLE_BLOOD', volume: units().volumeUnit === 'mL' ? 450 : 15.2, collectedAt: isoToZoned(new Date()) }}
      intro={<Notice>The new unit stays in quarantine until testing is verified and someone releases it.</Notice>}
      onSubmit={({ source, volume: v, collectedAt, donorId: donor, externalSource, ...rest }) => send('POST', '/donations', { ...rest, volumeMl: toMl(v), collectedAt: zonedToIso(collectedAt), donorId: source === 'donor' ? donor : null, externalSource: source === 'external' ? externalSource : null })}
      fields={[
        { name: 'source', label: 'Where does the blood come from?', type: 'select', required: true, full: true, options: [{ value: 'donor', label: 'A registered donor' }, { value: 'external', label: 'Another source (mobile drive, existing stock)' }] },
        { name: 'donorId', label: 'Donor', type: 'select', required: true, full: true, show: (v) => v.source === 'donor', options: [...list.values()].map((d) => ({ value: d.id, label: `${d.fullName}, ${d.donorNo}${d.bloodGroup ? `, ${d.bloodGroup}` : ''}` })), hint: 'Only donors with a cleared screening are listed. Record the screening on the donor page.' },
        { name: 'externalSource', label: 'Source', required: true, full: true, show: (v) => v.source === 'external', hint: 'For example the drive or supplier, with its reference number.' },
        { name: 'bloodGroup', label: 'Blood group', type: 'group', required: true, hint: 'The laboratory confirms this.' }, { name: 'component', label: 'Collected as', type: 'select', options: componentOptions(), required: true },
        { name: 'volume', label: `${t('Volume')} (${units().volumeUnit})`, type: 'number', required: true }, { name: 'collectedAt', label: 'Collected at', type: 'datetime-local', required: true }, { name: 'storageLocation', label: 'Storage place' },
        ...(labs.length ? [{ name: 'labOrganizationId', label: 'Testing laboratory', type: 'select' as const, options: labs, placeholder: 'Our own laboratory' }] : []), { name: 'notes', label: 'Notes', type: 'textarea' },
      ]} />
  );
}
