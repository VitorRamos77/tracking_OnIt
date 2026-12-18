import { describe, it, expect } from 'vitest';
import { haversine, lengthOf, encode, decode, markers, simplify, climb, nearestOnRoute, pointAt, parsePace, fmtPace, fmtKm } from './geo.js';
import { cleanElevation } from './services.js';
import catalog from '../data/catalog.json';

describe('geo', () => {
  it('haversine ~ 1 grau de latitude', () => {
    expect(haversine([0, 0], [1, 0])).toBeGreaterThan(111000);
    expect(haversine([0, 0], [1, 0])).toBeLessThan(111400);
  });
  it('polilinha ida e volta', () => {
    const pts = [[-22.95399, -43.16393], [-22.95118, -43.15259], [-22.9, -43.1]];
    expect(decode(encode(pts))).toEqual(pts);
    expect(decode('')).toEqual([]);
    expect(() => decode('_')).toThrow();
  });
  it('marcadores de km', () => {
    const line = [[0, 0], [0, 0.05]]; // ~5,5 km
    const m = markers(line, 1000);
    expect(m.length).toBe(5);
    expect(m[0].dist).toBe(1000);
    expect(markers([[0, 0]], 1000)).toEqual([]);
  });
  it('pointAt nos extremos', () => {
    const line = [[0, 0], [0, 0.01]];
    expect(pointAt(line, -5)).toEqual([0, 0]);
    expect(pointAt(line, 1e9)).toEqual([0, 0.01]);
  });
  it('simplify mantém pontas e remove colineares', () => {
    const line = Array.from({ length: 50 }, (_, i) => [0, i * 0.0001]);
    const s = simplify(line, 1);
    expect(s.length).toBe(2);
    expect(s[0]).toEqual(line[0]);
  });
  it('climb ignora ruído', () => {
    expect(climb([10, 11, 10, 11, 10]).gain).toBe(0);
    expect(climb([0, 10, 20, 10]).gain).toBe(20);
    expect(climb([]).gain).toBe(0);
  });
  it('nearestOnRoute', () => {
    const line = [[0, 0], [0, 0.01]];
    const n = nearestOnRoute(line, [0.0001, 0.005]);
    expect(n.d).toBeGreaterThan(10);
    expect(n.d).toBeLessThan(12);
    expect(n.along).toBeGreaterThan(550);
  });
  it('ritmos', () => {
    expect(parsePace('5:10')).toBe(310);
    expect(parsePace('abc')).toBe(null);
    expect(fmtPace(310)).toBe('5:10');
    expect(fmtKm(950)).toBe('950 m');
    expect(fmtKm(7490)).toBe('7,49 km');
  });
  it('cleanElevation limita rampas absurdas', () => {
    const e = cleanElevation([0, 0, 300, 0, 0, 0], 50);
    expect(Math.max(...e)).toBeLessThan(15);
  });
});

describe('catálogo', () => {
  it('todas as rotas são válidas', () => {
    expect(catalog.routes.length).toBeGreaterThan(5);
    for (const r of catalog.routes) {
      const pts = decode(r.line);
      expect(pts.length, r.id).toBeGreaterThan(2);
      expect(Math.abs(lengthOf(pts) - r.dist), r.id).toBeLessThan(5);
      expect(r.types.length, r.id).toBeGreaterThan(0);
      expect(r.id.startsWith('cat-')).toBe(true);
    }
  });
});

describe('catálogo de Brasília', () => {
  it('rotas ficam na Asa Norte/Plano Piloto', () => {
    for (const r of catalog.routes) {
      const [lat, lng] = decode(r.line)[0];
      expect(lat, r.id).toBeGreaterThan(-15.83);
      expect(lat, r.id).toBeLessThan(-15.70);
      expect(lng, r.id).toBeGreaterThan(-47.95);
      expect(lng, r.id).toBeLessThan(-47.83);
    }
  });
  it('tem rota para cada tipo de treino', () => {
    for (const t of ['tiros', 'fartlek', 'continua', 'longao', 'subida', 'regenerativo']) expect(catalog.routes.some((r) => r.types.includes(t)), t).toBe(true);
  });
});
