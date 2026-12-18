import { useState } from 'react';
import { useRoutes, TYPES, routePoints, estimate, fillPaces, DEFAULT_PACES, toGPX, deleteRoute, toggleFavorite, saveRoute } from '../lib/routes.js';
import { usePref } from '../lib/store.js';
import { fmtKm, fmtDuration, isLoop } from '../lib/geo.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { TypeChip, ElevationChart, download, toast } from '../components/ui.jsx';
import { go, back } from '../lib/nav.js';
import Approach from '../components/Approach.jsx';

const STEPS = { 1000: 'km', 500: '500 m', 400: '400 m', 200: '200 m', 0: 'nada' };

export default function RouteDetail({ id }) {
  const routes = useRoutes();
  const paces = usePref('paces', DEFAULT_PACES);
  const r = routes.find((x) => x.id === id);
  const defaultStep = r?.types?.[0] === 'tiros' ? 200 : 1000;
  const [step, setStep] = useState(null);
  const mk = step ?? defaultStep;
  const pts = r ? routePoints(r) : [];

  useLayer((g, map) => {
    if (!r) return;
    for (const o of routes) if (o.id !== r.id) drawRoute(g, routePoints(o), colorOf(o), { weight: 3, arrows: false, ends: false, faded: true, onClick: () => go(`/route/${o.id}`) });
    drawRoute(g, pts, colorOf(r), { weight: 6, step: mk, half: !!r.outBack });
    fitTo(map, pts);
  }, [r?.line, mk, routes.length]);

  if (!r) {
    return (
      <div className="panel-body">
        <p>Rota não encontrada (talvez apagada no outro aparelho).</p>
        <button className="btn" onClick={() => go('/')}>Voltar</button>
      </div>
    );
  }

  const est = estimate(r, paces);
  const start = pts[0];
  const del = () => {
    if (!confirm(`Apagar "${r.name}"? Ela some também do outro aparelho.`)) return;
    deleteRoute(r.id);
    toast('Rota apagada');
    go('/');
  };
  const dup = () => {
    const c = saveRoute({ ...r, id: undefined, name: r.name + ' (cópia)', source: 'user', points: pts, favorite: false, catalogVersion: undefined });
    go(`/edit/${c.id}`);
  };
  const share = async () => {
    const text = `${r.name} — ${fmtKm(r.dist)}, +${r.gain} m subida`;
    const file = new File([toGPX(r)], `${slug(r.name)}.gpx`, { type: 'application/gpx+xml' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: r.name, text });
      else download(file.name, toGPX(r), 'application/gpx+xml');
    } catch { /* cancelado */ }
  };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={back}>← Voltar</button>
        <button className={`star big ${r.favorite ? 'on' : ''}`} onClick={() => toggleFavorite(r)} title="Favorita">★</button>
      </div>
      <h2 className="title" style={{ '--c': colorOf(r) }}>{r.name}</h2>
      <div className="chips">{r.types.map((t) => <TypeChip key={t} t={t} />)}</div>

      <div className="stats">
        <div><b>{fmtKm(r.dist)}</b><span>distância</span></div>
        <div><b>+{r.gain || 0} m</b><span>subida</span></div>
        <div><b>{est ? fmtDuration(est) : '–'}</b><span>estimado</span></div>
        <div><b>{r.outBack ? 'Ida e volta' : isLoop(pts) ? 'Volta' : 'Só ida'}</b><span>formato</span></div>
      </div>

      <div className="row gap wrap">
        <button className="btn primary grow" onClick={() => go(`/run/${r.id}`)}>▶ Correr esta rota</button>
        <a className="btn" href={`https://www.google.com/maps/dir/?api=1&destination=${start[0]},${start[1]}&travelmode=walking`} target="_blank" rel="noreferrer">Google Maps</a>
      </div>

      <Approach route={r} pts={pts} />

      <div className="seg">
        <span className="small muted">Marcações{r.outBack ? ' (na ida)' : ''}:</span>
        {Object.entries(STEPS).map(([v, l]) => (
          <button key={v} className={`seg-btn ${Number(v) === mk ? 'on' : ''}`} onClick={() => setStep(Number(v))}>{l}</button>
        ))}
      </div>

      <ElevationChart elev={r.elev} dist={r.dist} color={colorOf(r)} />

      {r.why && <section><h4>Por que é boa</h4><p>{r.why}</p></section>}
      {r.surface && <p className="small"><b>Piso:</b> {r.surface}</p>}
      {r.tips && <section><h4>Dicas</h4><p className="small">{r.tips}</p></section>}
      {r.notes && <section><h4>Minhas anotações</h4><p className="small pre">{r.notes}</p></section>}

      {!!r.workouts.length && (
        <section>
          <h4>Treinos sugeridos aqui</h4>
          {r.workouts.map((w, i) => (
            <div key={i} className="workout" style={{ '--c': TYPES[w.type]?.color || '#888' }}>
              <div className="row between"><b>{w.title}</b>{w.type && <TypeChip t={w.type} small />}</div>
              <ol>{(w.steps || []).map((s, j) => <li key={j}>{fillPaces(s, paces)}</li>)}</ol>
            </div>
          ))}
          <p className="small muted">Ritmos ajustáveis em Ajustes → Meus ritmos.</p>
        </section>
      )}

      <div className="row gap wrap actions">
        <button className="btn" onClick={() => go(`/edit/${r.id}`)}>✏️ Editar</button>
        <button className="btn ghost" onClick={dup}>Duplicar</button>
        <button className="btn ghost" onClick={share}>GPX / Compartilhar</button>
        <button className="btn danger ghost" onClick={del}>Apagar</button>
      </div>
      {r.source === 'catalog' && <p className="small muted">Sugestão do OnIt (dados © OpenStreetMap). Edite à vontade — vira sua.</p>}
    </div>
  );
}

const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'rota';
