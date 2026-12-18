/**
 * Cliente da API do CrimsonFinance.
 * - Access token curto (15 min) + refresh token rotativo, renovado automaticamente num 401.
 * - Várias requisições que falham juntas compartilham UMA renovação (evita queimar o refresh token).
 * - Trade-off consciente: tokens ficam no localStorage. Como a API não usa cookies, não há CSRF;
 *   o risco é XSS — mitigado por React (escapa tudo) e por não haver HTML de terceiros no app.
 */
import type { BackupFile } from './backup';

export interface User {
  id: string;
  name: string;
  email: string;
}
interface Session {
  user: User;
  accessToken: string;
  refreshToken: string;
}

const KEY_SESSION = 'cf.session';
const KEY_SERVER = 'cf.server';
const KEY_VERSION = 'cf.syncVersion';
const KEY_LAST_SYNC = 'cf.lastSync';

const DEFAULT_SERVER = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:3333';

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* armazenamento indisponível: a sessão dura só enquanto a página estiver aberta */
  }
}

let session: Session | null = read<Session>(KEY_SESSION);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const auth = {
  get user() {
    return session?.user ?? null;
  },
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export function getServer(): string {
  return read<string>(KEY_SERVER) || DEFAULT_SERVER;
}
export function setServer(url: string) {
  write(KEY_SERVER, url.trim().replace(/\/+$/, '') || null);
}

export const syncState = {
  get version() {
    return read<number>(KEY_VERSION) ?? 0;
  },
  get lastSync() {
    return read<string>(KEY_LAST_SYNC);
  },
  save(version: number) {
    write(KEY_VERSION, version);
    write(KEY_LAST_SYNC, new Date().toISOString());
  },
};

function setSession(s: Session | null) {
  session = s;
  write(KEY_SESSION, s);
  if (!s) {
    write(KEY_VERSION, null);
    write(KEY_LAST_SYNC, null);
  }
  emit();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Avisa a interface quando o servidor demora (plano gratuito "acordando"). */
export let onSlowRequest: (slow: boolean) => void = () => {};
export function setSlowHandler(fn: (slow: boolean) => void) {
  onSlowRequest = fn;
}

async function raw(path: string, init: RequestInit & { token?: string } = {}) {
  const headers: Record<string, string> = {};
  if (init.body) headers['content-type'] = 'application/json';
  if (init.token) headers.authorization = `Bearer ${init.token}`;

  const timer = setTimeout(() => onSlowRequest(true), 3000);
  let res: Response;
  try {
    res = await fetch(`${getServer()}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, `Não foi possível conectar ao servidor (${getServer()}). Verifique sua internet ou o endereço do servidor.`);
  } finally {
    clearTimeout(timer);
    onSlowRequest(false);
  }
  const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? `Erro ${res.status}`, body);
  return body;
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      if (!session) return false;
      setSession((await raw('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: session.refreshToken }) })) as Session);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSession(null);
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function authed<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!session) throw new ApiError(401, 'Entre na sua conta primeiro.');
  try {
    return (await raw(path, { ...init, token: session.accessToken })) as T;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
    if (!(await refresh())) throw new ApiError(401, 'Sua sessão expirou. Entre novamente.');
    return (await raw(path, { ...init, token: session!.accessToken })) as T;
  }
}

export const api = {
  async register(name: string, email: string, password: string) {
    setSession((await raw('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) })) as Session);
  },
  async login(email: string, password: string) {
    setSession((await raw('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })) as Session);
  },
  async logout() {
    const token = session?.refreshToken;
    setSession(null);
    if (token) await raw('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken: token }) }).catch(() => {});
  },
  async deleteAccount(password: string) {
    await authed('/me', { method: 'DELETE', body: JSON.stringify({ password }) });
    setSession(null);
  },
  download: () => authed<BackupFile & { serverVersion: number }>('/sync'),
  upload: (backup: BackupFile, baseVersion: number, force = false) =>
    authed<{ serverVersion: number; counts: Record<string, number> }>('/sync', {
      method: 'PUT',
      body: JSON.stringify({ baseVersion, force, backup: { app: backup.app, version: backup.version, data: backup.data } }),
    }),
};
