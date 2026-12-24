import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Bloodstream } from '../components/Bloodstream.tsx';
import { Logo } from '../components/Logo.tsx';
import { LanguagePicker, ThemeToggle } from '../components/Preferences.tsx';
import { t } from '../lib/i18n.ts';
import { native } from '../lib/api.ts';
import { useSession } from '../lib/session.tsx';
import { useDemo } from '../pages/auth/Links.tsx';

/** Screens before the login. The program has no website pages: it opens at the login and continues in the workspace. */
export function PublicLayout() {
  const { config } = useSession();
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      {config.demoMode && <DemoBanner />}
      <main id="main" className="relative flex grow flex-col">
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-4 px-6 py-5 sm:px-8">
          <Link to="/login" className="pointer-events-auto"><Logo name={config.platformName} onDark /></Link>
          <div className="pointer-events-auto flex items-center gap-2"><LanguagePicker className="control w-auto max-sm:hidden" /><ThemeToggle className="text-white hover:bg-white/10 lg:text-ink lg:hover:bg-sunken" /></div>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
export function DemoBanner() {
  const demo = useDemo();
  return <p className="demo-banner bg-[#f4c95d] px-4 py-1.5 text-center text-[13.5px] font-semibold text-[#2c1f00]">{t('Demo mode: every person, organization and record here is fictional.')} <button type="button" className="ms-2 underline underline-offset-2" disabled={demo.isPending} onClick={() => demo.mutate(false)}>{t('Leave the demo')}</button></p>;
}
/** Sign-in and registration: the backdrop on one side, the form on the other. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <div className="grid grow bg-surface lg:grid-cols-[0.85fr_1fr]">
      <div className="deep relative min-h-40 lg:min-h-0"><Bloodstream /><p className="wide sticky top-[62dvh] z-10 hidden max-w-[13ch] p-12 text-[clamp(2rem,3.3vw,3.4rem)] leading-[1.02] lg:block">{t('Every unit has someone waiting for it')}</p><button type="button" onClick={() => native('open_link', { name: 'studio' })} className="absolute start-12 bottom-6 z-10 hidden items-center gap-1 text-[13.5px] text-white/60 hover:text-white lg:inline-flex">Designed and Built by ARSoft Labs<ArrowUpRight size={14} aria-hidden /></button></div>
      <div className="flex items-center justify-center px-5 py-10 sm:px-10 lg:py-28"><div className="w-full max-w-xl">{children}</div></div>
    </div>
  );
}
