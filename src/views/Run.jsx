// Modo corrida: mapa segue você, mostra quanto falta e avisa se sair da rota.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRoutes, routePoints } from '../lib/routes.js';
import { useWatch, useWakeLock } from '../lib/location.js';
import { cumulative, nearestOnRoute, fmtKm, markers } from '../lib/geo.js';
import { useLayer, useMap, L, dot, alive } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { back } from '../lib/nav.js';
import { setBusy } from '../lib/busy.js';

const OFF_ROUTE = 45; // metros

export default function Run({ id }) {
  const routes = useRoutes();
  const r = routes.find((x) => x.id === id);
  const pts = useMemo(() => (r ? routePoints(r) : []), [r]);
  const cum = useMemo(() => cumulative(pts), [pts]);
  const total = cum[cum.length - 1] || 0;
  const { here, error } = useWatch(true);
  const { map } = useMap();
  const [follow, setFollow] = useState(true);
  const along = useRef(0);
  const meRef = useRef(null);
  const accRef = useRef(null);
  const wasOff = useRef(false);
  useWakeLock(true);
  useEffect(() => { setBusy('run', true); return () => setBusy('run', false); }, []);

  useLayer((g, m) => {
    drawRoute(g, pts, colorOf(r), { weight: 7, step: 1000, half: !!r.outBack });
    meRef.current = L.marker([0, 0], { icon: dot('#3b82f6', 20, 'border:4px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.3)'), zIndexOffset: 1000, interactive: false });
    accRef.current = L.circle([0, 0], { radius: 1, color: '#3b82f6', weight: 1, fillOpacity: 0.12, interactive: false });
    const stop = () => setFollow(false);
    m.on('dragstart', stop);
    return () => { m.off('dragstart', stop); meRef.current?.remove(); accRef.current?.remove(); };
  }, [r?.line]);

  // progresso: procura perto de onde você estava (resolve ida-e-volta, onde o caminho se repete)
  const prog = useMemo(() => {
    if (!here || pts.length < 2) return null;
    const win = nearestOnRoute(pts, here.pos, { from: along.current - 150, to: along.current + 500, cum });
    const any = win && win.d < OFF_ROUTE * 1.5 ? win : nearestOnRoute(pts, here.pos, { cum });
    if (!any || !Number.isFinite(any.d)) return null;
    if (any.d < OFF_ROUTE * 1.5) along.current = any.along;
    return { off: any.d, along: along.current, at: any.at };
  }, [here, pts, cum]);

  useEffect(() => {
    if (!alive(map) || !here) return;
    try {
      meRef.current?.setLatLng(here.pos).addTo(map);
      accRef.current?.setLatLng(here.pos).setRadius(Math.min(here.acc || 0, 200)).addTo(map);
      if (follow) map.setView(here.pos, Math.max(map.getZoom(), 16), { animate: true });
    } catch (e) { console.warn(e); }
  }, [map, here, follow]);

  const off = prog && prog.off > OFF_ROUTE;
  useEffect(() => {
    if (off && !wasOff.current) navigator.vibrate?.([200, 100, 200]);
    wasOff.current = !!off;
  }, [off]);

  if (!r) return <div className="run"><p>Rota não encontrada.</p><button className="btn" onClick={back}>Sair</button></div>;

  const done = prog?.along || 0;
  const nextKm = markers(pts, 1000).find((m) => m.dist > done);
  const pct = total ? Math.min(100, (done / total) * 100) : 0;

  return (
    <div className="run-hud">
      <div className="run-top">
        <button className="btn sm" onClick={back}>✕ Sair</button>
        <b className="ellipsis">{r.name}</b>
        <button className={`btn sm ${follow ? 'primary' : ''}`} onClick={() => setFollow(true)}>◎</button>
      </div>
      {error && <div className="banner err">{error}</div>}
      {!here && !error && <div className="banner">Procurando GPS…</div>}
      {off && <div className="banner warn">Fora da rota: {Math.round(prog.off)} m — volte para a linha</div>}
      <div className="run-bottom">
        <div className="bar"><span style={{ width: pct + '%', background: colorOf(r) }} /></div>
        <div className="stats">
          <div><b>{fmtKm(done)}</b><span>percorrido</span></div>
          <div><b>{fmtKm(Math.max(0, total - done))}</b><span>faltam</span></div>
          <div><b>{nextKm ? fmtKm(nextKm.dist - done) : '–'}</b><span>{nextKm ? `até o km ${Math.round(nextKm.dist / 1000)}` : 'último trecho'}</span></div>
          <div><b>{here ? `±${Math.round(here.acc)} m` : '–'}</b><span>GPS</span></div>
        </div>
        <p className="tiny muted">Use o Strava/relógio para gravar a atividade; aqui é o guia da rota. A tela fica acesa enquanto estiver aberta.</p>
      </div>
    </div>
  );
}
