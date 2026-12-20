// Histórico: corridas que chegam sozinhas do Intervals.icu (que recebe do relógio pelo Zepp).
import { useEffect, useMemo, useState } from 'react';
import { useRuns, analyze, runPoints, fmtDate, paceOf, weekStart } from '../lib/runs.js';
import { useRoutes, TYPES } from '../lib/routes.js';
import { useSync } from '../lib/sync.js';
import { useIntervals, connect, syncRuns } from '../lib/intervals.js';
import { fmtKm, fmtDuration } from '../lib/geo.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute } from '../components/draw.js';
import { TypeChip, RouteShape, toast } from '../components/ui.jsx';
import { go } from '../lib/nav.js';

/** km por semana (últimas 8) */
function WeekBars({ runs }) {
  const ws = weekStart();
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const a = new Date(ws); a.setDate(ws.getDate() - (7 - i) * 7);
    const b = new Date(a); b.setDate(a.getDate() + 7);
    const km = runs.filter((r) => r.start >= a.toISOString() && r.start < b.toISOString()).reduce((s, r) => s + r.dist, 0) / 1000;
    return { a, km, cur: i === 7 };
  });
  const max = Math.max(5, ...weeks.map((w) => w.km));
  return (
    <div className="wbars" role="img" aria-label="Quilômetros por semana">
      {weeks.map((w) => (
        <div key={w.a.toISOString()} className={`wbar ${w.cur ? 'cur' : ''}`}>
          <span className="wv">{w.km ? w.km.toFixed(w.km < 10 ? 1 : 0).replace('.', ',') : ''}</span>
          <span className="wb" style={{ height: `${Math.max(3, (w.km / max) * 100)}%` }} />
          <span className="wl">{w.a.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
        </div>
      ))}
    </div>
  );
}

export default function History() {
  const runs = useRuns();
  const routes = useRoutes();
  const icu = useIntervals();
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState('');

  const week = useMemo(() => {
    const ws = weekStart().toISOString();
    const w = runs.filter((r) => r.start >= ws);
    return { n: w.length, dist: w.reduce((s, r) => s + r.dist, 0), time: w.reduce((s, r) => s + (r.moving || 0), 0) };
  }, [runs]);

  useLayer((g, map) => {
    const all = [];
    for (const r of runs.slice(0, 15)) {
      const pts = runPoints(r);
      all.push(...pts);
      drawRoute(g, pts, TYPES[analyze(r, routes).type]?.color || '#9aa4b2', { weight: 3, arrows: false, ends: false, onClick: () => go(`/log/${r.id}`), tooltip: r.name });
    }
    if (all.length) fitTo(map, all);
  }, [runs, routes.length]);

  const report = (r) => toast(r.saved ? `${r.saved} corrida(s) importada(s)${r.pending ? ` — faltam ${r.pending}, toque em ↻ de novo` : ''}` : r.viaStrava ? 'Nada novo. Atenção: corridas que chegam ao Intervals.icu pelo Strava vêm vazias — ligue o Zepp direto no Intervals.icu.' : 'Nada novo no Intervals.icu.', r.viaStrava && !r.saved ? 'warn' : '');
  const doConnect = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { report(await connect(key)); setKey(''); } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };
  const syncNow = async () => {
    setBusy(true);
    try { report(await syncRuns({ days: 60 })); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={() => go('/')}>← Rotas</button>
        <b>Histórico</b>
        {icu.key ? <button className="btn sm" disabled={busy || icu.syncing} onClick={syncNow} title="Buscar corridas novas">{busy || icu.syncing ? '⟳' : '↻'} Atualizar</button> : <span />}
      </div>

      {!icu.key ? (
        <section className="card icu">
          <h4>Ligue o histórico automático</h4>
          <p className="small">O relógio manda cada corrida para o Intervals.icu (grátis) pelo app Zepp; o OnIt busca de lá sozinho, já reconhecendo a rota e os tiros.</p>
          <ol className="small muted">
            <li>Crie uma conta em <a href="https://intervals.icu" target="_blank" rel="noreferrer">intervals.icu</a>.</li>
            <li>No Zepp: Perfil → Contas de terceiros → Intervals.icu → ligar.</li>
            <li>No Intervals.icu: Settings → Developer Settings → API Key. Cole abaixo.</li>
          </ol>
          <form className="row gap" onSubmit={doConnect}>
            <input className="input grow" type="password" autoComplete="off" placeholder="API Key do Intervals.icu" value={key} onChange={(e) => setKey(e.target.value)} />
            <button className="btn icu-btn" disabled={busy || !key.trim()}>{busy ? 'Ligando…' : 'Ligar'}</button>
          </form>
          <p className="tiny muted">A chave fica só neste aparelho. Basta ligar em um (o celular, por exemplo): as corridas importadas aparecem nos outros pela sua conta{sync.user ? '' : ' — entre na conta em Ajustes para isso'}.</p>
        </section>
      ) : (
        <p className="small muted">
          Intervals.icu ligado{icu.athlete ? ` (${icu.athlete})` : ''}.{' '}
          {icu.error ? <span className="warn-text">{icu.error}</span> : icu.lastSync ? `Última busca: ${new Date(icu.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : ''}
        </p>
      )}

      {!!runs.length && <section className="card"><div className="row between"><h4>Km por semana</h4><span className="tiny muted">últimas 8</span></div><WeekBars runs={runs} /></section>}
      {!!runs.length && (
        <div className="stats">
          <div><b>{week.n}</b><span>corridas na semana</span></div>
          <div><b>{fmtKm(week.dist)}</b><span>na semana</span></div>
          <div><b>{fmtDuration(week.time)}</b><span>tempo</span></div>
          <div><b>{runs.length}</b><span>no total</span></div>
        </div>
      )}

      <ul className="routes">
        {runs.map((r) => {
          const a = analyze(r, routes);
          return (
            <li key={r.id} className="route-card" style={{ '--c': TYPES[a.type]?.color || '#888' }} onClick={() => go(`/log/${r.id}`)}>
              <RouteShape line={r.line} color={TYPES[a.type]?.color || '#888'} />
              <div className="grow">
                <div className="row between"><b className="ellipsis">{r.name}</b><span className="small muted">{fmtDate(r).split(' · ')[0]}</span></div>
                <div className="small muted">{fmtKm(r.dist)} · {fmtDuration(r.moving)} · {paceOf(r.moving, r.dist)}/km{r.hr ? ` · ♥ ${r.hr}` : ''}</div>
                <div className="chips">
                  <TypeChip t={a.type} small />
                  {a.match && <span className="chip sm" style={{ '--c': '#94a3b8' }}>📍 {a.match.route.name}{a.match.laps > 1 ? ` ×${a.match.laps}` : ''}</span>}
                  {a.intervals && <span className="chip sm" style={{ '--c': '#ff5d5d' }}>{a.intervals.reps}× {fmtKm(a.intervals.repDist)}</span>}
                </div>
              </div>
            </li>
          );
        })}
        {!runs.length && icu.key && <li className="muted small empty">Nenhuma corrida ainda. Depois que o relógio sincronizar com o Zepp, toque em ↻ Atualizar.</li>}
      </ul>
    </div>
  );
}
