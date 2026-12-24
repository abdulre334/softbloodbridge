import { invoke } from '@tauri-apps/api/core';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) { super(message); }
}
export interface Page<T> { data: T[]; page: number; pageSize: number; total: number }
interface Reply { status: number; body?: any; image?: string; saved?: string | null }

/** Calls a command of the Windows program. Nothing here uses the network. */
export async function native<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  try { return await invoke<T>(command, args); } catch (e) {
    const f = e as { code?: string; message?: string };
    throw new ApiError(500, f?.code ?? 'ERROR', f?.message ?? 'Something went wrong. Try again.');
  }
}
async function call(path: string, method: string, body: unknown = null): Promise<Reply> {
  const reply = await native<Reply>('api', { method, path, body });
  if (reply.status < 400) return reply;
  const error = reply.body?.error;
  if (reply.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('bb-signed-out'));
  throw new ApiError(reply.status, error?.code ?? 'ERROR', error?.message ?? 'Something went wrong. Try again.', error?.fields);
}

/** Reads `data` from a normal answer. */
export const get = <T>(path: string): Promise<T> => call(path, 'GET').then((r) => r.body.data);
/** Reads a page of a list. */
export const getPage = <T>(path: string): Promise<Page<T>> => call(path, 'GET').then((r) => r.body);
export const send = <T = null>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body: unknown = {}): Promise<T> => call(path, method, body).then((r) => r.body.data);
/** Asks for a file. The program shows a Windows save dialog and answers with the file name, or null when the person cancelled. */
export const saveFile = (path: string): Promise<string | null> => call(path, 'GET').then((r) => r.saved ?? null);
export const getImage = (path: string): Promise<string> => call(path, 'GET').then((r) => r.image ?? '');

export function query(params: Record<string, string | number | undefined | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const text = q.toString();
  return text ? `?${text}` : '';
}

export interface BackupFile { name: string; size: number; at: number }
export interface AppInfo {
  version: string; demo: boolean; problem: string | null; manage: boolean;
  folder?: string; backupFolder?: string; backups?: BackupFile[]; options?: { dailyBackup: boolean; keepBackups: number }; backupProblem?: string | null;
}
export const appInfo = () => native<AppInfo>('app_info');
