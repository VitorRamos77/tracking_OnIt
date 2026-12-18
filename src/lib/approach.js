// Caminho até a rota (aquecimento) e de volta (desaquecimento).
// Em rotas em volta, você entra no ponto mais perto de você e a volta é girada para começar ali.
import { cumulative, nearestOnRoute, lengthOf, haversine, isLoop } from './geo.js';
import { routeFoot } from './services.js';

export const AT_START = 40; // metros: "já está no início"

/** gira uma volta fechada para começar no ponto `along` (metros) */
export function rotateLoop(pts, along) {
  const cum = cumulative(pts);
  const total = cum[cum.length - 1];
  if (!(along > 5 && along < total - 5)) return pts;
  let i = 1;
  while (i < pts.length && cum[i] < along) i++;
  const t = (along - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  const at = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  const body = pts.slice(0, -1); // sem o ponto repetido do fim
  return [at, ...body.slice(i), ...body.slice(0, i), at];
}

/** onde entrar na rota a partir de `from` */
export function entryPoint(route, pts, from) {
  if (isLoop(pts) && !route.outBack) {
    const n = nearestOnRoute(pts, from);
    return { pts: rotateLoop(pts, n.along), rotated: n.along };
  }
  return { pts, rotated: 0 };
}

/**
 * Planeja: { from, to:[pts] (até o início), back:[pts]|null (do fim até você), route:[pts] (rota, talvez girada), straight }
 * `straight` = true se o roteador falhou e o caminho é uma linha reta (aproximado).
 */
export async function planApproach(route, pts, from, { withBack = true } = {}) {
  const entry = entryPoint(route, pts, from);
  const start = entry.pts[0], end = entry.pts[entry.pts.length - 1];
  let straight = false;
  const leg = async (a, b) => {
    if (haversine(a, b) < AT_START) return [a, b];
    const r = await routeFoot([a, b]);
    if (r && r.length >= 2) return [a, ...r, b];
    straight = true;
    return [a, b];
  };
  const to = await leg(from, start);
  let back = null;
  const backSame = haversine(start, end) < 60; // volta = mesmo caminho da ida, ao contrário
  if (withBack) back = backSame ? [...to].reverse() : await leg(end, from);
  return { from, to, back, backSame, route: entry.pts, rotated: entry.rotated, straight, dist: lengthOf(to), backDist: back ? lengthOf(back) : 0 };
}

// o plano vai do detalhe da rota para o modo corrida pela sessão (sobrevive a recarregar a página)
const KEY = 'onit.approach';
export function keepPlan(routeId, plan) {
  try { plan ? sessionStorage.setItem(KEY, JSON.stringify({ routeId, ...plan })) : sessionStorage.removeItem(KEY); } catch { /* ok */ }
}
export function loadPlan(routeId) {
  try {
    const p = JSON.parse(sessionStorage.getItem(KEY));
    return p && p.routeId === routeId && Array.isArray(p.to) ? p : null;
  } catch { return null; }
}
