import { describe, it, expect } from 'vitest';
import { compare, matchRoute, detectIntervals } from './match.js';
import { decode } from './geo.js';
import catalog from '../data/catalog.json';

const routes = catalog.routes;
const pts = (r) => decode(r.line);
const jitter = (p, m) => p.map(([a, b], i) => [a + Math.sin(i) * m * 9e-6, b + Math.cos(i) * m * 9e-6]);

describe('reconhecer rota', () => {
  it('a própria rota com ruído de GPS é reconhecida', () => {
    const coop = routes.find((r) => r.id === 'cat-bsb-olhos-dagua');
    const run = jitter(pts(coop), 8);
    const m = matchRoute(run, routes, pts);
    expect(m?.route.id).toBe('cat-bsb-olhos-dagua');
    expect(m.cover).toBeGreaterThan(0.9);
  });
  it('3 voltas na Coopevia = 3 voltas', () => {
    const coop = routes.find((r) => r.id === 'cat-bsb-olhos-dagua');
    const p = pts(coop);
    const m = matchRoute(jitter([...p, ...p.slice(1), ...p.slice(1)], 6), routes, pts);
    expect(m.route.id).toBe('cat-bsb-olhos-dagua');
    expect(m.laps).toBe(3);
  });
  it('corrida em outro lugar não casa', () => {
    const far = [[-22.95, -43.16], [-22.96, -43.17]];
    expect(matchRoute(far, routes, pts)).toBe(null);
  });
  it('metade da rota não conta como a rota', () => {
    const r = routes.find((x) => x.id === 'cat-bsb-parque-cidade');
    const p = pts(r);
    expect(compare(p.slice(0, Math.floor(p.length / 2)), p).cover).toBeLessThan(0.75);
  });
});

describe('tiros pelas voltas do relógio', () => {
  it('6x1 km com trote', () => {
    const laps = [{ d: 2000, t: 690 }];
    for (let i = 0; i < 6; i++) laps.push({ d: 1000, t: 275 }, { d: 300, t: 120 });
    const iv = detectIntervals(laps);
    expect(iv.reps).toBe(6);
    expect(iv.repDist).toBe(1000);
  });
  it('corrida contínua não vira tiro', () => {
    expect(detectIntervals(Array.from({ length: 8 }, () => ({ d: 1000, t: 330 })))).toBe(null);
  });
});
