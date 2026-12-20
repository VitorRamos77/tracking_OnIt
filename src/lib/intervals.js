// Histórico automático: relógio → Zepp → Intervals.icu → OnIt.
// O Intervals.icu aceita chamadas direto do navegador, então não há servidor no meio.
// A chave fica só neste aparelho; as corridas importadas sincronizam com os outros pela sua conta.
import { useSyncExternalStore } from 'react';
import { encode, simplify, isPoint } from './geo.js';
const RUN = 'onit-run'; // igual a runs.js (o armazenamento é carregado só na hora de sincronizar)

const API = 'https://intervals.icu/api/v1';
const KEY = 'onit.intervals';
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const PER_SYNC = 20; // detalhes por vez (o resto vem na próxima)

// ---------- configuração (só neste aparelho) ----------
let cfg = load();
const subs = new Set();
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function put(patch) {
  cfg = { ...cfg, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ok */ }
  subs.forEach((f) => f());
}
export const useIntervals = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => cfg);
export const getIntervals = () => cfg;

// ---------- chamadas ----------
async function api(path, key = cfg.key) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  let r;
  try {
    r = await fetch(API + path, { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key) }, signal: ctl.signal });
  } catch {
    throw new Error('Sem conexão com o Intervals.icu.');
  } finally { clearTimeout(t); }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Chave do Intervals.icu inválida.'), { auth: true });
  if (r.status === 429) throw new Error('Intervals.icu pediu uma pausa (muitas chamadas). Tente em alguns minutos.');
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Intervals.icu: erro ${r.status}`);
  return r.json();
}

/** confere a chave e guarda */
export async function connect(key) {
  key = String(key || '').trim();
  if (key.length < 10) throw new Error('Cole a API Key do Intervals.icu (Settings → Developer Settings).');
  const me = await api('/athlete/0', key);
  put({ key, athlete: me?.name || me?.firstname || '', athleteId: me?.id || '', connectedAt: new Date().toISOString(), lastSync: null, error: '' });
  return syncRuns({ days: 30 });
}
export function disconnect() { try { localStorage.removeItem(KEY); } catch { /* ok */ } cfg = {}; subs.forEach((f) => f()); }

// ---------- conversão ----------
const day = (d) => new Date(d).toISOString().slice(0, 10);

/** streams do Intervals.icu -> { latlng:[[lat,lng]], distance:[], time:[], altitude:[], heartrate:[] } */
export function readStreams(list) {
  const out = {};
  for (const s of Array.isArray(list) ? list : []) {
    if (!s?.type || !Array.isArray(s.data)) continue;
    if (s.type === 'latlng') {
      // formato 1: data = latitudes, data2 = longitudes; formato 2: data = [[lat,lng]]
      out.latlng = Array.isArray(s.data2) ? s.data.map((la, i) => [la, s.data2[i]]) : s.data;
    } else out[s.type] = s.data;
  }
  if (out.latlng) out.latlng = out.latlng.filter((p) => Array.isArray(p) && isPoint(p) && !(p[0] === 0 && p[1] === 0));
  return out;
}

/** parciais por km a partir dos streams */
export function kmSplits(st) {
  const d = st.distance, t = st.time;
  if (!d?.length || !t?.length) return [];
  const out = [];
  let i0 = 0, next = 1000;
  for (let i = 1; i < d.length; i++) {
    if (d[i] == null || t[i] == null) continue;
    if (d[i] >= next || i === d.length - 1) {
      const dist = d[i] - d[i0];
      if (dist < 200 && i === d.length - 1) break; // sobra muito curta
      const hr = st.heartrate?.slice(i0, i + 1).filter((v) => v > 0);
      const alt = st.altitude;
      out.push({
        d: Math.round(dist), t: Math.round(t[i] - t[i0]),
        hr: hr?.length ? Math.round(hr.reduce((a, b) => a + b, 0) / hr.length) : null,
        z: alt?.[i] != null && alt?.[i0] != null ? Math.round(alt[i] - alt[i0]) : 0,
      });
      i0 = i; next += 1000;
    }
  }
  return out;
}

const thin = (arr, n = 120) => {
  if (!arr?.length) return undefined;
  const step = Math.max(1, Math.ceil(arr.length / n));
  return arr.filter((_, i) => i % step === 0).map((v) => (v == null ? null : Math.round(v * 10) / 10));
};

export function toRun(a, st, ivs) {
  const pts = st.latlng?.length > 1 ? simplify(st.latlng, 3) : [];
  return {
    id: `icu-${a.id}`,
    source: 'intervals',
    ext_id: a.id,
    url: `https://intervals.icu/activities/${a.id}`,
    name: a.name || 'Corrida',
    sport: a.type,
    start: a.start_date ? new Date(a.start_date).toISOString() : new Date(a.start_date_local).toISOString(),
    start_local: a.start_date_local,
    dist: Math.round(a.distance || 0),
    moving: a.moving_time || a.elapsed_time || 0,
    elapsed: a.elapsed_time || 0,
    gain: Math.round(a.total_elevation_gain || 0),
    hr: a.average_heartrate || null,
    hr_max: a.max_heartrate || null,
    cadence: a.average_cadence ? Math.round(a.average_cadence < 120 ? a.average_cadence * 2 : a.average_cadence) : null,
    calories: a.calories || null,
    device: a.device_name || null,
    line: pts.length > 1 ? encode(pts) : '',
    splits: kmSplits(st),
    // intervalos detectados pelo Intervals.icu (WORK = tiro, RECOVERY = trote)
    laps: (ivs || []).filter((x) => x.distance > 0).map((x) => ({ d: Math.round(x.distance), t: x.moving_time || x.elapsed_time, hr: x.average_heartrate || null, work: x.type === 'WORK' })),
    streams: { altitude: thin(st.altitude), distance: thin(st.distance) },
  };
}

