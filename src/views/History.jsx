// Histórico: corridas que chegam sozinhas do Strava (que recebe do relógio pelo Zepp).
import { useEffect, useMemo, useState } from 'react';
import { useRuns, analyze, runPoints, fmtDate, paceOf, weekStart } from '../lib/runs.js';
import { useRoutes, TYPES } from '../lib/routes.js';
import { usePref } from '../lib/store.js';
import { useSync, callFn } from '../lib/sync.js';
import { fmtKm, fmtDuration } from '../lib/geo.js';
import { useLayer, fitTo } from '../components/MapView.jsx';
import { drawRoute } from '../components/draw.js';
import { TypeChip, toast } from '../components/ui.jsx';
import { go, replace } from '../lib/nav.js';

const MSG = {
  ok: 'Strava conectado! As corridas dos últimos 30 dias estão chegando.',
  cancelado: 'Conexão com o Strava cancelada.',
  expirou: 'O link expirou. Tente conectar de novo.',
  'sem-permissao': 'Para importar, marque a permissão de ver suas atividades no Strava.',
};

export default function History() {
  const runs = useRuns();
  const routes = useRoutes();
  const strava = usePref('strava', null);
  const sync = useSync();
  const [busy, setBusy] = useState(false);

  // volta do Strava: #/history?strava=ok
  useEffect(() => {
    const q = new URLSearchParams(location.hash.split('?')[1] || '');
    const st = q.get('strava');
    if (st) { toast(MSG[st] || st, st === 'ok' ? '' : 'warn'); replace('/history'); }
  }, []);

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

  const connect = async () => {
    setBusy(true);
    try { const { url } = await callFn('/start'); location.href = url; }
    catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  const syncNow = async () => {
    setBusy(true);
    try {
      const r = await callFn('/sync', { days: 60 });
      toast(r.saved ? `${r.saved} corrida(s) nova(s) importada(s)${r.pending > 0 ? ` — faltam ${r.pending}, toque de novo` : ''}` : 'Nada novo no Strava.');
    } catch (e) { toast(e.message, 'err'); }
    finally { setBusy(false); }
  };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={() => go('/')}>← Rotas</button>
        <b>Histórico</b>
        {strava?.connected ? <button className="btn sm" disabled={busy} onClick={syncNow}>{busy ? '⟳' : '↻'} Strava</button> : <span />}
      </div>

      {!sync.user ? (
        <section className="card">
          <h4>Entre na sua conta</h4>
          <p className="small muted">O histórico fica na nuvem, ligado à sua conta. Entre em Ajustes (mesma conta do Organizador).</p>
          <button className="btn primary" onClick={() => go('/settings')}>Ir para Ajustes</button>
        </section>
      ) : !strava?.connected ? (
        <section className="card strava">
          <h4>Conecte o Strava</h4>
          <p className="small">Seu Amazfit manda cada corrida para o Strava pelo app Zepp. Conectando aqui, ela aparece neste histórico sozinha assim que o relógio sincronizar — já com a rota reconhecida e os tiros separados.</p>
          <ol className="small muted">
            <li>No app Zepp: Perfil → Contas de terceiros → Strava → ligar.</li>
            <li>Aqui: toque em Conectar e autorize.</li>
          </ol>
          <button className="btn strava-btn" disabled={busy} onClick={connect}>Conectar com o Strava</button>
        </section>
      ) : (
        <p className="small muted">Conectado ao Strava{strava.athlete ? ` como ${strava.athlete}` : ''}. Corridas novas chegam sozinhas.</p>
      )}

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
        {!runs.length && sync.user && strava?.connected && <li className="muted small empty">Nenhuma corrida ainda. Assim que o relógio sincronizar com o Zepp, ela aparece aqui.</li>}
      </ul>
    </div>
  );
}
