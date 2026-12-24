import { useState } from 'react';
import { Link } from 'react-router-dom';
import { COUNTRY_CODES } from '../../../shared/domain.ts';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options } from '../../components/form.tsx';
import { Button, GroupTag, Notice, PageHeader, Status } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { countryName, month } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { ELIGIBILITY } from './Donors.tsx';
import { groupOptions } from './shared.tsx';

interface Row { id: string; name: string; bloodGroup: string | null; groupConfirmed: boolean; city: string; country: string; area: string | null; availability: string; lastDonationMonth: string | null; verified: boolean; eligibilityStatus: string; phone: string | null; email: string | null; linked: boolean; pendingRequest: boolean }

export default function DonorSearch() {
  const [ask, setAsk] = useState<Row | null>(null);
  return (
    <>
      <PageHeader title="Donor search" description="Donors on the whole platform who agreed to be found. You see only what each donor chose to share." />
      <DataTable<Row> endpoint="/donors/search" empty={{ title: 'No donors have agreed to be listed yet' }}
        filters={[
          { name: 'bloodGroup', label: 'Any group', options: groupOptions }, { name: 'rh', label: 'Any Rh factor', options: [{ value: 'POSITIVE', label: 'Rh positive' }, { value: 'NEGATIVE', label: 'Rh negative' }] }, { name: 'country', label: 'Any country', options: COUNTRY_CODES.map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label)) }, { name: 'city', label: 'City' }, { name: 'area', label: 'Area' },
          { name: 'availability', label: 'Any availability', options: options(['AVAILABLE', 'UNAVAILABLE']) }, { name: 'verified', label: 'Any identity status', options: [{ value: 'true', label: 'Identity verified' }] }, { name: 'cleared', label: 'Any screening', options: [{ value: 'true', label: 'Cleared at last screening' }] }, { name: 'notDonatedSince', label: 'No donation since', type: 'date' },
        ]}
        columns={[
          { header: 'Donor', cell: (d) => <><span className="block font-medium text-ink">{d.linked ? <Link className="link" to={`/app/donors/${d.id}`}>{d.name}</Link> : d.name}</span>{d.verified && <span className="text-sm text-green-ink">{t('Identity verified')}</span>}</> }, { header: 'Group', cell: (d) => <GroupTag group={d.bloodGroup} /> },
          { header: 'Place', cell: (d) => [d.area, d.city, countryName(d.country)].filter(Boolean).join(', ') }, { header: 'Last donation', cell: (d) => (d.lastDonationMonth ? month(d.lastDonationMonth, 'long') : '–'), hide: 'md' }, { header: 'Availability', cell: (d) => <Status value={d.availability} />, hide: 'sm' }, { header: 'Last screening', cell: (d) => t(ELIGIBILITY[d.eligibilityStatus]!), hide: 'lg' },
          { header: 'Contact', cell: (d) => <div className="space-y-1">{d.phone && <a className="link block whitespace-nowrap" dir="ltr" href={`tel:${d.phone}`}>{d.phone}</a>}{d.email && <a className="link block" href={`mailto:${d.email}`}>{d.email}</a>}{!d.linked && !d.phone && !d.email && (d.pendingRequest ? <span className="text-muted">{t('Request sent')}</span> : <Button size="sm" variant="secondary" onClick={() => setAsk(d)}>Ask to contact</Button>)}</div> },
        ]} />
      {ask && <FormDialog title="Ask to contact this donor" onClose={() => setAsk(null)} submit="Send request" done="Request sent to the donor" intro={<Notice>{t('The donor sees your organization’s name and this message. Their details open to you only if they accept.')}</Notice>} fields={[{ name: 'message', label: 'Message', type: 'textarea', required: true, hint: 'Do not include patient details.' }]} onSubmit={(v) => send('POST', `/donors/${ask.id}/contact-requests`, v)} />}
    </>
  );
}
