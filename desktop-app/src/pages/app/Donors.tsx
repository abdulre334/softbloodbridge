import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '../../components/DataTable.tsx';
import { FormDialog, options, type FieldDef } from '../../components/form.tsx';
import { Button, GroupTag, PageHeader, Status } from '../../components/ui.tsx';
import { send } from '../../lib/api.ts';
import { date } from '../../lib/format.ts';
import { label } from '../../lib/i18n.ts';
import { useCan, useUser } from '../../lib/session.tsx';
import { groupOptions } from './shared.tsx';

interface Row { id: string; donorNo: string; fullName: string; phone: string | null; city: string; bloodGroup: string | null; availability: string; verificationStatus: string; eligibilityStatus: string; lastDonationAt: string | null }
export const donorFields: FieldDef[] = [
  { name: 'fullName', label: 'Full name', required: true, full: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'dateOfBirth', label: 'Date of birth', type: 'date' }, { name: 'sex', label: 'Sex', type: 'select', options: options(['FEMALE', 'MALE', 'OTHER']) },
  { name: 'country', label: 'Country', type: 'country', required: true }, { name: 'city', label: 'City', required: true }, { name: 'area', label: 'Area' }, { name: 'address', label: 'Address' }, { name: 'bloodGroup', label: 'Blood group', type: 'group', placeholder: 'Unknown' }, { name: 'availability', label: 'Availability', type: 'select', options: options(['AVAILABLE', 'UNAVAILABLE']), required: true },
];
export const ELIGIBILITY: Record<string, string> = { NOT_REVIEWED: 'Not screened', CLEARED: 'Cleared by staff', DEFERRED: 'Deferred' };

export default function Donors() {
  const can = useCan();
  const user = useUser();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Donors" description="Donors who registered with you, donated here or agreed to be contacted." actions={can('donors.manage') && <Button icon={Plus} onClick={() => setAdding(true)}>Register donor</Button>} />
      <DataTable<Row> endpoint="/donors" search="Search name, number or phone" rowLink={(d) => `/app/donors/${d.id}`}
        filters={[{ name: 'bloodGroup', label: 'Any group', options: groupOptions }, { name: 'availability', label: 'Any availability', options: options(['AVAILABLE', 'UNAVAILABLE']) }, { name: 'verification', label: 'Any verification', options: options(['VERIFIED', 'UNVERIFIED', 'REJECTED']) }, { name: 'eligibility', label: 'Any screening', options: Object.entries(ELIGIBILITY).map(([value, l]) => ({ value, label: l })) }, { name: 'city', label: 'City', type: 'text' }]} empty={{ title: 'No donors yet', text: 'Register your first donor, or let people register themselves on the login page.' }}
        columns={[
          { header: 'Donor', sort: 'name', cell: (d) => <><span className="block font-medium text-ink">{d.fullName}</span><span className="text-sm text-muted">{d.donorNo}</span></> }, { header: 'Group', sort: 'group', cell: (d) => <GroupTag group={d.bloodGroup} /> }, { header: 'City', sort: 'city', cell: (d) => d.city, hide: 'md' }, { header: 'Last donation', sort: 'last', cell: (d) => date(d.lastDonationAt), hide: 'md' },
          { header: 'Availability', cell: (d) => label(d.availability), hide: 'lg' }, { header: 'Identity', cell: (d) => <Status value={d.verificationStatus} />, hide: 'sm' }, { header: 'Screening', cell: (d) => <Status value={d.eligibilityStatus} text={ELIGIBILITY[d.eligibilityStatus]} />, hide: 'sm' },
        ]} />
      {adding && <FormDialog title="Register donor" wide onClose={() => setAdding(false)} submit="Register donor" done="Donor registered" initial={{ country: user.organization!.country, city: user.organization!.city, availability: 'AVAILABLE' }}
        onSubmit={async (v) => { const d = await send<{ id: string }>('POST', '/donors', v); navigate(`/app/donors/${d.id}`); }}
        fields={[...donorFields, { name: 'c', label: 'Donor’s agreement', type: 'heading' }, { name: 'consentData', label: 'The donor agreed that we store and process their record.', type: 'checkbox', required: true }, { name: 'consentSearch', label: 'The donor agreed to appear in donor search.', type: 'checkbox' }, { name: 'consentPhone', label: 'The donor agreed to show their phone number there.', type: 'checkbox', show: (v) => v.consentSearch }, { name: 'consentEmail', label: 'The donor agreed to show their email there.', type: 'checkbox', show: (v) => v.consentSearch }, { name: 'consentReminders', label: 'The donor wants donation reminders.', type: 'checkbox' }]} />}
    </>
  );
}
