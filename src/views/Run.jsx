// Modo corrida: mapa segue você, mostra quanto falta e avisa se sair da rota.
// Com aquecimento planejado: 3 fases — caminho até a rota → treino → volta (desaquecimento).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRoutes, routePoints } from '../lib/routes.js';
import { useWatch, useWakeLock } from '../lib/location.js';
import { cumulative, nearestOnRoute, fmtKm, markers, haversine } from '../lib/geo.js';
import { loadPlan } from '../lib/approach.js';
import { useLayer, useMap, L, dot, alive } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { drawLeg, WARM, COOL } from '../components/Approach.jsx';
import { back } from '../lib/nav.js';
import { setBusy } from '../lib/busy.js';

const OFF_ROUTE = 45; // metros
const ARRIVE = 35; // metros do fim da fase para passar à próxima

const PHASES = {
  aquece: { label: 'Aquecimento', color: WARM, hint: 'Trote leve até o início da rota' },
  rota: { label: 'Treino', color: null, hint: '' },
  volta: { label: 'Volta', color: COOL, hint: 'Desaquecimento: bem leve' },
};

export default function Run({ id }) {
  const routes = useRoutes();
  const r = routes.find((x) => x.id === id);
  const plan = useMemo(() => loadPlan(id), [id]);
  const base = useMemo(() => (r ? routePoints(r) : []), [r]);
  // fases disponíveis (o plano pode ter girado a volta para você entrar no ponto mais perto)
  const legs = useMemo(() => {
    const out = [];
    const usePlan = plan && plan.route?.length >= 2;
    if (usePlan && plan.to.length >= 2 && plan.dist >= 40) out.push({ key: 'aquece', pts: plan.to });
    out.push({ key: 'rota', pts: usePlan ? plan.route : base });
    if (usePlan && plan.back?.length >= 2 && plan.backDist >= 40) out.push({ key: 'volta', pts: plan.back });
    return out;
  }, [plan, base]);
  const [phase, setPhase] = useState(0);
  const leg = legs[Math.min(phase, legs.length - 1)];
  const pts = leg.pts;
  const cum = useMemo(() => cumulative(pts), [pts]);
  const total = cum[cum.length - 1] || 0;
  const { here, error } = useWatch(true);
  const { map } = useMap();
  const [follow, setFollow] = useState(true);
  const [flash, setFlash] = useState('');
  const [laps, setLaps] = useState(0);
  // rota que termina onde começa (volta ou ida e volta): conta voltas em vez de encerrar o treino
  const repeatable = leg.key === 'rota' && pts.length > 2 && haversine(pts[0], pts[pts.length - 1]) < 60;
  const along = useRef(0);
  const flashT = useRef(0);
  const meRef = useRef(null);
  const accRef = useRef(null);
  const wasOff = useRef(false);
  useWakeLock(true);
  useEffect(() => { setBusy('run', true); return () => setBusy('run', false); }, []);

  const color = PHASES[leg.key].color || colorOf(r);

  useLayer((g, m) => {
    for (const [i, l] of legs.entries()) {
      const cur = i === phase;
      if (l.key === 'rota') drawRoute(g, l.pts, colorOf(r), { weight: cur ? 7 : 4, step: cur ? 1000 : 0, half: !!r?.outBack, faded: !cur, arrows: cur });
      else drawLeg(g, l.pts, PHASES[l.key].color, { faded: !cur });
    }
    meRef.current = L.marker([0, 0], { icon: dot('#3b82f6', 20, 'border:4px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.3)'), zIndexOffset: 1000, interactive: false });
    accRef.current = L.circle([0, 0], { radius: 1, color: '#3b82f6', weight: 1, fillOpacity: 0.12, interactive: false });
    const stop = () => setFollow(false);
    m.on('dragstart', stop);
    return () => { m.off('dragstart', stop); meRef.current?.remove(); accRef.current?.remove(); };
  }, [r?.line, phase, legs]);

  const say = (msg, ms = 8000) => { setFlash(msg); clearTimeout(flashT.current); flashT.current = setTimeout(() => setFlash(''), ms); };
  const next = (msg) => {
    if (phase >= legs.length - 1) return;
    along.current = 0;
    setPhase(phase + 1);
    say(msg);
    navigator.vibrate?.([400, 150, 400, 150, 400]);
  };

  // progresso: procura perto de onde você estava (resolve ida-e-volta, onde o caminho se repete)
  const prog = useMemo(() => {
    if (!here || pts.length < 2) return null;
    const win = nearestOnRoute(pts, here.pos, { from: along.current - 150, to: along.current + 500, cum });
    const any = win && win.d < OFF_ROUTE * 1.5 ? win : nearestOnRoute(pts, here.pos, { cum });
    if (!any || !Number.isFinite(any.d)) return null;
    if (any.d < OFF_ROUTE * 1.5) along.current = any.along;
    return { off: any.d, along: along.current, at: any.at };
  }, [here, pts, cum]);

  // chegou ao fim da fase? (aquecimento também termina se você já está em cima do início da rota)
  useEffect(() => {
    if (!prog || !here) return;
    const nearEnd = prog.along >= total - ARRIVE && prog.off < OFF_ROUTE;
    if (nearEnd && repeatable) {
      along.current = 0;
      setLaps((n) => n + 1);
      navigator.vibrate?.([250, 120, 250]);
      say(`Volta ${laps + 1} completa! ${legs[phase + 1] ? 'Mais uma, ou toque em "Terminei"' : 'Mais uma?'}`, 6000);
      return;
    }
    const nextLeg = legs[phase + 1];
    if (!nextLeg) return;
    const atNext = leg.key === 'aquece' && haversine(here.pos, nextLeg.pts[0]) < ARRIVE;
    if (nearEnd || atNext) next(leg.key === 'aquece' ? 'Chegou! Comece o treino agora 💪' : 'Treino feito! Agora a volta, bem leve 🧊');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog, phase]);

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
  const nextKm = leg.key === 'rota' ? markers(pts, 1000).find((m) => m.dist > done) : null;
  const pct = total ? Math.min(100, (done / total) * 100) : 0;
  const P = PHASES[leg.key];

  return (
    <div className="run-hud">
      <div className="run-top">
        <button className="btn sm" onClick={back}>✕ Sair</button>
        <b className="ellipsis">{legs.length > 1 && <span className="phase" style={{ '--c': color }}>{P.label}</span>} {r.name}{repeatable && laps > 0 ? ` · ${laps} volta${laps > 1 ? 's' : ''}` : ''}</b>
        <button className={`btn sm ${follow ? 'primary' : ''}`} onClick={() => setFollow(true)}>◎</button>
      </div>
      {error && <div className="banner err">{error}</div>}
      {!here && !error && <div className="banner">Procurando GPS…</div>}
      {flash && <div className="banner go">{flash}</div>}
      {off && <div className="banner warn">Fora {leg.key === 'rota' ? 'da rota' : 'do caminho'}: {Math.round(prog.off)} m — volte para a linha</div>}
      <div className="run-bottom">
        {legs.length > 1 && (
          <div className="row between small">
            <span className="muted">{P.hint || `Fase ${phase + 1} de ${legs.length}`}</span>
            {phase < legs.length - 1 && <button className="btn ghost sm" onClick={() => next(leg.key === 'aquece' ? 'Treino começando' : 'Indo para a volta')}>{leg.key === 'aquece' ? 'Já cheguei →' : 'Terminei →'}</button>}
          </div>
        )}
        <div className="bar"><span style={{ width: pct + '%', background: color }} /></div>
        <div className="stats">
          <div><b>{fmtKm(done)}</b><span>percorrido</span></div>
          <div><b>{fmtKm(Math.max(0, total - done))}</b><span>{leg.key === 'aquece' ? 'até a rota' : leg.key === 'volta' ? 'até o fim' : 'faltam'}</span></div>
          <div><b>{nextKm ? fmtKm(nextKm.dist - done) : '–'}</b><span>{nextKm ? `até o km ${Math.round(nextKm.dist / 1000)}` : leg.key === 'rota' ? 'último trecho' : P.label.toLowerCase()}</span></div>
          <div><b>{here ? `±${Math.round(here.acc)} m` : '–'}</b><span>GPS</span></div>
        </div>
        <p className="tiny muted">Grave a atividade no relógio; aqui é o guia da rota. A tela fica acesa enquanto estiver aberta.</p>
      </div>
    </div>
  );
}
