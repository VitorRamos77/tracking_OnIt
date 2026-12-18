// Card "Aquecimento até a rota": caminho a pé daqui (ou de casa) até o início, e a volta.
import { useEffect, useState } from 'react';
import { usePref, setPref } from '../lib/store.js';
import { useHere, locateOnce } from '../lib/location.js';
import { planApproach, keepPlan, loadPlan, AT_START } from '../lib/approach.js';
import { parsePace, fmtKm, fmtDuration, haversine } from '../lib/geo.js';
import { DEFAULT_PACES } from '../lib/routes.js';
import { useLayer, L, dot, arrow, fitTo } from './MapView.jsx';
import { toast } from './ui.jsx';
import { bearing, pointAt, cumulative } from '../lib/geo.js';

export const WARM = '#38bdf8';
export const COOL = '#a78bfa';

/** linha tracejada com setas (aquecimento/volta) */
export function drawLeg(g, pts, color, { faded = false } = {}) {
  if (!pts || pts.length < 2) return;
  L.polyline(pts, { color: '#0b0d12', weight: 7, opacity: faded ? 0.2 : 0.45, interactive: false }).addTo(g);
  L.polyline(pts, { color, weight: 4, opacity: faded ? 0.5 : 0.95, dashArray: '2 9', lineCap: 'round', interactive: false }).addTo(g);
  const cum = cumulative(pts), total = cum[cum.length - 1];
  if (total > 250) {
    const every = Math.max(200, total / 8);
    for (let d = every / 2; d < total; d += every) {
      const a = pointAt(pts, d - 5, cum), b = pointAt(pts, d + 5, cum);
      L.marker(pointAt(pts, d, cum), { icon: arrow(bearing(a, b) - 90, color), interactive: false, keyboard: false }).addTo(g);
    }
  }
}

export default function Approach({ route, pts }) {
  const home = usePref('home', null);
  const paces = usePref('paces', DEFAULT_PACES);
  const here = useHere();
  const [origin, setOrigin] = useState(home ? 'casa' : 'gps');
  const [withBack, setWithBack] = useState(true);
  const [plan, setPlan] = useState(() => loadPlan(route.id));
  const [busy, setBusy] = useState(false);

  const from = origin === 'casa' && home ? home.pos : here?.pos;

  const calc = async (f = from) => {
    if (!f) return;
    setBusy(true);
    try {
      const p = await planApproach(route, pts, f, { withBack });
      setPlan(p); keepPlan(route.id, p);
      if (p.straight) toast('Sem rota pelas ruas agora — mostrando linha reta aproximada', 'warn');
    } catch (e) { toast('Não consegui calcular: ' + e.message, 'err'); }
    finally { setBusy(false); }
  };

  // recalcula sozinho quando muda a origem (ou se você andou mais de 150 m)
  useEffect(() => {
    if (!from) return;
    if (plan && haversine(plan.from, from) < 150 && !!plan.back === withBack) return;
    calc(from);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, from?.[0]?.toFixed(3), from?.[1]?.toFixed(3), withBack, route.line]);

  useLayer((g, map) => {
    if (!plan) return;
    fitTo(map, [...plan.to, ...plan.route, ...(plan.back || [])]);
    if (plan.back && !plan.backSame) drawLeg(g, plan.back, COOL, { faded: true });
    drawLeg(g, plan.to, WARM);
    L.marker(plan.from, { icon: dot(WARM, 14, 'border:3px solid #fff'), title: origin === 'casa' ? 'Casa' : 'Você' }).addTo(g);
    L.marker(plan.route[0], { icon: dot('#22c55e', 18, 'border:3px solid #fff'), title: 'Entrada na rota', zIndexOffset: 500 }).addTo(g);
  }, [plan]);

  const locate = async () => {
    setOrigin('gps');
    try { await locateOnce(); } catch (e) { toast(e.message, 'err'); }
  };
  const saveHome = async () => {
    try {
      const h = here && Date.now() - here.at < 120_000 ? here : await locateOnce();
      setPref('home', { pos: [+h.pos[0].toFixed(5), +h.pos[1].toFixed(5)], saved: new Date().toISOString() });
      setOrigin('casa');
      toast('Casa salva (só na sua conta)');
    } catch (e) { toast(e.message, 'err'); }
  };

  const easy = parsePace(paces.facil) || 345;
  const already = plan && plan.dist < AT_START;
  const far = plan && plan.dist > 6000;

  return (
    <section className="card approach">
      <div className="row between">
        <h4>🔥 Aquecimento até a rota</h4>
        <div className="seg">
          <button className={`seg-btn ${origin === 'gps' ? 'on' : ''}`} onClick={locate}>Daqui</button>
          {home
            ? <button className={`seg-btn ${origin === 'casa' ? 'on' : ''}`} onClick={() => setOrigin('casa')}>De casa</button>
            : <button className="seg-btn" onClick={saveHome} title="Usa sua posição atual">+ Casa</button>}
        </div>
      </div>

      {!from && <p className="small muted">Toque em <b>Daqui</b> para eu achar o caminho a pé da sua posição até o início{home ? '' : ', ou salve sua casa como ponto de saída'}.</p>}
      {from && busy && <p className="small muted">Calculando o caminho pelas ruas…</p>}

      {plan && !busy && (already ? (
        <p className="small">Você já está no início da rota. 👟</p>
      ) : (
        <>
          <p className="small">
            <b style={{ color: WARM }}>Ida: {fmtKm(plan.dist)}</b> · ~{fmtDuration(plan.dist / 1000 * easy)} trotando a {paces.facil}/km
            {plan.dist >= 1200 && plan.dist <= 3500 && ' — ótimo aquecimento'}
            {plan.dist < 1200 && ' — curto: complete com educativos no início'}
          </p>
          {plan.rotated > 0 && <p className="tiny muted">É uma volta: você entra no ponto mais perto (bolinha verde) e termina no mesmo lugar.</p>}
          {plan.back && <p className="small"><b style={{ color: COOL }}>Volta: {fmtKm(plan.backDist)}</b> · desaquecimento · treino completo {fmtKm(plan.dist + route.dist + plan.backDist)}</p>}
          {far && <p className="small warn-text">Fica longe para ir correndo — talvez valha ir de carro/ônibus até o início.</p>}
          {plan.straight && <p className="tiny muted">Linha reta aproximada (o serviço de rotas não respondeu). <button className="link" onClick={() => calc()}>Tentar de novo</button></p>}
        </>
      ))}

      <label className="row gap small check"><input type="checkbox" checked={withBack} onChange={(e) => setWithBack(e.target.checked)} /> Incluir a volta {origin === 'casa' ? 'para casa' : 'até aqui'}</label>
    </section>
  );
}
