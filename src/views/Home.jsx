import { useMemo, useRef, useState } from 'react';
import { useRoutes, TYPES, TYPE_KEYS, rankFor, estimate, routePoints, DEFAULT_PLAN, DEFAULT_PACES, WEEKDAYS, fillPaces, parseGPX, saveRoute, toggleFavorite } from '../lib/routes.js';
import { usePref } from '../lib/store.js';
import { useHere, locateOnce } from '../lib/location.js';
import { fmtKm, fmtDuration, haversine, climb } from '../lib/geo.js';
import { elevationProfile } from '../lib/services.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute, colorOf } from '../components/draw.js';
import { TypeChip, RouteShape, toast } from '../components/ui.jsx';
import { go } from '../lib/nav.js';
import * as store from '../lib/store.js';
import { useRuns, analyze, dayKey, paceOf, weekStart } from '../lib/runs.js';

const LETTER = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** a semana de treino (seg → dom): plano de cada dia + o que você já correu */
function WeekStrip({ plan, runs, onPick }) {
  const start = weekStart();
  const todayKey = new Date().toLocaleDateString('sv-SE');
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = d.toLocaleDateString('sv-SE');
    const type = plan?.[d.getDay()] ?? DEFAULT_PLAN[d.getDay()];
    const km = runs.filter((r) => dayKey(r.start_local) === key).reduce((s, r) => s + r.dist, 0);
    return { key, d, type, km, today: key === todayKey, past: key < todayKey };
  });
  const total = days.reduce((s, x) => s + x.km, 0);
  return (
    <div className="week">
      {days.map((x) => {
        const T = TYPES[x.type];
        return (
          <button key={x.key} className={`day ${x.today ? 'today' : ''} ${x.km ? 'done' : ''} ${x.past && !x.km && T ? 'missed' : ''}`} style={{ '--c': T?.color || '#475569' }} onClick={() => T && onPick(x.type)} title={T ? T.label : 'Descanso'}>
            <span className="dl">{LETTER[x.d.getDay()]}</span>
            <span className="de">{x.km ? '✓' : T ? T.emoji : '·'}</span>
            <span className="dk">{x.km ? (x.km / 1000).toFixed(1).replace('.', ',') : ''}</span>
          </button>
        );
      })}
      {total > 0 && <span className="week-total">{fmtKm(total)}<small>na semana</small></span>}
    </div>
  );
}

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
            <span className="eyebrow">{WEEKDAYS[today]} · treino do dia</span>
            <h2><span className="big-emoji">{TYPES[todayType].emoji}</span> {TYPES[todayType].label}</h2>
          </div>
          <WeekStrip plan={plan} runs={runs} onPick={setF} />
          {doneToday && (
            <button className="pick done" onClick={() => go(`/log/${doneToday.id}`)}>
              <RouteShape line={doneToday.line} color="#22c55e" size={44} />
              <span className="pick-body">
                <b>✓ Feito: {doneToday.name}</b>
                <span className="small muted">{fmtKm(doneToday.dist)} · {paceOf(doneToday.moving, doneToday.dist)}/km{analyze(doneToday, routes).match ? ` · ${analyze(doneToday, routes).match.route.name}` : ''}</span>
              </span>
              <span className="chev" aria-hidden>›</span>
            </button>
          )}
          {doneToday ? null : picks.length ? picks.map(({ r, d }) => {
            const w = r.workouts.find((x) => x.type === todayType);
            return (
              <button key={r.id} className="pick" onClick={() => go(`/route/${r.id}`)}>
                <RouteShape route={r} color={colorOf(r)} size={44} />
                <span className="pick-body">
                  <b>{r.name}</b>
                  <span className="small muted">{fmtKm(r.dist)}{d != null ? ` · a ${fmtKm(d)} de você` : r.area ? ` · ${r.area}` : ''}</span>
                  {w && <span className="small pick-w">{w.title}: {fillPaces(w.steps[0], paces)}</span>}
                </span>
                <span className="chev" aria-hidden>›</span>
              </button>
            );
          }) : <p className="small muted">Nenhuma rota de {TYPES[todayType].label.toLowerCase()} ainda. Crie uma ou use "Descobrir".</p>}
        </section>
      )}

      <div className="quick">
        <button className="q-btn primary" onClick={() => go('/edit/new')}><span>＋</span>Nova rota</button>
        <button className="q-btn" onClick={() => go('/discover')}><span>🔎</span>Descobrir</button>
        <button className="q-btn" onClick={() => go('/history')}><span>📈</span>Histórico</button>
        <button className="q-btn" onClick={() => fileRef.current?.click()}><span>⤓</span>GPX</button>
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
              <RouteShape route={r} color={colorOf(r)} />
              <div className="grow">
                <div className="row between">
                  <b className="rc-name">{r.name}</b>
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

