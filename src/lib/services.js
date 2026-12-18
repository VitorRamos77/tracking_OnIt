// Serviços públicos e gratuitos do OpenStreetMap / Open-Meteo. Tudo com tempo-limite e
// alternativa: se um serviço cair, o app continua funcionando (linha reta, sem altimetria etc.).
import { sample, haversine, lengthOf } from './geo.js';

async function getJson(url, { timeout = 15000, init } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

const ROUTERS = [
  (q) => `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${q}?overview=full&geometries=geojson`,
];

/** caminho a pé entre pontos [lat,lng] seguindo ruas/trilhas; null se o serviço falhar */
export async function routeFoot(waypoints) {
  if (waypoints.length < 2) return null;
  const q = waypoints.map(([a, b]) => `${b.toFixed(6)},${a.toFixed(6)}`).join(';');
  for (const mk of ROUTERS) {
    try {
      const r = await getJson(mk(q), { timeout: 12000 });
      if (r.code !== 'Ok' || !r.routes?.[0]) continue;
      const pts = r.routes[0].geometry.coordinates.map(([ln, la]) => [la, ln]);
      // proteção: se o roteador "inventou" um desvio absurdo, use linha reta
      const straight = lengthOf(waypoints);
      if (straight > 0 && r.routes[0].distance > straight * 4 + 800) return null;
      return pts;
    } catch { /* tenta o próximo */ }
  }
  return null;
}

// Altimetria: SRTM 30 m (OpenTopoData) é bem mais fiel na orla, mas não aceita chamadas do navegador
// (CORS) — é usado só pelo gerador do catálogo. No app, Open-Meteo + filtro de ruído.
const IN_BROWSER = typeof window !== 'undefined';
const ELEVATION = [
  IN_BROWSER ? null : async (pts) => {
    const loc = pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join('|');
    const r = await getJson(`https://api.opentopodata.org/v1/srtm30m?locations=${loc}`, { timeout: 12000 });
    return r.results?.map((x) => x.elevation ?? 0);
  },
  async (pts) => {
    const lat = pts.map((p) => p[0].toFixed(5)).join(',');
    const lng = pts.map((p) => p[1].toFixed(5)).join(',');
    const r = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`, { timeout: 12000 });
    return r.elevation;
  },
];

/** altitude (m) de n pontos ao longo da rota; null se falhar */
export async function elevationProfile(points, n = 80) {
  if (points.length < 2) return null;
  const pts = sample(points, Math.max(2, Math.min(n, 100)));
  const step = lengthOf(points) / (pts.length - 1);
  for (const get of ELEVATION) {
    if (!get) continue;
    try {
      const e = await get(pts);
      if (Array.isArray(e) && e.length === pts.length && e.every(Number.isFinite)) return cleanElevation(e, step);
    } catch { /* tenta a próxima */ }
  }
  return null;
}

/** tira ruído do modelo de relevo: mediana de 5 e rampa máxima de 25% */
export function cleanElevation(e, step) {
  const med = e.map((_, i) => {
    const w = e.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
    return w[w.length >> 1];
  });
  const maxDelta = Math.max(1, step * 0.25);
  const out = [med[0]];
  for (let i = 1; i < med.length; i++) {
    const d = Math.max(-maxDelta, Math.min(maxDelta, med[i] - out[i - 1]));
    out.push(out[i - 1] + d);
  }
  return out.map((v) => Math.round(Math.max(0, v) * 10) / 10);
}

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

/**
 * Procura lugares bons para correr perto de um ponto:
 * pistas de atletismo (ótimas p/ tiros), parques, calçadões e ciclovias com nome.
 */
export async function discoverNearby([lat, lng], radius = 3000) {
  const q = `[out:json][timeout:25];
(
  way["leisure"="track"](around:${radius},${lat},${lng});
  way["leisure"="park"]["name"](around:${radius},${lat},${lng});
  way["highway"~"footway|path|cycleway|pedestrian"]["name"](around:${radius},${lat},${lng});
);
out geom 400;`;
  let lastErr;
  for (const base of OVERPASS) {
    try {
      const r = await getJson(base, { timeout: 30000, init: { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } });
      return groupPlaces(r.elements || [], [lat, lng]);
    } catch (e) { lastErr = e; }
  }
  throw new Error('Os servidores do OpenStreetMap estão ocupados agora. Tente de novo em alguns minutos. (' + (lastErr?.message || '') + ')');
}

function groupPlaces(elements, here) {
  const byKey = new Map();
  for (const el of elements) {
    const geom = (el.geometry || []).map((g) => [g.lat, g.lon]);
    if (geom.length < 2) continue;
    const t = el.tags || {};
    let kind = 'caminho';
    if (t.leisure === 'track') kind = 'pista';
    else if (t.leisure === 'park') kind = 'parque';
    const name = t.name || (kind === 'pista' ? 'Pista de atletismo' : 'Sem nome');
    const key = kind + '|' + name;
    const g = byKey.get(key) || { key, kind, name, ways: [], tags: t };
    g.ways.push(geom);
    byKey.set(key, g);
  }
  const out = [];
  for (const g of byKey.values()) {
    const len = g.ways.reduce((s, w) => s + lengthOf(w), 0);
    if (g.kind === 'caminho' && len < 400) continue; // trechos curtos demais
    const center = g.ways[0][Math.floor(g.ways[0].length / 2)];
    out.push({ ...g, length: len, center, dist: haversine(here, center) });
  }
  const rank = { pista: 0, caminho: 1, parque: 2 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.dist - b.dist).slice(0, 40);
}

/** nome do lugar (para preencher automaticamente) */
export async function placeName([lat, lng]) {
  try {
    const r = await getJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${lat}&lon=${lng}`, { timeout: 8000 });
    const a = r.address || {};
    return a.suburb || a.neighbourhood || a.city_district || a.city || '';
  } catch {
    return '';
  }
}
