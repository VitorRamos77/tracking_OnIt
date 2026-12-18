// Descobrir: procura no OpenStreetMap pistas de atletismo, parques e caminhos com nome perto de você.
import { useState } from 'react';
import { discoverNearby, elevationProfile } from '../lib/services.js';
import { locateOnce } from '../lib/location.js';
import { chainWays, saveRoute, KIND } from '../lib/routes.js';
import { fmtKm, lengthOf, climb, simplify } from '../lib/geo.js';
import { save as storeSave } from '../lib/store.js';
import { useLayer, useMap, fitTo, L } from '../components/MapView.jsx';
import { TypeChip, toast } from '../components/ui.jsx';
import { go, back } from '../lib/nav.js';

const KINDS = {
  pista: { label: 'Pista de atletismo', icon: '🏟️', types: ['tiros'], why: 'Pista de atletismo: distância exata (≈400 m por volta), piso próprio e sem trânsito — o melhor lugar para tiros.' },
  caminho: { label: 'Caminho / ciclovia', icon: '🛤️', types: ['continua', 'fartlek'], why: 'Caminho para pedestres/ciclistas com nome no OpenStreetMap: menos carros e menos paradas.' },
  parque: { label: 'Parque', icon: '🌳', types: ['regenerativo', 'continua'], why: 'Contorno de parque: lugar agradável para trotes leves e contínuas curtas.' },
};

export default function Discover() {
  const { map } = useMap();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(null);
  const [radius, setRadius] = useState(3000);

  const search = async (useGps) => {
    setBusy(true); setErr(''); setSel(null);
    try {
      let center;
      if (useGps) center = (await locateOnce()).pos;
      else { const c = map.getCenter(); center = [c.lat, c.lng]; }
      const res = await discoverNearby(center, radius);
      setList(res);
      if (!res.length) setErr('Nada encontrado nesse raio. Aumente o raio ou mova o mapa.');
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };

  useLayer((g, m) => {
    if (!list) return;
    const all = [];
    for (const p of list) {
      const active = sel === p.key;
      for (const w of p.ways) {
        all.push(...w);
        L.polyline(w, { color: p.kind === 'pista' ? '#ff5d5d' : p.kind === 'parque' ? '#5eead4' : '#ffb02e', weight: active ? 7 : 4, opacity: sel && !active ? 0.35 : 0.9 })
          .on('click', () => setSel(p.key)).bindTooltip(p.name, { sticky: true, className: 'tip' }).addTo(g);
      }
    }
    if (sel) fitTo(m, list.find((p) => p.key === sel)?.ways.flat()); else if (all.length) fitTo(m, all);
  }, [list, sel]);

  const add = async (p) => {
    const meta = KINDS[p.kind];
    let pts = p.kind === 'caminho' ? chainWays(p.ways) : p.ways.slice().sort((a, b) => lengthOf(b) - lengthOf(a))[0];
    pts = simplify(pts, 2);
    if (pts.length < 2) return toast('Não deu para montar um traçado com este lugar.', 'err');
    const saved = saveRoute({
      name: p.name, area: '', types: meta.types, points: pts, source: 'osm', why: meta.why,
      surface: p.tags?.surface ? `Piso: ${p.tags.surface}` : '', elev: [], gain: 0,
    });
    toast('Adicionada às suas rotas!');
    elevationProfile(pts).then((elev) => elev && storeSave(KIND, { id: saved.id, elev, gain: climb(elev).gain }));
    go(`/route/${saved.id}`);
  };

  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={back}>← Voltar</button>
        <b>Descobrir lugares para correr</b>
        <span />
      </div>
      <p className="small muted">Busca no OpenStreetMap pistas de atletismo (tiros), ciclovias e caminhos com nome (contínua/fartlek) e parques (regenerativo).</p>
      <div className="row gap wrap">
        <button className="btn primary" disabled={busy} onClick={() => search(true)}>📍 Perto de mim</button>
        <button className="btn" disabled={busy || !map} onClick={() => search(false)}>No centro do mapa</button>
        <select className="input" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>
          <option value={1500}>1,5 km</option>
          <option value={3000}>3 km</option>
          <option value={6000}>6 km</option>
        </select>
      </div>
      {busy && <p className="small"><span className="spin">⟳</span> Procurando…</p>}
      {err && <p className="small err-text">{err}</p>}
      {list && (
        <ul className="routes">
          {list.map((p) => (
            <li key={p.key} className={`route-card ${sel === p.key ? 'sel' : ''}`} style={{ '--c': p.kind === 'pista' ? '#ff5d5d' : p.kind === 'parque' ? '#5eead4' : '#ffb02e' }} onClick={() => setSel(p.key)}>
              <div className="grow">
                <b>{KINDS[p.kind].icon} {p.name}</b>
                <div className="small muted">{KINDS[p.kind].label} · {fmtKm(p.length)} · a {fmtKm(p.dist)}</div>
                <div className="chips">{KINDS[p.kind].types.map((t) => <TypeChip key={t} t={t} small />)}</div>
              </div>
              <button className="btn sm" onClick={(e) => { e.stopPropagation(); add(p); }}>＋ Salvar</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
