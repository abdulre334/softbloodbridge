import { TESTING_STATUSES } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { options } from '../../components/form.tsx';
import { GroupTag, PageHeader, Status, Tabs, useTab } from '../../components/ui.tsx';
import { dateTime, number } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';

import { LabBench } from './LabBench.tsx';

interface Row { id: string; donationNo: string; collectedAt: string; bloodGroup: string; testingStatus: string; source: string; total: number; verified: number; awaitingVerification: number }
export default function Lab() {
  const tab = useTab('bench');
  return (
    <>
      <PageHeader title="Laboratory" description="Samples are identified by number. Donor names are not shown here." />
      <Tabs tabs={[{ value: 'bench', label: 'Bench' }, { value: 'all', label: 'All samples' }]} />
      {tab === 'bench' ? <LabBench /> : <DataTable<Row> endpoint="/lab/samples" search="Search sample or unit number" rowLink={(s) => `/app/lab/${s.id}`} empty={{ title: 'No samples yet', text: 'A sample appears here when a donation is recorded.' }}
        filters={[{ name: 'testing', label: 'Any test status', options: options(TESTING_STATUSES) }, { name: 'assigned', label: 'Anyone', options: [{ value: 'me', label: 'Assigned to me' }] }]}
        columns={[
          { header: 'Sample', sort: 'number', cell: (s) => <span className="font-medium text-ink">{s.donationNo}</span> }, { header: 'Labelled group', sort: 'group', cell: (s) => <GroupTag group={s.bloodGroup} /> }, { header: 'Collected', sort: 'collected', cell: (s) => dateTime(s.collectedAt), hide: 'sm' }, { header: 'From', cell: (s) => s.source, hide: 'lg' },
          { header: 'Verified', cell: (s) => <>{number(s.verified)} / {number(s.total)}{s.awaitingVerification > 0 && <span className="block text-sm text-amber-ink">{number(s.awaitingVerification)} {t('to verify')}</span>}</> }, { header: 'Status', sort: 'status', cell: (s) => <Status value={s.testingStatus} /> },
        ]} />}
    </>
  );
}
