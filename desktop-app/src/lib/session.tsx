import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { OrgType, Permission, RoleCode } from '../../shared/domain.ts';
import { get } from './api.ts';
import { setFormat } from './format.ts';
import { setLanguage } from './i18n.ts';

export interface OrgSettings {
  timezone: string; dateFormat: string; language: string; volumeUnit: string; temperatureUnit: string; hemoglobinUnit: string; lowStockThreshold: number; expiryWarningDays: number;
  reservationHours: number; donationIntervalDays: number; requireSecondVerifier: boolean; requireCrossmatch: boolean; requiredTests: string[]; shelfLifeDays: Record<string, number>;
}
export interface User {
  id: string; email: string; fullName: string; phone: string | null; role: RoleCode; language: string | null; verified: boolean; donorId: string | null;
  permissions: Permission[];
  organization: { id: string; name: string; type: OrgType; status: string; city: string; country: string; logoFileId: string | null; isDemo: boolean; settings: OrgSettings } | null;
}
export interface PlatformConfig {
  platformName: string; supportEmail: string; defaultTimezone: string; defaultDateFormat: string; defaultLanguage: string; allowRegistration: boolean; allowOrganizationRegistration: boolean;
  publicEmergencyBoard: boolean; autoLockMinutes: number; demoMode: boolean; needsSetup: boolean;
}

const Context = createContext<{ user: User | null; config: PlatformConfig; refresh: () => Promise<void> } | null>(null);

export function SessionProvider({ children, fallback, failed }: { children: ReactNode; fallback: ReactNode; failed: (retry: () => void) => ReactNode }) {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => get<User | null>('/auth/me'), staleTime: 60_000 });
  const config = useQuery({ queryKey: ['config'], queryFn: () => get<PlatformConfig>('/public/config'), staleTime: 300_000 });
  useEffect(() => {
    const out = () => client.setQueryData(['me'], null);
    window.addEventListener('bb-signed-out', out);
    return () => window.removeEventListener('bb-signed-out', out);
  }, [client]);
  if ((me.isError && !me.data) || (config.isError && !config.data)) return failed(() => { void me.refetch(); void config.refetch(); });
  if (me.isPending || config.isPending) return fallback;

  const user = me.data ?? null;
  const settings = user?.organization?.settings;
  setFormat({
    timezone: settings?.timezone ?? config.data!.defaultTimezone, dateFormat: settings?.dateFormat ?? config.data!.defaultDateFormat,
    volumeUnit: settings?.volumeUnit ?? 'mL', temperatureUnit: settings?.temperatureUnit ?? 'C', hemoglobinUnit: settings?.hemoglobinUnit ?? 'g/dL',
  });
  setLanguage(user?.language ?? settings?.language ?? config.data!.defaultLanguage);
  const refresh = async () => { await Promise.all([me.refetch(), config.refetch()]); };
  return <Context.Provider value={{ user, config: config.data!, refresh }}>{children}</Context.Provider>;
}

export const useSession = () => useContext(Context)!;
/** For screens behind the login, where a user always exists. */
export const useUser = () => useSession().user!;
export const useCan = () => {
  const { user } = useSession();
  // Mirrors the server: until an organization is approved, only its own profile and staff are open.
  const limited = user?.organization && user.organization.status !== 'ACTIVE';
  return (...any: Permission[]) => any.some((p) => user?.permissions.includes(p) && (!limited || p.startsWith('org.')));
};
