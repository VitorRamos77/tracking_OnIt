// Criar/editar rota: clique no mapa para marcar pontos; com "Seguir ruas" o caminho gruda nas ruas/trilhas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRoutes, routePoints, saveRoute, KIND, TYPES } from '../lib/routes.js';
import { save as storeSave, getItem } from '../lib/store.js';
import { routeFoot, elevationProfile, placeName } from '../lib/services.js';
import { lengthOf, simplify, fmtKm, climb, haversine } from '../lib/geo.js';
import { useLayer, useMap, L, dot, fitTo, alive } from '../components/MapView.jsx';
import { drawRoute } from '../components/draw.js';
import { TypePicker, toast } from '../components/ui.jsx';
import { go, back, replace } from '../lib/nav.js';
import { setBusy } from '../lib/busy.js';
import { locateOnce } from '../lib/location.js';
import { getSyncUser } from '../lib/sync.js';

const empty = { wps: [], segs: [] };

function fromRoute(pts) {
  if (pts.length < 2) return empty;
  let tol = 15, key = simplify(pts, tol);
  while (key.length > 40) { tol *= 1.6; key = simplify(pts, tol); }
  const idx = [];
  let j = 0;
  for (const k of key) { while (j < pts.length && pts[j] !== k) j++; idx.push(Math.min(j, pts.length - 1)); }
  const segs = [];
  for (let i = 1; i < idx.length; i++) segs.push(pts.slice(idx[i - 1], idx[i] + 1));
  return { wps: idx.map((i) => pts[i]), segs };
}
const flatten = (segs) => segs.reduce((acc, s, i) => acc.concat(i ? s.slice(1) : s), []);

