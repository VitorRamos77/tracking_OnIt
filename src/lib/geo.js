// Funções geográficas puras (sem navegador): usadas pelo app e pelo gerador do catálogo.
// Pontos sempre no formato [lat, lng].

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export const isPoint = (p) =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

/** distância acumulada em metros para cada ponto */
export function cumulative(points) {
  const out = new Array(points.length);
  let d = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) d += haversine(points[i - 1], points[i]);
    out[i] = d;
  }
  return out;
}

export const lengthOf = (points) => (points.length < 2 ? 0 : cumulative(points)[points.length - 1]);

/** ponto a `dist` metros do início, interpolado */
export function pointAt(points, dist, cum = cumulative(points)) {
  if (!points.length) return null;
  if (dist <= 0) return points[0];
  const total = cum[cum.length - 1];
  if (dist >= total) return points[points.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < dist) lo = mid; else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const t = (dist - cum[lo]) / seg;
  return [points[lo][0] + (points[hi][0] - points[lo][0]) * t, points[lo][1] + (points[hi][1] - points[lo][1]) * t];
}

/** marcadores a cada `step` metros (ex.: 1000 = km) */
export function markers(points, step = 1000) {
  if (points.length < 2 || step <= 0) return [];
  const cum = cumulative(points);
  const total = cum[cum.length - 1];
  const out = [];
  for (let d = step; d < total - step * 0.05; d += step) out.push({ dist: d, at: pointAt(points, d, cum) });
  return out;
}

/** n pontos igualmente espaçados ao longo da rota (para altimetria) */
export function sample(points, n) {
  if (points.length < 2) return points.slice();
  const cum = cumulative(points);
  const total = cum[cum.length - 1];
  const out = [];
  for (let i = 0; i < n; i++) out.push(pointAt(points, (total * i) / (n - 1), cum));
  return out;
}

/** Douglas-Peucker em metros (projeção local equiretangular) */
export function simplify(points, tol = 3) {
  if (points.length < 3) return points.slice();
  const lat0 = rad(points[0][0]);
  const xy = points.map(([la, ln]) => [rad(ln) * Math.cos(lat0) * R, rad(la) * R]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [x1, y1] = xy[a], [x2, y2] = xy[b];
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = xy[i];
      let t = len2 ? ((x - x1) * dx + (y - y1) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

export const round5 = (points) => points.map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]);

/** ganho/perda de elevação com histerese (ignora ruído < 2 m) */
export function climb(elev) {
  let gain = 0, loss = 0;
  const vals = (elev || []).filter(Number.isFinite);
  if (vals.length < 2) return { gain: 0, loss: 0, min: vals[0] ?? 0, max: vals[0] ?? 0 };
  let ref = vals[0];
  for (const v of vals) {
    if (v - ref >= 2) { gain += v - ref; ref = v; }
    else if (ref - v >= 2) { loss += ref - v; ref = v; }
  }
  return { gain: Math.round(gain), loss: Math.round(loss), min: Math.min(...vals), max: Math.max(...vals) };
}

/** distância do ponto p até a rota (m) e posição ao longo dela */
export function nearestOnRoute(points, p, { from = -Infinity, to = Infinity, cum = cumulative(points) } = {}) {
  if (points.length < 2) return null;
  const lat0 = rad(p[0]);
  const proj = ([la, ln]) => [rad(ln) * Math.cos(lat0) * R, rad(la) * R];
  const P = proj(p);
  let best = { d: Infinity, along: 0, at: points[0] };
  for (let i = 1; i < points.length; i++) {
    if (cum[i] < from || cum[i - 1] > to) continue;
    const A = proj(points[i - 1]), B = proj(points[i]);
    const dx = B[0] - A[0], dy = B[1] - A[1], len2 = dx * dx + dy * dy;
    let t = len2 ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy));
    if (d < best.d) {
      best = {
        d,
        along: cum[i - 1] + (cum[i] - cum[i - 1]) * t,
        at: [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t],
      };
    }
  }
  return best;
}

export const isLoop = (points) => points.length > 2 && haversine(points[0], points[points.length - 1]) < 60;

export function bounds(points) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [la, ln] of points) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, ln); e = Math.max(e, ln); }
  return [[s, w], [n, e]];
}

export function fmtKm(m) {
  if (!Number.isFinite(m)) return '–';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1).replace('.', ',')} km`;
}

/** "5:10" -> 310 s/km */
export function parsePace(s) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const fmtPace = (sec) => (Number.isFinite(sec) && sec > 0 ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` : '–');
export function fmtDuration(sec) {
  if (!Number.isFinite(sec)) return '–';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}

// ---- polilinha codificada (Google, precisão 5) para guardar rotas compactas ----
export function encode(points) {
  let out = '', pLat = 0, pLng = 0;
  const enc = (v) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return s + String.fromCharCode(v + 63);
  };
  for (const [la, ln] of points) {
    const a = Math.round(la * 1e5), b = Math.round(ln * 1e5);
    out += enc(a - pLat) + enc(b - pLng);
    pLat = a; pLng = b;
  }
  return out;
}
export function decode(str) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let r = 0, sh = 0, b;
    do {
      if (i >= str.length) throw new Error('polilinha inválida');
      b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5;
    } while (b >= 0x20);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < str.length) { lat += next(); lng += next(); pts.push([lat / 1e5, lng / 1e5]); }
  return pts;
}

/** rumo de a para b em graus (0 = norte, 90 = leste) */
export function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
