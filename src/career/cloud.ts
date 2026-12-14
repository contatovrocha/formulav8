/**
 * Progresso na nuvem (opcional): login com Google pelo Supabase.
 * O jogo continua salvando no navegador; com login, o mesmo save vai para a tabela formulav8_saves
 * (uma linha por jogador, cada um só lê e grava a sua) e volta em qualquer aparelho.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
const TABLE = 'formulav8_saves';
/** Chaves do localStorage que formam o progresso do jogador. */
export const SAVE_KEYS = ['formula-career-save-v1', 'formula-career-bestlap-v1', 'formula-career-champ-v1', 'formula-career-setup-v1', 'formula-career-team-v1'];
const STAMP_KEY = 'formula-cloud-stamp-v1'; // quando o save local mudou pela última vez (ms)

let client: SupabaseClient | null = null;
export const cloudEnabled = () => !!(URL && KEY);
function sb(): SupabaseClient | null {
  if (!cloudEnabled()) return null;
  client ??= createClient(URL!, KEY!, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  return client;
}

export interface CloudUser { id: string; name: string; email: string; avatar: string | null }
const toUser = (s: Session | null): CloudUser | null => s ? {
  id: s.user.id, email: s.user.email ?? '',
  name: (s.user.user_metadata?.full_name as string) ?? (s.user.user_metadata?.name as string) ?? s.user.email ?? 'Jogador',
  avatar: (s.user.user_metadata?.avatar_url as string) ?? null,
} : null;

let current: Session | null = null;

export async function signInGoogle(): Promise<void> {
  const c = sb(); if (!c) return;
  await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
}
export async function signOut(): Promise<void> { await sb()?.auth.signOut(); }

function localBlob(): Record<string, string> {
  const o: Record<string, string> = {};
  for (const k of SAVE_KEYS) { const v = localStorage.getItem(k); if (v !== null) o[k] = v; }
  return o;
}
const localStamp = () => Number(localStorage.getItem(STAMP_KEY)) || 0;

/** Marca que o save local mudou e manda para a nuvem (com atraso curto, para juntar várias gravações). */
let timer: ReturnType<typeof setTimeout> | undefined;
export function markChanged(): void {
  try { localStorage.setItem(STAMP_KEY, String(Date.now())); } catch { /* ignore */ }
  if (!current) return;
  clearTimeout(timer);
  timer = setTimeout(() => { void push(); }, 800);
}

async function push(): Promise<void> {
  const c = sb(); if (!c || !current) return;
  await c.from(TABLE).upsert({ user_id: current.user.id, data: localBlob(), updated_at: new Date(localStamp() || Date.now()).toISOString() });
}

/**
 * Junta o save do navegador com o da nuvem: fica o mais recente.
 * Retorna true se o local foi trocado pelo da nuvem (o app precisa recarregar o estado).
 */
async function sync(): Promise<boolean> {
  const c = sb(); if (!c || !current) return false;
  const { data, error } = await c.from(TABLE).select('data, updated_at').eq('user_id', current.user.id).maybeSingle();
  if (error) return false;
  const cloudT = data ? Date.parse(data.updated_at as string) : 0;
  if (data && cloudT > localStamp()) {
    const blob = data.data as Record<string, string>;
    for (const k of SAVE_KEYS) { if (k in blob) localStorage.setItem(k, blob[k]); else localStorage.removeItem(k); }
    localStorage.setItem(STAMP_KEY, String(cloudT));
    return true;
  }
  if (Object.keys(localBlob()).length) await push();
  return false;
}

/** Acompanha o login. onUser recebe o jogador (ou null); onPulled avisa que o save veio da nuvem. */
export function watchCloud(onUser: (u: CloudUser | null) => void, onPulled: () => void): () => void {
  const c = sb(); if (!c) return () => {};
  let lastId: string | null = null;
  const { data } = c.auth.onAuthStateChange((_e, s) => {
    current = s; onUser(toUser(s));
    const id = s?.user.id ?? null;
    if (id && id !== lastId) setTimeout(() => { void sync().then((pulled) => pulled && onPulled()); }, 0);
    lastId = id;
  });
  return () => data.subscription.unsubscribe();
}
