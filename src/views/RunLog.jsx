// Detalhe de uma corrida do histórico: mapa, ritmo por km, tiros e comparação com vezes anteriores na mesma rota.
import { useMemo } from 'react';
import { useRuns, analyze, runPoints, fmtDate, paceOf, setRunMeta } from '../lib/runs.js';
import { useRoutes, TYPES, TYPE_KEYS, routePoints, saveRoute } from '../lib/routes.js';
import { fmtKm, fmtDuration, fmtPace, simplify } from '../lib/geo.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { TypeChip, ElevationChart, toast } from '../components/ui.jsx';
import { go, back } from '../lib/nav.js';
import { remove } from '../lib/store.js';

export default function RunLog({ id }) {
  const runs = useRuns();
  const routes = useRoutes();
  const run = runs.find((r) => r.id === id);
  const a = run ? analyze(run, routes) : null;
  const pts = run ? runPoints(run) : [];

  useLayer((g, map) => {
    if (!run) return;
    if (a?.match) drawRoute(g, routePoints(a.match.route), colorOf(a.match.route), { weight: 8, arrows: false, ends: false, faded: true });
    drawRoute(g, pts, TYPES[a?.type]?.color || '#f97316', { weight: 4, step: 1000 });
    fitTo(map, pts);
  }, [run?.line, a?.match?.route?.id]);

  // outras vezes na mesma rota
  const same = useMemo(() => {
    if (!run || !a?.match) return [];
    return runs.filter((r) => r.id !== run.id && analyze(r, routes).match?.route.id === a.match.route.id).slice(0, 6);
  }, [runs, routes, run, a]);

  if (!run) return <div className="panel-body"><p>Corrida não encontrada.</p><button className="btn" onClick={() => go('/history')}>Voltar</button></div>;

  const elev = run.streams?.altitude;
  const hrs = run.splits?.filter((s) => s.hr);
  const fastest = run.splits?.length ? Math.min(...run.splits.filter((s) => s.d > 500).map((s) => s.t / (s.d / 1000))) : null;
  const best = same.length ? same.reduce((b, r) => (r.moving / r.dist < b.moving / b.dist ? r : b), same[0]) : null;
  const diff = best ? run.moving / (run.dist / 1000) - best.moving / (best.dist / 1000) : null;

  const asRoute = () => {
    const r = saveRoute({ name: run.name, points: simplify(pts, 4), types: [a.type], elev: elev ? elev.filter((_, i) => i % Math.ceil(elev.length / 80) === 0) : [], gain: run.gain, source: 'strava', notes: `Criada a partir da corrida de ${fmtDate(run)}` });
    toast('Rota criada a partir da corrida');
    go(`/route/${r.id}`);
  };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={back}>← Voltar</button>
        {run.url && <a className="small muted" href={run.url} target="_blank" rel="noreferrer">Ver no Intervals.icu ↗</a>}
      </div>
      <h2 className="title" style={{ '--c': TYPES[a.type]?.color }}>{run.name}</h2>
      <p className="small muted">{fmtDate(run)}{run.device ? ` · ${run.device}` : ''}</p>

      <div className="stats">
        <div><b>{fmtKm(run.dist)}</b><span>distância</span></div>
        <div><b>{fmtDuration(run.moving)}</b><span>tempo</span></div>
        <div><b>{paceOf(run.moving, run.dist)}</b><span>ritmo /km</span></div>
        <div><b>{run.hr ? `♥ ${run.hr}` : `+${run.gain} m`}</b><span>{run.hr ? 'FC média' : 'subida'}</span></div>
      </div>

      <div className="field">Tipo de treino
        <div className="chips">{TYPE_KEYS.map((t) => <TypeChip key={t} t={t} small active={a.type === t} onClick={() => setRunMeta(run.id, { type: t })} />)}</div>
      </div>

      <section className="card">
        {a.match ? (
          <>
            <p className="small">📍 Corrida na rota <b><a href={`#/route/${a.match.route.id}`}>{a.match.route.name}</a></b>{a.match.laps > 1 ? ` — ${a.match.laps} voltas` : ''} {a.match.manual ? '(escolhida por você)' : `(${Math.round(a.match.cover * 100)}% da rota)`}</p>
            {diff != null && <p className="small">{diff < 0 ? '🔥' : '•'} {Math.abs(Math.round(diff))} s/km {diff < 0 ? 'mais rápido' : 'mais lento'} que sua melhor vez aqui ({paceOf(best.moving, best.dist)}/km em {fmtDate(best).split(' · ')[0]}).</p>}
          </>
        ) : <p className="small muted">Não reconheci nenhuma rota sua neste traçado.</p>}
        <div className="row gap wrap">
          <select className="input" value={run.routeId || ''} onChange={(e) => setRunMeta(run.id, { routeId: e.target.value || null })}>
            <option value="">{a.match && !a.match.manual ? 'Rota: automática' : 'Escolher rota…'}</option>
            {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="btn ghost sm" onClick={asRoute}>Salvar como rota nova</button>
          <button className="btn ghost danger sm" onClick={() => { if (confirm('Tirar esta corrida do histórico? Ela não volta na próxima importação.')) { remove(run.id); go('/history'); } }}>Apagar</button>
        </div>
      </section>

      {a.intervals && (
        <section>
          <h4>Tiros ({a.intervals.reps}× {fmtKm(a.intervals.repDist)} a {fmtPace(a.intervals.repPace)}/km)</h4>
          <div className="splits">
            {a.intervals.fast.map((l, i) => <div key={i}><span>#{i + 1}</span><b>{fmtPace(l.pace)}</b><span>{fmtKm(l.d)}{l.hr ? ` · ♥${l.hr}` : ''}</span></div>)}
          </div>
          <p className="tiny muted">Tiros detectados pelo Intervals.icu (ou pelas voltas do relógio). Ajuste os intervalos lá se algum ficou errado.</p>
        </section>
      )}

      {!!run.splits?.length && (
        <section>
          <h4>Ritmo por km</h4>
          <div className="bars">
            {run.splits.map((s, i) => {
              const pace = s.t / (s.d / 1000);
              const w = fastest ? Math.max(25, Math.min(100, (fastest / pace) * 100)) : 60;
              return (
                <div key={i} className="bar-row">
                  <span>{i + 1}</span>
                  <div className="bar-track"><span style={{ width: `${w}%`, background: pace === fastest ? '#22c55e' : TYPES[a.type]?.color }} /></div>
                  <b>{fmtPace(pace)}</b>
                  <span className="muted">{s.hr ? `♥${s.hr}` : ''}{s.z ? ` ${s.z > 0 ? '+' : ''}${s.z}m` : ''}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {elev?.length > 1 && <section><h4>Altimetria</h4><ElevationChart elev={elev} dist={run.dist} color={TYPES[a.type]?.color} /></section>}
      {hrs?.length > 0 && run.hr_max && <p className="small muted">FC máx. {run.hr_max} bpm{run.cadence ? ` · cadência média ${run.cadence} ppm` : ''}{run.calories ? ` · ${run.calories} kcal` : ''}</p>}

      {!!same.length && (
        <section>
          <h4>Outras vezes nesta rota</h4>
          <ul className="routes">
            {same.map((r) => (
              <li key={r.id} className="route-card" style={{ '--c': '#64748b' }} onClick={() => go(`/log/${r.id}`)}>
                <div className="grow small"><b>{fmtDate(r).split(' · ')[0]}</b> · {fmtKm(r.dist)} · {paceOf(r.moving, r.dist)}/km{r.hr ? ` · ♥${r.hr}` : ''}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
