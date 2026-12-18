// Histórico de corridas (vem do Strava, que recebe do Zepp/Amazfit).
import { useMemo } from 'react';
import * as store from './store.js';
import { decode, isPoint, fmtPace } from './geo.js';
import { matchRoute, detectIntervals, guessType } from './match.js';
import { routePoints } from './routes.js';

export const RUN = 'onit-run';

export function runPoints(run) {
  if (!run?.line) return [];
  if (run._pts && run._line === run.line) return run._pts;
  let pts = [];
  try { pts = decode(run.line).filter(isPoint); } catch { pts = []; }
  try { Object.defineProperty(run, '_pts', { value: pts, configurable: true, writable: true }); Object.defineProperty(run, '_line', { value: run.line, configurable: true, writable: true }); } catch { /* ok */ }
  return pts;
}

const cache = new Map(); // id+updated -> análise (comparar traçados custa caro)
export function analyze(run, routes) {
  const key = `${run.id}|${run.updated_at}|${routes.length}|${routes.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '')}`;
  if (cache.has(key)) return cache.get(key);
  const match = run.routeId
    ? (() => { const r = routes.find((x) => x.id === run.routeId); return r ? { route: r, cover: 1, onRoute: 1, laps: 1, manual: true } : null; })()
    : matchRoute(runPoints(run), routes, routePoints);
  const intervals = detectIntervals(run.laps);
  const type = run.type || guessType(run, match, intervals);
  const a = { match, intervals, type, pace: run.dist > 0 ? run.moving / (run.dist / 1000) : null };
  cache.set(key, a);
  return a;
}

export function useRuns() {
  const items = store.useKind(RUN);
  return useMemo(() => items.filter((r) => r.start && Number.isFinite(r.dist)).sort((a, b) => (a.start < b.start ? 1 : -1)), [items]);
}

/** escolhe a rota/tipo à mão (sincroniza com o outro aparelho) */
export const setRunMeta = (id, meta) => store.save(RUN, { id, ...meta });

export const dayKey = (iso) => (iso || '').slice(0, 10);
export function fmtDate(run) {
  const d = new Date(run.start);
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }) + ' · ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
export const paceOf = (sec, m) => (m > 0 ? fmtPace(sec / (m / 1000)) : '–');

/** segunda-feira da semana */
export function weekStart(date = new Date()) {
  const d = new Date(date); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
