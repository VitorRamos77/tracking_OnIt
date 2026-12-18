import { useMemo, useRef, useState } from 'react';
import { useRoutes, TYPES, TYPE_KEYS, rankFor, estimate, routePoints, DEFAULT_PLAN, DEFAULT_PACES, WEEKDAYS, fillPaces, parseGPX, saveRoute, toggleFavorite } from '../lib/routes.js';
import { usePref } from '../lib/store.js';
import { useHere, locateOnce } from '../lib/location.js';
import { fmtKm, fmtDuration, haversine, climb } from '../lib/geo.js';
import { elevationProfile } from '../lib/services.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { TypeChip, toast } from '../components/ui.jsx';
import { go } from '../lib/nav.js';
import * as store from '../lib/store.js';
import { useRuns, analyze, dayKey, paceOf } from '../lib/runs.js';

export default function Home() {
  const routes = useRoutes();
  const paces = usePref('paces', DEFAULT_PACES);
  const plan = usePref('plan', DEFAULT_PLAN);
  const here = useHere();
  const [filter, setFilter] = useState(() => sessionStorage.getItem('onit.filter') || '');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('perto');
  const fileRef = useRef(null);

  const setF = (t) => { const v = filter === t ? '' : t; setFilter(v); sessionStorage.setItem('onit.filter', v); };
  const pos = here?.pos;

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    let l = routes.filter((r) => (!filter || r.types.includes(filter)) && (!qq || `${r.name} ${r.area || ''}`.toLowerCase().includes(qq)));
    const d = (r) => (pos ? haversine(pos, routePoints(r)[0]) : 0);
    if (sort === 'perto' && pos) l = [...l].sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || d(a) - d(b));
    if (sort === 'dist') l = [...l].sort((a, b) => a.dist - b.dist);
    return l;
  }, [routes, filter, q, sort, pos]);

  const today = new Date().getDay();
  const todayType = plan?.[today] ?? DEFAULT_PLAN[today];
  const picks = todayType ? rankFor(routes, todayType, pos).slice(0, 2) : [];
  const runs = useRuns();
  const todayKey = new Date().toLocaleDateString('sv-SE');
  const doneToday = runs.find((r) => dayKey(r.start_local) === todayKey);

  useLayer((g, map) => {
    const all = [];
    for (const r of list) {
      const pts = routePoints(r);
      all.push(...pts);
      drawRoute(g, pts, colorOf(r), { weight: 4, arrows: false, ends: false, tooltip: `${r.name} · ${fmtKm(r.dist)}`, onClick: () => go(`/route/${r.id}`) });
    }
    if (all.length && !sessionStorage.getItem('onit.fitted')) { fitTo(map, all); sessionStorage.setItem('onit.fitted', '1'); }
  }, [list]);

  const findMe = async () => {
    try { await locateOnce(); setSort('perto'); toast('Ordenado pelas rotas mais perto de você'); }
    catch (e) { toast(e.message, 'err'); }
  };

  const importGpx = async (file) => {
    if (!file) return;
    try {
      const g = parseGPX(await file.text());
      const saved = saveRoute({ name: g.name, points: g.points, types: ['continua'], elev: g.elev, gain: g.gain, source: 'gpx' });
      if (!g.elev.length) elevationProfile(g.points).then((elev) => elev && store.save('onit-route', { id: saved.id, elev, gain: climb(elev).gain }));
      toast('Rota importada! Ajuste os tipos de treino.');
      go(`/edit/${saved.id}`);
    } catch (e) { toast(e.message, 'err'); }
    finally { fileRef.current.value = ''; }
  };

  return (
    <div className="panel-body">
      {todayType && TYPES[todayType] && (
        <section className="today" style={{ '--c': TYPES[todayType].color }}>
          <div className="today-head">
            <span className="muted small">{WEEKDAYS[today]} · treino do dia</span>
            <h2>{TYPES[todayType].emoji} {TYPES[todayType].label}</h2>
          </div>
          {doneToday && (
            <button className="pick done" onClick={() => go(`/log/${doneToday.id}`)}>
              <b>✓ Feito: {doneToday.name}</b>
              <span className="small muted">{fmtKm(doneToday.dist)} · {paceOf(doneToday.moving, doneToday.dist)}/km{analyze(doneToday, routes).match ? ` · ${analyze(doneToday, routes).match.route.name}` : ''}</span>
            </button>
          )}
          {doneToday ? null : picks.length ? picks.map(({ r, d }) => {
            const w = r.workouts.find((x) => x.type === todayType);
            return (
              <button key={r.id} className="pick" onClick={() => go(`/route/${r.id}`)}>
                <b>{r.name}</b>
                <span className="small muted">{fmtKm(r.dist)}{d != null ? ` · a ${fmtKm(d)} de você` : r.area ? ` · ${r.area}` : ''}</span>
                {w && <span className="small">{w.title}: {fillPaces(w.steps[0], paces)}</span>}
              </button>
            );
          }) : <p className="small muted">Nenhuma rota de {TYPES[todayType].label.toLowerCase()} ainda. Crie uma ou use "Descobrir".</p>}
        </section>
      )}

      <div className="row wrap gap">
        <button className="btn primary" onClick={() => go('/edit/new')}>＋ Nova rota</button>
        <button className="btn" onClick={() => go('/discover')}>🔎 Descobrir perto</button>
        <button className="btn ghost" onClick={() => fileRef.current?.click()}>Importar GPX</button>
        <input ref={fileRef} type="file" accept=".gpx,application/gpx+xml" hidden onChange={(e) => importGpx(e.target.files?.[0])} />
      </div>

      <div className="chips scroll">
        <button className={`chip ${!filter ? 'on' : ''}`} style={{ '--c': '#e5e7eb' }} onClick={() => setF('')}>Todas</button>
        {TYPE_KEYS.map((t) => <TypeChip key={t} t={t} active={filter === t} onClick={() => setF(t)} />)}
      </div>
      {filter && <p className="small muted type-desc">{TYPES[filter].desc}</p>}

      <div className="row gap">
        <input className="input grow" placeholder="Buscar rota ou bairro…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={sort} onChange={(e) => { setSort(e.target.value); if (e.target.value === 'perto' && !pos) findMe(); }}>
          <option value="perto">Mais perto</option>
          <option value="nome">Nome</option>
          <option value="dist">Distância</option>
        </select>
        {!pos && <button className="btn icon" title="Usar minha localização" onClick={findMe}>📍</button>}
      </div>

      <ul className="routes">
        {list.map((r) => {
          const est = estimate(r, paces);
          const d = pos ? haversine(pos, routePoints(r)[0]) : null;
          return (
            <li key={r.id} className="route-card" style={{ '--c': colorOf(r) }} onClick={() => go(`/route/${r.id}`)}>
              <div className="grow">
                <div className="row between">
                  <b>{r.name}</b>
                  <button className={`star ${r.favorite ? 'on' : ''}`} title="Favorita" onClick={(e) => { e.stopPropagation(); toggleFavorite(r); }}>★</button>
                </div>
                <div className="small muted">
                  {fmtKm(r.dist)} · +{r.gain || 0} m{est ? ` · ~${fmtDuration(est)}` : ''}{d != null ? ` · a ${fmtKm(d)}` : r.area ? ` · ${r.area}` : ''}
                </div>
                <div className="chips">{r.types.map((t) => <TypeChip key={t} t={t} small />)}</div>
              </div>
            </li>
          );
        })}
        {!list.length && <li className="muted small empty">Nenhuma rota com esse filtro.</li>}
      </ul>
    </div>
  );
}

