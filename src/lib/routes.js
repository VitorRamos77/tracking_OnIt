// Modelo de rota, tipos de treino, catálogo de sugestões e GPX.
import { useMemo } from 'react';
import catalog from '../data/catalog.json';
import * as store from './store';
import { decode, encode, lengthOf, isPoint, haversine, fmtPace, parsePace, round5, simplify, climb } from './geo.js';

export const KIND = 'onit-route';

export const TYPES = {
  tiros: { label: 'Tiros', emoji: '⚡', color: '#ff5d5d', desc: 'Retas planas e marcáveis, sem cruzamentos: para repetir distâncias em ritmo forte.' },
  fartlek: { label: 'Fartlek', emoji: '🎲', color: '#ffb02e', desc: 'Percursos sem parada em que dá para variar o ritmo por tempo ou por referências (postos, árvores).' },
  continua: { label: 'Contínua', emoji: '➰', color: '#3ecf8e', desc: 'Voltas e idas-e-voltas sem sinal de trânsito para manter o ritmo constante.' },
  longao: { label: 'Longão', emoji: '🛣️', color: '#4da3ff', desc: 'Distâncias longas (12 km+), com água pelo caminho.' },
  subida: { label: 'Subida', emoji: '⛰️', color: '#c084fc', desc: 'Ladeiras e trilhas para força e economia de corrida.' },
  regenerativo: { label: 'Regenerativo', emoji: '🌿', color: '#5eead4', desc: 'Lugares agradáveis e sombreados para trotar leve no dia seguinte ao treino forte.' },
};
export const TYPE_KEYS = Object.keys(TYPES);

export const DEFAULT_PACES = { facil: '5:45', moderado: '5:20', limiar: '4:55', tiro: '4:35', forte: '4:20' };
export const PACE_LABELS = { facil: 'Fácil', moderado: 'Moderado', limiar: 'Limiar', tiro: 'Tiro (ritmo de 5 km)', forte: 'Forte (400–800 m)' };
// dia da semana (0 = domingo) -> tipo de treino; segue o plano do Organizador (Seg tiros, Qua fartlek, Sex contínua)
export const DEFAULT_PLAN = { 0: 'longao', 1: 'tiros', 2: 'regenerativo', 3: 'fartlek', 4: '', 5: 'continua', 6: '' };
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** troca {facil} etc. pelo ritmo configurado */
export function fillPaces(text, paces) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (paces?.[k] ? paces[k] : DEFAULT_PACES[k] || m));
}

/** pontos da rota com proteção contra dados estragados */
export function routePoints(r) {
  if (!r) return [];
  if (r._pts && r._line === r.line) return r._pts;
  let pts = [];
  try { pts = typeof r.line === 'string' ? decode(r.line) : []; } catch { pts = []; }
  pts = pts.filter(isPoint);
  try { Object.defineProperty(r, '_pts', { value: pts, configurable: true, writable: true }); Object.defineProperty(r, '_line', { value: r.line, configurable: true, writable: true }); } catch { /* congelado */ }
  return pts;
}

export function normalize(r) {
  const types = Array.isArray(r.types) ? r.types.filter((t) => TYPES[t]) : [];
  return {
    ...r,
    name: String(r.name || 'Rota sem nome').slice(0, 120),
    types,
    dist: Number.isFinite(r.dist) ? r.dist : lengthOf(routePoints(r)),
    gain: Number.isFinite(r.gain) ? r.gain : 0,
    elev: Array.isArray(r.elev) ? r.elev.filter(Number.isFinite) : [],
    workouts: Array.isArray(r.workouts) ? r.workouts.filter((w) => w && w.title) : [],
  };
}

export function useRoutes() {
  const items = store.useKind(KIND);
  return useMemo(() => items.map(normalize).filter((r) => routePoints(r).length >= 2).sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || a.name.localeCompare(b.name, 'pt')), [items]);
}

export function saveRoute(r) {
  const pts = r.points || routePoints(r);
  const { points, _pts, _line, pristine, ...rest } = r;
  const line = encode(round5(pts));
  return store.save(KIND, { ...rest, line, dist: Math.round(lengthOf(pts)), source: rest.source || 'user', created_at: rest.created_at || new Date().toISOString() });
}
export const deleteRoute = (id) => store.remove(id);
export const toggleFavorite = (r) => store.save(KIND, { id: r.id, favorite: !r.favorite });

