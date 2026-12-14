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
/** Todo o progresso do jogador: qualquer chave 'formula-career-*' (carreira, mundo, temporadas, histórico, dinheiro...),
 *  menos as preferências do aparelho. Chave nova de progresso entra sozinha, desde que use esse prefixo. */
const DEVICE_PREFS = ['formula-career-settings-v1', 'formula-career-steer-mode'];
export function saveKeys(): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('formula-career-') && !DEVICE_PREFS.includes(k)) out.push(k); }
  return out;
}
const STAMP_KEY = 'formula-cloud-stamp-v1'; // quando o save local mudou pela última vez (ms)
const OWNER_KEY = 'formula-cloud-owner-v1'; // de qual conta é o save que está no navegador ('' = sem login)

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
/** Sair: o progresso fica na nuvem da conta e o navegador volta a um jogo sem login, vazio (o próximo jogador não herda nada). */
export async function signOut(): Promise<void> {
  await sb()?.auth.signOut();
  clearLocal();
}
function clearLocal(): void {
  try { for (const k of [...saveKeys(), STAMP_KEY, OWNER_KEY]) localStorage.removeItem(k); } catch { /* ignore */ }
}

function localBlob(): Record<string, string> {
  const o: Record<string, string> = {};
  for (const k of saveKeys()) { const v = localStorage.getItem(k); if (v !== null) o[k] = v; }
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
  const owner = localStorage.getItem(OWNER_KEY) ?? '';
  // save de outra conta neste navegador: nunca mistura, troca pelo desta conta (ou começa do zero)
  if (owner && owner !== current.user.id) {
    clearLocal();
    if (data) applyCloud(data.data as Record<string, string>, cloudT);
    localStorage.setItem(OWNER_KEY, current.user.id);
    return true;
  }
  localStorage.setItem(OWNER_KEY, current.user.id); // jogo sem login passa a ser desta conta
  if (data && cloudT > localStamp()) {
    applyCloud(data.data as Record<string, string>, cloudT);
    return true;
  }
  if (Object.keys(localBlob()).length) await push();
  return false;
}

function applyCloud(blob: Record<string, string>, t: number): void {
  for (const k of saveKeys()) if (!(k in blob)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(blob)) if (k.startsWith('formula-career-') && !DEVICE_PREFS.includes(k)) localStorage.setItem(k, v);
  localStorage.setItem(STAMP_KEY, String(t));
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
