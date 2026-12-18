// Armazenamento local (offline-first). Cada item: { id, kind, updated_at, deleted, ...campos }
// Tudo funciona sem internet; a sincronização só copia as mudanças para a nuvem.
import { useSyncExternalStore } from 'react';

const KEY = 'onit.v1';
const listeners = new Set();
const cache = new Map();
let db = load();
let onDirty = () => {};

function load() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY));
    if (r && r.items && typeof r.items === 'object') return { items: r.items, dirty: Array.isArray(r.dirty) ? r.dirty : [] };
  } catch { /* dados corrompidos: começa vazio, mas guarda a cópia */
    try { localStorage.setItem(KEY + '.corrompido', localStorage.getItem(KEY) || ''); } catch { /* sem espaço */ }
  }
  return { items: {}, dirty: [] };
}
let persistError = '';
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    persistError = '';
  } catch (e) {
    persistError = 'Não foi possível salvar neste aparelho (' + e.name + ').';
    console.error(e);
  }
}
export const getPersistError = () => persistError;
function emit() { cache.clear(); listeners.forEach((l) => l()); }
function markDirty(id) { if (!db.dirty.includes(id)) db.dirty.push(id); }

window.addEventListener('storage', (e) => { if (e.key === KEY) { db = load(); emit(); } });

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export const setDirtyHandler = (f) => { onDirty = f; };

export function getAll(kind) {
  if (!cache.has(kind)) cache.set(kind, Object.values(db.items).filter((i) => i.kind === kind && !i.deleted));
  return cache.get(kind);
}
export const useKind = (kind) => useSyncExternalStore(subscribe, () => getAll(kind));
export const getItem = (id) => (db.items[id] && !db.items[id].deleted ? db.items[id] : null);
/** existe (mesmo apagado)? — usado para não recriar sugestões que o usuário apagou */
export const known = (id) => !!db.items[id];
export const rawItem = (id) => db.items[id] || null;

export function save(kind, obj) {
  const id = obj.id || uid();
  const item = { ...db.items[id], ...obj, id, kind, updated_at: new Date().toISOString(), deleted: false };
  db.items[id] = item;
  markDirty(id); persist(); emit(); onDirty();
  return item;
}

export function remove(id) {
  const it = db.items[id];
  if (!it) return;
  db.items[id] = { id: it.id, kind: it.kind, updated_at: new Date().toISOString(), deleted: true };
  markDirty(id); persist(); emit(); onDirty();
}

/** grava sem marcar para envio (sugestões do catálogo que o usuário ainda não mexeu) */
export function putLocal(items) {
  for (const it of items) db.items[it.id] = it;
  persist(); emit();
}

/** tira do aparelho sem avisar a nuvem (itens que nunca foram enviados) */
export function dropLocal(ids) {
  for (const id of ids) delete db.items[id];
  db.dirty = db.dirty.filter((id) => !ids.includes(id));
  persist(); emit();
}

// ---- preferências sincronizadas ----
const usePrefs = () => useKind('onit-pref');
export function usePref(name, fallback) {
  const p = usePrefs().find((x) => x.id === 'onit-pref-' + name);
  return p && p.value !== undefined ? p.value : fallback;
}
export function getPref(name, fallback) {
  const p = getItem('onit-pref-' + name);
  return p && p.value !== undefined ? p.value : fallback;
}
export const setPref = (name, value) => save('onit-pref', { id: 'onit-pref-' + name, value });

// ---- usado pela sincronização ----
/** ao entrar numa conta pela primeira vez: envia o que foi criado/editado aqui (não as sugestões intocadas) */
export function markAllDirty() {
  for (const [id, it] of Object.entries(db.items)) if (!it.pristine) markDirty(id);
  persist();
}
export const getDirty = () => db.dirty.map((id) => db.items[id]).filter(Boolean);
export function clearDirty(items) {
  const sent = new Map(items.map((i) => [i.id, i.updated_at]));
  db.dirty = db.dirty.filter((id) => !(sent.has(id) && db.items[id]?.updated_at === sent.get(id)));
  persist();
}
export function toRow(item) {
  const { id, kind, updated_at, deleted, ...data } = item;
  return { id, kind, updated_at, deleted: !!deleted, data: { ...data, pristine: undefined } };
}
export function mergeRemote(rows) {
  let changed = false;
  for (const r of rows) {
    if (!r || !r.id || !r.kind) continue;
    const local = db.items[r.id];
    if (!local || new Date(r.updated_at) > new Date(local.updated_at)) {
      db.items[r.id] = { ...(r.data || {}), id: r.id, kind: r.kind, updated_at: r.updated_at, deleted: !!r.deleted };
      delete db.items[r.id].pristine;
      db.dirty = db.dirty.filter((x) => x !== r.id);
      changed = true;
    }
  }
  if (changed) { persist(); emit(); }
}

// ---- backup ----
export const exportAll = () => JSON.stringify({ app: 'onit', exported_at: new Date().toISOString(), items: Object.values(db.items) }, null, 1);
export function importAll(json) {
  const data = JSON.parse(json);
  if (!Array.isArray(data.items)) throw new Error('Arquivo inválido');
  let n = 0;
  for (const it of data.items) {
    if (!it?.id || !it.kind || !String(it.kind).startsWith('onit-')) continue;
    const local = db.items[it.id];
    if (!local || new Date(it.updated_at) > new Date(local.updated_at)) { db.items[it.id] = it; markDirty(it.id); n++; }
  }
  persist(); emit(); onDirty();
  return n;
}
