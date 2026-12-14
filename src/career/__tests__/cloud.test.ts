import { beforeEach, describe, expect, it, vi } from 'vitest';

// banco falso: uma linha por conta
const db = new Map<string, { data: Record<string, string>; updated_at: string }>();
let authCb: ((e: string, s: unknown) => void) | null = null;
const session = (id: string) => ({ user: { id, email: `${id}@x`, user_metadata: {} } });
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: typeof authCb) => { authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; },
      signOut: async () => { authCb?.('SIGNED_OUT', null); },
    },
    from: () => ({
      select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: db.get(id) ?? null, error: null }) }) }),
      upsert: async (row: { user_id: string; data: Record<string, string>; updated_at: string }) => { db.set(row.user_id, { data: row.data, updated_at: row.updated_at }); return { error: null }; },
    }),
  }),
}));

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null,
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co');
vi.stubEnv('VITE_SUPABASE_KEY', 'k');
const CHAMP = 'formula-career-champ-v1';
const tick = () => new Promise((r) => setTimeout(r, 20));

describe('cada conta tem o seu jogo', () => {
  beforeEach(() => { db.clear(); store.clear(); });
  it('jogo sem login vira da conta; outra conta no mesmo navegador não herda; sair limpa', async () => {
    const cloud = await import('../cloud');
    cloud.watchCloud(() => {}, () => {});
    store.set(CHAMP, '{"round":2}'); cloud.markChanged();
    authCb!('SIGNED_IN', session('victor')); await tick();
    expect(db.get('victor')?.data[CHAMP]).toBe('{"round":2}');

    await cloud.signOut();
    expect(store.get(CHAMP)).toBeUndefined();

    authCb!('SIGNED_IN', session('ana')); await tick();
    expect(db.get('ana')?.data[CHAMP]).toBeUndefined(); // Ana começa do zero
    store.set(CHAMP, '{"round":0}'); cloud.markChanged(); await new Promise((r) => setTimeout(r, 900));
    expect(db.get('ana')?.data[CHAMP]).toBe('{"round":0}');
    expect(db.get('victor')?.data[CHAMP]).toBe('{"round":2}'); // o do Victor intacto

    // Ana não saiu e o Victor entra no mesmo navegador: troca pelo dele
    authCb!('SIGNED_IN', session('victor')); await tick();
    expect(store.get(CHAMP)).toBe('{"round":2}');
  });
});