// ---- catálogo de sugestões ----
// Sugestões entram como "pristine": ficam só no aparelho até você mexer nelas (aí sincronizam).
// Se você apagar uma sugestão, ela não volta. Versões novas do catálogo atualizam as que você não editou.
const OLD = '2000-01-01T00:00:00.000Z';
export function seedCatalog() {
  const add = [];
  for (const c of catalog.routes || []) {
    const cur = store.rawItem(c.id);
    if (cur && !(cur.pristine && cur.catalogVersion !== catalog.version)) continue;
    add.push({ ...c, id: c.id, kind: KIND, source: 'catalog', catalogVersion: catalog.version, pristine: true, updated_at: OLD, deleted: false });
  }
  if (add.length) store.putLocal(add);
  // sugestões que saíram do catálogo (ex.: mudou de cidade) somem — só as que você nunca editou
  const ids = new Set((catalog.routes || []).map((c) => c.id));
  const gone = store.getAll(KIND).filter((r) => r.source === 'catalog' && r.pristine && !ids.has(r.id));
  if (gone.length) store.dropLocal(gone.map((r) => r.id));
  return add.length;
}
export const catalogInfo = { version: catalog.version, count: (catalog.routes || []).length };

// ---- sugestão do dia ----
export function rankFor(routes, type, here) {
  return routes
    .filter((r) => !type || r.types.includes(type))
    .map((r) => {
      const start = routePoints(r)[0];
      const d = here && start ? haversine(here, start) : null;
      const primary = r.types[0] === type ? 0 : 1;
      return { r, d, score: (r.favorite ? -1 : 0) + primary + (d == null ? 0 : d / 3000) };
    })
    .sort((a, b) => a.score - b.score);
}

/** tempo estimado no ritmo do tipo principal */
export function estimate(r, paces) {
  const key = { tiros: 'moderado', fartlek: 'moderado', continua: 'facil', longao: 'facil', subida: 'facil', regenerativo: 'facil' }[r.types[0]] || 'facil';
  const p = parsePace(paces?.[key] || DEFAULT_PACES[key]);
  const climbPenalty = (r.gain || 0) * 6; // ≈ 6 s por metro subido
  return p ? (r.dist / 1000) * p + climbPenalty : null;
}
export { fmtPace };

// ---- GPX ----
const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
export function toGPX(r) {
  const pts = routePoints(r);
  const trk = pts.map(([la, ln]) => `<trkpt lat="${la.toFixed(6)}" lon="${ln.toFixed(6)}"></trkpt>`).join('\n      ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="OnIt Rotas" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(r.name)}</name></metadata>
  <trk>
    <name>${esc(r.name)}</name>
    <type>running</type>
    <trkseg>
      ${trk}
    </trkseg>
  </trk>
</gpx>`;
}

export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Arquivo GPX inválido');
  const name = doc.querySelector('trk > name, rte > name, metadata > name')?.textContent?.trim() || 'Rota importada';
  let nodes = [...doc.querySelectorAll('trkpt')];
  if (!nodes.length) nodes = [...doc.querySelectorAll('rtept')];
  const pts = nodes.map((n) => [Number(n.getAttribute('lat')), Number(n.getAttribute('lon'))]).filter(isPoint);
  const ele = nodes.map((n) => Number(n.querySelector('ele')?.textContent)).filter(Number.isFinite);
  if (pts.length < 2) throw new Error('Nenhum trajeto encontrado no GPX');
  const simple = simplify(pts, 3);
  let elev = [];
  if (ele.length === nodes.length && ele.length > 1) {
    const n = Math.min(80, ele.length);
    elev = Array.from({ length: n }, (_, i) => Math.round(ele[Math.round((i * (ele.length - 1)) / (n - 1))] * 10) / 10);
  }
  return { name, points: simple, elev, gain: climb(elev).gain };
}

/** junta trechos (ways do OSM) em um caminho só, ligando pontas próximas */
export function chainWays(ways) {
  const rest = ways.map((w) => w.slice()).sort((a, b) => lengthOf(b) - lengthOf(a));
  let path = rest.shift() || [];
  for (let guard = 0; rest.length && guard < 500; guard++) {
    let best = null;
    rest.forEach((w, i) => {
      const opts = [
        [haversine(path[path.length - 1], w[0]), i, 'endStart'],
        [haversine(path[path.length - 1], w[w.length - 1]), i, 'endEnd'],
        [haversine(path[0], w[w.length - 1]), i, 'startEnd'],
        [haversine(path[0], w[0]), i, 'startStart'],
      ];
      for (const o of opts) if (!best || o[0] < best[0]) best = o;
    });
    if (!best || best[0] > 40) break;
    const w = rest.splice(best[1], 1)[0];
    if (best[2] === 'endStart') path = path.concat(w);
    else if (best[2] === 'endEnd') path = path.concat(w.reverse());
    else if (best[2] === 'startEnd') path = w.concat(path);
    else path = w.reverse().concat(path);
  }
  return path;
}
