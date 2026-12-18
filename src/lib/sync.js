// Sincronização PC <-> celular via Supabase (a última alteração vence).
// Usa a mesma conta/tabela do Organizador, mas só mexe nos itens do OnIt (kind 'onit-*').
import { useSyncExternalStore } from 'react';
import { createClient } from '@supabase/supabase-js';
import * as store from './store';

export const KINDS = ['onit-route', 'onit-pref', 'onit-run'];
const CFG = 'onit.cloud';
let client = null;
let user = null;
let channel = null;
let flushing = false;
let flushTimer = null;
let retryTimer = null;
let retryDelay = 5000;
let pulledOnce = false;
let authReady = false;
let snap = { status: 'local', error: '', user: null, configured: false, ready: false, last: null };
const subs = new Set();

function setStatus(status, error = '') {
  snap = { status, error, user, configured: !!client, ready: authReady, last: status === 'synced' ? new Date() : snap.last };
  subs.forEach((f) => f());
}
export const getSyncUser = () => user;
export const useSync = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => snap);

export function getConfig() {
  try {
    const c = JSON.parse(localStorage.getItem(CFG));
    if (c?.url && c?.key) return c;
  } catch { /* vazio */ }
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  return url && key ? { url, key, fromBuild: true } : null;
}
export function setConfig(c) {
  if (c) localStorage.setItem(CFG, JSON.stringify(c)); else localStorage.removeItem(CFG);
  location.reload();
}

export function init() {
  const c = getConfig();
  if (!c) { authReady = true; setStatus('local'); return; }
  try { client = createClient(c.url, c.key, { auth: { storageKey: 'onit-auth' } }); } catch (e) { authReady = true; setStatus('error', e.message); return; }
  setStatus('offline');
  client.auth.onAuthStateChange((_ev, session) => {
    const u = session?.user || null;
    if (!authReady) { authReady = true; if (!u) setStatus(snap.status); }
    if (u?.id === user?.id) return;
    user = u;
    setTimeout(() => (u ? start() : stop()), 0);
  });
  store.setDirtyHandler(scheduleFlush);
  window.addEventListener('online', () => pull());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
  setInterval(() => pull(), 3 * 60_000); // rede de segurança; o normal é chegar em tempo real
}

async function start() {
  const SU = 'onit.syncUser';
  if (localStorage.getItem(SU) !== user.id) { store.markAllDirty(); localStorage.setItem(SU, user.id); }
  pulledOnce = false;
  await pull();
  subscribeRealtime();
}
function subscribeRealtime() {
  if (!client || !user) return;
  if (channel) client.removeChannel(channel);
  channel = client
    .channel('onit-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, (p) => {
      if (p.new?.id && KINDS.includes(p.new.kind)) store.mergeRemote([p.new]);
    })
    .subscribe((st) => {
      // canal caiu (rede trocou, celular dormiu): baixa o que perdeu e reconecta
      if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setTimeout(() => { pull(); subscribeRealtime(); }, 10_000);
    });
}
function stop() {
  if (channel) client.removeChannel(channel);
  channel = null;
  pulledOnce = false;
  setStatus('offline');
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => pull(), retryDelay);
  retryDelay = Math.min(retryDelay * 2, 5 * 60_000);
}

let lastPull = 0;
let lastFull = 0;
let pulling = null;
export function pull() {
  if (!user) return Promise.resolve();
  if (pulling) return pulling;
  pulling = doPull().finally(() => { pulling = null; });
  return pulling;
}
async function doPull() {
  try {
    setStatus('syncing');
    const started = Date.now();
    const full = !lastFull || started - lastFull > 30 * 60_000;
    const since = new Date(lastPull - 10 * 60_000).toISOString();
    const all = [];
    for (let from = 0; ; from += 1000) {
      let q = client.from('items').select('id,kind,data,updated_at,deleted').in('kind', KINDS);
      if (!full) q = q.gt('updated_at', since);
      const { data, error } = await q.order('id').range(from, from + 999);
      if (error) throw error;
      all.push(...data);
      if (data.length < 1000) break;
    }
    store.mergeRemote(all);
    lastPull = started;
    if (full) lastFull = started;
    pulledOnce = true;
    retryDelay = 5000;
    await flush(true);
  } catch (e) {
    setStatus(navigator.onLine ? 'error' : 'offline', e.message);
    scheduleRetry();
  }
}

function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flush(), 600);
}

async function flush(force = false) {
  // nunca envia antes de baixar: evita sobrescrever na nuvem algo mais novo feito no outro aparelho
  if (!user || !pulledOnce || (flushing && !force)) return;
  const items = store.getDirty();
  if (!items.length) { setStatus('synced'); return; }
  flushing = true;
  let ok = true;
  try {
    setStatus('syncing');
    for (let i = 0; i < items.length; i += 200) {
      const { error } = await client.from('items').upsert(items.slice(i, i + 200).map(store.toRow));
      if (error) throw error;
    }
    store.clearDirty(items);
    setStatus('synced');
  } catch (e) {
    ok = false;
    setStatus(navigator.onLine ? 'error' : 'offline', e.message);
    scheduleRetry();
  } finally {
    flushing = false;
  }
  if (ok && store.getDirty().length) scheduleFlush();
}

export async function signIn(email, password) {
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
export async function signUp(email, password) {
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  return !data.session;
}
export async function resetPassword(email) {
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
  if (error) throw error;
}
export async function signOut() { await client.auth.signOut(); }

/** chama a função onit-strava no Supabase com o login atual */
export async function callFn(path, body = {}) {
  if (!client) throw new Error('Sincronização não configurada.');
  const { data } = await client.auth.getSession();
  const jwt = data.session?.access_token;
  if (!jwt) throw new Error('Entre na sua conta (Ajustes) primeiro.');
  const c = getConfig();
  let r;
  try {
    r = await fetch(`${c.url}/functions/v1/onit-strava${path}`, { method: 'POST', headers: { Authorization: `Bearer ${jwt}`, apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Sem conexão com o servidor.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && !j.path) throw new Error('A função do Strava ainda não foi publicada no Supabase.');
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}
