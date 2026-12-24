import type { ReactNode } from 'react';
import { Notice, PageHeader } from '../../components/ui.tsx';
import { t } from '../../lib/i18n.ts';
import { useSession } from '../../lib/session.tsx';

const Block = ({ title, children }: { title: string; children: ReactNode }) => <section className="grid gap-x-12 gap-y-3 border-t border-line py-9 md:grid-cols-[1fr_1.6fr]"><h2 className="wide text-[24px] leading-tight">{t(title)}</h2><div className="max-w-[62ch] space-y-3 text-[17px]">{children}</div></section>;
const P = ({ children }: { children: string }) => <p>{t(children)}</p>;

export function Privacy() {
  const { config } = useSession();
  return (
    <div className="mx-auto w-full max-w-5xl px-6 pt-28 pb-14">
      <PageHeader back={{ to: '/register', label: 'Create an account' }} title="Privacy and safety" description="What people can see, and what the software will never decide." />
      <div className="mb-8"><Notice tone="warn" title="Clinical safety">Compatibility suggestions are advisory. Crossmatching, laboratory testing and a decision by a qualified professional are always required.</Notice></div>
      <Block title="Donors"><P>A donor appears in searches only after agreeing to it. Results show a first name, an initial, the blood group and the city. Phone and email appear only if the donor chose to share them.</P><P>Health screening records are visible only to authorized staff of the organization that recorded them.</P></Block>
      <Block title="Patients"><P>Names and medical notes stay inside the organization that created the record. Suppliers see a reference number. Public emergency posts contain no patient details and must be verified first.</P></Block>
      <Block title="Organizations"><P>Each organization has its own private workspace. Others see only its public profile, the requests sent to them and the units transferred to them.</P></Block>
      <Block title="Records"><P>Everything is stored on this computer. The program sends nothing over the internet.</P><P>Stock movements and important actions are written to a history that cannot be edited.</P></Block>
      <Block title="Questions"><p>{t('The organization that runs this program is responsible for the data in it.')} {config.supportEmail && <a className="link" href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a>}</p></Block>
    </div>
  );
}