// ---------- sincronizar ----------
let running = null;
/** busca corridas novas; devolve { found, saved, pending } */
export function syncRuns({ days } = {}) {
  if (!cfg.key) return Promise.resolve({ found: 0, saved: 0, pending: 0 });
  if (running) return running;
  running = (async () => {
    put({ syncing: true });
    try {
      const store = await import('./store.js');
      const since = days ? Date.now() - days * 86400e3 : cfg.lastSync ? new Date(cfg.lastSync).getTime() - 3 * 86400e3 : Date.now() - 30 * 86400e3;
      const list = (await api(`/athlete/0/activities?oldest=${day(since)}&newest=${day(Date.now() + 86400e3)}`)) || [];
      const runs = list.filter((a) => RUN_TYPES.has(a.type) && a.distance > 0); // corridas que vieram pelo Strava chegam vazias
      const todo = runs.filter((a) => {
        const old = store.rawItem(`icu-${a.id}`);
        return !old || old.deleted ? !old?.deleted : old.dist !== Math.round(a.distance) || old.name !== a.name || old.moving !== a.moving_time;
      });
      let saved = 0;
      for (const a of todo.slice(0, PER_SYNC)) {
        const [streams, ivs] = await Promise.all([
          api(`/activity/${a.id}/streams.json?types=latlng,distance,time,altitude,heartrate`).catch(() => []),
          api(`/activity/${a.id}/intervals`).catch(() => null),
        ]);
        const st = readStreams(streams);
        if (!st.latlng?.length) {
          const map = await api(`/activity/${a.id}/map`).catch(() => null);
          if (Array.isArray(map?.latlngs)) st.latlng = map.latlngs.filter((p) => Array.isArray(p) && isPoint(p));
        }
        // save() mescla: a rota/tipo que você escolheu no app continuam
        store.save(RUN, toRun(a, st, ivs?.icu_intervals));
        saved++;
      }
      const skipped = list.filter((a) => RUN_TYPES.has(a.type) && !(a.distance > 0)).length;
      put({ lastSync: new Date().toISOString(), error: '', syncing: false, viaStrava: skipped });
      return { found: runs.length, saved, pending: Math.max(0, todo.length - saved), viaStrava: skipped };
    } catch (e) {
      put({ error: e.message, syncing: false });
      throw e;
    } finally { running = null; }
  })();
  return running;
}

/** sincroniza ao abrir e quando o app volta para a tela (no máx. a cada 3 min) */
export function initIntervals() {
  const tick = () => {
    if (!cfg.key || document.hidden) return;
    const last = cfg.lastSync ? new Date(cfg.lastSync).getTime() : 0;
    if (Date.now() - last > 3 * 60_000) syncRuns().catch(() => {});
  };
  setTimeout(tick, 2500);
  document.addEventListener('visibilitychange', tick);
  setInterval(tick, 10 * 60_000);
}