export default function Editor({ id }) {
  const isNew = !id || id === 'new';
  const routes = useRoutes();
  const existing = isNew ? null : routes.find((r) => r.id === id);
  const DRAFT = 'onit.draft.' + (isNew ? 'new' : id);
  const { map } = useMap();

  const initial = useMemo(() => {
    try { const d = JSON.parse(localStorage.getItem(DRAFT)); if (d?.geo?.wps) return d; } catch { /* ok */ }
    return {
      geo: existing ? fromRoute(routePoints(existing)) : empty,
      meta: { name: existing?.name || '', types: existing?.types || [], surface: existing?.surface || '', notes: existing?.notes || '', area: existing?.area || '', outBack: !!existing?.outBack },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, !!existing]);

  const [geo, setGeo] = useState(initial.geo);
  const [meta, setMeta] = useState(initial.meta);
  const [snap, setSnap] = useState(() => localStorage.getItem('onit.snap') !== '0');
  const [pending, setPending] = useState(0);
  const geoRef = useRef(geo);
  const queue = useRef(Promise.resolve());
  const history = useRef([]);
  const dirty = useRef(false);

  useEffect(() => { setBusy('edit', true); return () => setBusy('edit', false); }, []);
  useEffect(() => { localStorage.setItem('onit.snap', snap ? '1' : '0'); }, [snap]);
  // rascunho salvo a cada mudança: nada se perde se o app fechar/atualizar
  useEffect(() => {
    if (!dirty.current) return;
    try { localStorage.setItem(DRAFT, JSON.stringify({ geo, meta })); } catch { /* sem espaço */ }
  }, [geo, meta, DRAFT]);

  const commit = (g, keepOB = false) => { if (!keepOB) setMeta((m) => (m.outBack ? { ...m, outBack: false } : m)); history.current.push(geoRef.current); if (history.current.length > 60) history.current.shift(); geoRef.current = g; dirty.current = true; setGeo(g); };
  const run = (fn) => { setPending((n) => n + 1); queue.current = queue.current.then(fn).catch((e) => toast(e.message, 'err')).finally(() => setPending((n) => n - 1)); };

  const path = async (a, b) => {
    if (!snap || haversine(a, b) < 15) return [a, b];
    const p = await routeFoot([a, b]);
    if (!p) { toast('Sem conexão com o roteador: usei linha reta neste trecho.', 'warn'); return [a, b]; }
    return p.length >= 2 ? p : [a, b];
  };

  const addPoint = (p) => run(async () => {
    const g = geoRef.current;
    if (!g.wps.length) return commit({ wps: [p], segs: [] });
    const seg = await path(g.wps[g.wps.length - 1], p);
    commit({ wps: [...g.wps, p], segs: [...g.segs, seg] });
  });
  const moveWp = (i, p) => run(async () => {
    const g = geoRef.current;
    const wps = g.wps.slice(); wps[i] = p;
    const segs = g.segs.slice();
    if (i > 0) segs[i - 1] = await path(wps[i - 1], p);
    if (i < wps.length - 1) segs[i] = await path(p, wps[i + 1]);
    commit({ wps, segs });
  });
  const removeWp = (i) => run(async () => {
    const g = geoRef.current;
    if (g.wps.length <= 1) return commit(empty);
    const wps = g.wps.filter((_, k) => k !== i);
    let segs = g.segs.slice();
    if (i === 0) segs = segs.slice(1);
    else if (i === g.wps.length - 1) segs = segs.slice(0, -1);
    else segs.splice(i - 1, 2, await path(wps[i - 1], wps[i]));
    commit({ wps, segs });
  });
  const undo = () => { const prev = history.current.pop(); if (prev) { geoRef.current = prev; dirty.current = true; setGeo(prev); } };
  const closeLoop = () => { const g = geoRef.current; if (g.wps.length > 1) addPoint(g.wps[0]); };
  const outBack = () => run(async () => {
    const g = geoRef.current;
    if (g.wps.length < 2) return;
    commit({ wps: [...g.wps, ...g.wps.slice(0, -1).reverse()], segs: [...g.segs, ...g.segs.slice().reverse().map((s) => s.slice().reverse())] }, true);
    setMeta((m) => ({ ...m, outBack: true }));
  });
  const reverse = () => { const g = geoRef.current; commit({ wps: g.wps.slice().reverse(), segs: g.segs.slice().reverse().map((s) => s.slice().reverse()) }, true); };
  const clear = () => { if (confirm('Apagar todo o traçado?')) { setMeta((m) => ({ ...m, outBack: false })); commit(empty); } };

  const pts = useMemo(() => flatten(geo.segs), [geo]);
  const dist = lengthOf(pts);

  // clique no mapa = novo ponto
  useEffect(() => {
    if (!alive(map)) return;
    const onClick = (e) => addPoint([e.latlng.lat, e.latlng.lng]);
    map.on('click', onClick);
    map.getContainer().classList.add('editing');
    return () => { map.off('click', onClick); map.getContainer().classList.remove('editing'); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, snap]);

  useLayer((g) => {
    if (pts.length >= 2) drawRoute(g, pts, '#f97316', { weight: 5, step: 1000, ends: false });
    geo.wps.forEach((w, i) => {
      const first = i === 0, last = i === geo.wps.length - 1;
      const m = L.marker(w, {
        draggable: true,
        icon: dot(first ? '#22c55e' : last ? '#ef4444' : '#fff', first || last ? 16 : 12, 'border:3px solid #f97316;cursor:grab'),
        title: first && geo.wps.length > 2 ? 'Clique para fechar a volta · arraste para mover' : 'Arraste para mover · clique direito para remover',
      }).addTo(g);
      m.on('dragend', (e) => { const ll = e.target.getLatLng(); moveWp(i, [ll.lat, ll.lng]); });
      m.on('click', (e) => { L.DomEvent.stop(e); if (first && geo.wps.length > 2) closeLoop(); });
      m.on('contextmenu', (e) => { L.DomEvent.stop(e); removeWp(i); });
    });
  }, [geo]);

  useEffect(() => {
    if (!map) return;
    if (existing && pts.length > 1) fitTo(map, pts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  const onSave = async () => {
    if (pts.length < 2) return toast('Marque pelo menos 2 pontos no mapa.', 'warn');
    if (!meta.types.length) return toast('Escolha pelo menos um tipo de treino.', 'warn');
    let name = meta.name.trim();
    let area = meta.area;
    if (!area) area = await placeName(pts[0]);
    if (!name) name = `Rota ${area || ''} ${fmtKm(dist)}`.replace(/\s+/g, ' ').trim();
    const saved = saveRoute({ ...(existing || {}), ...meta, name, area, points: pts, id: existing?.id, elev: existing?.elev || [], gain: existing?.gain || 0 });
    const changedLine = !existing || existing.line !== saved.line;
    localStorage.removeItem(DRAFT);
    dirty.current = false;
    toast(getSyncUser() ? 'Rota salva — já aparece no outro aparelho.' : 'Rota salva neste aparelho. Entre na conta (Ajustes) para ver no celular.');
    if (isNew) replace(`/route/${saved.id}`); else go(`/route/${saved.id}`);
    if (changedLine) {
      elevationProfile(pts).then((elev) => {
        const cur = getItem(saved.id);
        if (elev && cur && cur.line === saved.line) storeSave(KIND, { id: saved.id, elev, gain: climb(elev).gain });
      });
    }
  };
  const cancel = () => {
    if (dirty.current && !confirm('Descartar as alterações?')) return;
    localStorage.removeItem(DRAFT);
    back();
  };

  const [place, setPlace] = useState('');
  const search = async (e) => {
    e.preventDefault();
    if (!place.trim() || !map) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(place)}`);
      const [hit] = await r.json();
      if (!hit) return toast('Lugar não encontrado', 'warn');
      map.setView([Number(hit.lat), Number(hit.lon)], 16);
    } catch { toast('Busca indisponível agora', 'err'); }
  };
  const meHere = async () => { try { const h = await locateOnce(); map?.setView(h.pos, 16); } catch (e) { toast(e.message, 'err'); } };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={cancel}>← Cancelar</button>
        <b>{isNew ? 'Nova rota' : 'Editar rota'}</b>
        <button className="btn primary sm" onClick={onSave} disabled={pending > 0}>Salvar</button>
      </div>

      <div className="editor-stats">
        <div><b>{fmtKm(dist)}</b><span>distância</span></div>
        <div><b>{geo.wps.length}</b><span>pontos</span></div>
        <div>{pending > 0 ? <b className="spin">⟳</b> : <b>✓</b>}<span>{pending > 0 ? 'traçando…' : 'pronto'}</span></div>
      </div>

      <p className="small muted hint">
        {geo.wps.length === 0 ? 'Clique/toque no mapa onde a rota começa.' : 'Continue clicando para traçar. Arraste os pontos para ajustar; clique direito remove. Clique no ponto verde para fechar a volta.'}
      </p>

      <div className="row gap wrap tools">
        <label className="switch"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Seguir ruas/trilhas</label>
        <button className="btn sm" onClick={undo} disabled={!history.current.length}>↶ Desfazer</button>
        <button className="btn sm" onClick={closeLoop} disabled={geo.wps.length < 3}>⟲ Fechar volta</button>
        <button className="btn sm" onClick={outBack} disabled={geo.wps.length < 2}>⇄ Ida e volta</button>
        <button className="btn sm" onClick={reverse} disabled={geo.wps.length < 2}>Inverter</button>
        <button className="btn sm ghost danger" onClick={clear} disabled={!geo.wps.length}>Limpar</button>
      </div>

      <form className="row gap" onSubmit={search}>
        <input className="input grow" placeholder="Ir para um lugar (ex.: Aterro do Flamengo)" value={place} onChange={(e) => setPlace(e.target.value)} />
        <button className="btn">Ir</button>
        <button type="button" className="btn icon" title="Minha localização" onClick={meHere}>📍</button>
      </form>

      <label className="field">Nome
        <input className="input" value={meta.name} placeholder="Ex.: Tiros no Aterro" onChange={(e) => { dirty.current = true; setMeta({ ...meta, name: e.target.value }); }} />
      </label>
      <div className="field">Bom para (tipo de treino)
        <TypePicker value={meta.types} onChange={(types) => { dirty.current = true; setMeta({ ...meta, types }); }} />
        {meta.types[0] && <span className="small muted">Principal: {TYPES[meta.types[0]].label} (o primeiro escolhido)</span>}
      </div>
      <label className="field">Piso / terreno
        <input className="input" value={meta.surface} placeholder="Asfalto, ciclovia, trilha…" onChange={(e) => { dirty.current = true; setMeta({ ...meta, surface: e.target.value }); }} />
      </label>
      <label className="field">Anotações
        <textarea className="input" rows={3} value={meta.notes} placeholder="Onde tem água, melhor horário, onde começa o tiro…" onChange={(e) => { dirty.current = true; setMeta({ ...meta, notes: e.target.value }); }} />
      </label>
    </div>
  );
}
