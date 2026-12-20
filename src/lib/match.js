// Descobre em qual rota você correu comparando o traçado do relógio com as rotas salvas.
import { haversine, sample, lengthOf, isLoop } from './geo.js';

const NEAR = 45; // metros

/** índice espacial simples: grade de ~100 m */
function grid(points) {
  const cell = 0.001;
  const g = new Map();
  for (const p of points) {
    const k = `${Math.floor(p[0] / cell)}:${Math.floor(p[1] / cell)}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(p);
  }
  return (q) => {
    const a = Math.floor(q[0] / cell), b = Math.floor(q[1] / cell);
    let best = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of g.get(`${a + i}:${b + j}`) || []) best = Math.min(best, haversine(p, q));
    return best;
  };
}

/** densifica para ter um ponto a cada ~step metros */
function dense(points, step) {
  const n = Math.max(2, Math.min(2000, Math.ceil(lengthOf(points) / step) + 1));
  return sample(points, n);
}

/**
 * Compara corrida x rota.
 * cover: quanto da rota você percorreu (0–1); onRoute: quanto da corrida ficou em cima da rota (0–1).
 */
export function compare(runPts, routePts) {
  if (runPts.length < 2 || routePts.length < 2) return { cover: 0, onRoute: 0 };
  const nearRun = grid(dense(runPts, 20));
  const nearRoute = grid(dense(routePts, 20));
  const rs = dense(routePts, 50);
  const us = dense(runPts, 50);
  const cover = rs.filter((p) => nearRun(p) < NEAR).length / rs.length;
  const onRoute = us.filter((p) => nearRoute(p) < NEAR).length / us.length;
  return { cover, onRoute };
}

/**
 * Melhor rota para a corrida. Devolve { route, cover, onRoute, laps } ou null.
 * `laps` = quantas voltas/repetições (para rotas em volta, ex.: Coopevia 3×).
 */
export function matchRoute(runPts, routes, getPts) {
  if (!runPts || runPts.length < 2) return null;
  const runLen = lengthOf(runPts);
  const box = bbox(runPts, 0.003);
  let best = null;
  for (const r of routes) {
    const pts = getPts(r);
    if (pts.length < 2 || !overlaps(box, bbox(pts, 0))) continue;
    const { cover, onRoute } = compare(runPts, pts);
    if (cover < 0.75) continue;
    // prefere a rota que explica mais da corrida (ex.: longão que contém a Coopevia)
    const score = cover * 0.5 + onRoute * 0.5;
    if (!best || score > best.score) best = { route: r, cover, onRoute, score };
  }
  if (!best) return null;
  const rl = lengthOf(getPts(best.route));
  const laps = isLoop(getPts(best.route)) && rl > 0 ? Math.max(1, Math.round((runLen * best.onRoute) / rl)) : 1;
  return { ...best, laps };
}

function bbox(pts, pad) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [a, b] of pts) { s = Math.min(s, a); n = Math.max(n, a); w = Math.min(w, b); e = Math.max(e, b); }
  return [s - pad, w - pad, n + pad, e + pad];
}
const overlaps = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

// ---------- leitura do treino ----------
/** voltas (laps) do relógio viram "tiros" quando alternam rápido/lento */
export function detectIntervals(laps) {
  const L = (laps || []).filter((l) => l.d > 50 && l.t > 0).map((l) => ({ ...l, pace: l.t / (l.d / 1000) }));
  if (L.some((l) => typeof l.work === 'boolean')) {
    const fast = L.filter((l) => l.work);
    if (fast.length < 2 || fast.length === L.length) return null;
    const avg = fast.reduce((s, l) => s + l.pace, 0) / fast.length;
    return { reps: fast.length, repDist: Math.round(fast.reduce((s, l) => s + l.d, 0) / fast.length), repPace: avg, fast };
  }
  if (L.length < 4) return null;
  const sorted = L.map((l) => l.pace).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const fast = L.filter((l) => l.pace < median * 0.93);
  const slow = L.filter((l) => l.pace >= median * 0.93);
  if (fast.length < 2 || !slow.length) return null;
  const avg = fast.reduce((s, l) => s + l.pace, 0) / fast.length;
  return { reps: fast.length, repDist: Math.round(fast.reduce((s, l) => s + l.d, 0) / fast.length), repPace: avg, fast };
}

/** tipo de treino provável (para quando não há plano) */
export function guessType(run, match, intervals) {
  if (intervals) return 'tiros';
  if (match?.route?.types?.includes('subida') && match.cover > 0.8) return 'subida';
  if (run.dist >= 12000) return 'longao';
  return match?.route?.types?.[0] || 'continua';
}
