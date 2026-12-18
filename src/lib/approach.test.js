import { describe, it, expect } from 'vitest';
import { rotateLoop, entryPoint } from './approach.js';
import { decode, lengthOf, haversine, isLoop, nearestOnRoute } from './geo.js';
import catalog from '../data/catalog.json';

const coop = catalog.routes.find((r) => r.id === 'cat-bsb-olhos-dagua');
const pts = decode(coop.line);

describe('entrar na rota', () => {
  it('girar a volta mantém a distância e continua fechada', () => {
    const r = rotateLoop(pts, lengthOf(pts) * 0.4);
    expect(Math.abs(lengthOf(r) - lengthOf(pts))).toBeLessThan(2);
    expect(isLoop(r)).toBe(true);
  });
  it('em volta, entra no ponto mais perto de você', () => {
    const me = [-15.735, -47.893];
    const e = entryPoint(coop, pts, me);
    const best = nearestOnRoute(pts, me);
    expect(haversine(e.pts[0], best.at)).toBeLessThan(3);
  });
  it('ida e volta sempre começa na largada', () => {
    const eix = catalog.routes.find((r) => r.id === 'cat-bsb-eixao-tiros');
    const p = decode(eix.line);
    expect(entryPoint(eix, p, [-15.76, -47.88]).pts[0]).toEqual(p[0]);
  });
});
