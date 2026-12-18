import { createContext, useContext, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getPref } from '../lib/store';

const MapCtx = createContext(null);
export const useMap = () => useContext(MapCtx);

const OSM = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', sub: '', max: 19 };
const STYLES = {
  claro: OSM,
  ciclovias: { url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png', sub: 'abc', max: 20 },
  escuro: { ...OSM, dark: true },
};
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const HOME = [-22.9555, -43.18]; // Zona Sul do Rio (Urca/Botafogo)

/** mapa existe e não foi destruído? */
export const alive = (map) => !!(map && map._loaded && map._mapPane && map._container?.isConnected !== false);

export function MapProvider({ children }) {
  const [map, setMap] = useState(null);
  return <MapCtx.Provider value={{ map, setMap }}>{children}</MapCtx.Provider>;
}

export function MapView({ style }) {
  const ref = useRef(null);
  const ctx = useMap();
  const tiles = useRef(null);

  useEffect(() => {
    const view = (() => { try { return JSON.parse(localStorage.getItem('onit.view')); } catch { return null; } })();
    const map = L.map(ref.current, { zoomControl: false, attributionControl: true, worldCopyJump: true, tapTolerance: 20 })
      .setView(view?.c || HOME, view?.z || 13);
    L.control.zoom({ position: 'topright' }).addTo(map);
    map.on('moveend', () => {
      try { const c = map.getCenter(); localStorage.setItem('onit.view', JSON.stringify({ c: [c.lat, c.lng], z: map.getZoom() })); } catch { /* ok */ }
    });
    // o contêiner muda de tamanho (painel abre/fecha, celular gira)
    const ro = new ResizeObserver(() => map.invalidateSize({ debounceMoveend: true }));
    ro.observe(ref.current);
    ctx.setMap(map);
    return () => { ro.disconnect(); ctx.setMap(null); map.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = ctx.map;
    if (!alive(map)) return;
    const key = STYLES[style] ? style : 'claro';
    tiles.current?.remove();
    let errors = 0;
    const st = STYLES[key];
    map.getContainer().classList.toggle('dark-tiles', !!st.dark);
    const layer = L.tileLayer(st.url, { subdomains: st.sub || 'abc', maxZoom: 20, maxNativeZoom: st.max, attribution: ATTR + (key === 'ciclovias' ? ' · <a href="https://www.cyclosm.org">CyclOSM</a>' : '') });
    // se o servidor de mapas falhar, troca para o padrão do OpenStreetMap
    layer.on('tileerror', () => {
      if (++errors === 6 && st !== OSM && navigator.onLine) {
        layer.remove();
        tiles.current = L.tileLayer(OSM.url, { maxZoom: 20, maxNativeZoom: 19, attribution: ATTR }).addTo(map);
      }
    });
    try { tiles.current = layer.addTo(map); } catch (e) { console.warn('mapa:', e); }
  }, [ctx.map, style]);

  return <div ref={ref} className="map" />;
}

/** desenha uma camada enquanto o componente existir */
export function useLayer(draw, deps) {
  const { map } = useMap();
  useEffect(() => {
    if (!alive(map)) return;
    let g, cleanup;
    try {
      g = L.layerGroup().addTo(map);
      cleanup = draw(g, map);
    } catch (e) { console.error('camada do mapa:', e); }
    return () => { try { cleanup?.(); } catch { /* ok */ } try { g?.remove(); } catch { /* mapa já destruído */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, ...deps]);
}

export function fitTo(map, latlngs, opts = {}) {
  if (!alive(map) || !latlngs?.length) return;
  try {
    const b = L.latLngBounds(latlngs);
    if (b.isValid()) {
      const narrow = window.innerWidth <= 760;
      // no celular o painel cobre a parte de baixo do mapa: enquadra só na área visível
      const panel = narrow ? document.querySelector('.panel') : null;
      const bottom = panel && !document.querySelector('.app.running') ? panel.offsetHeight : 0;
      const top = narrow ? 30 : 60;
      map.fitBounds(b, { paddingTopLeft: [top, top], paddingBottomRight: [top, bottom + top], maxZoom: 17, animate: true, ...opts });
    }
  } catch { /* ok */ }
}

export const dot = (color, size = 14, extra = '') =>
  L.divIcon({ className: 'pin', html: `<span style="background:${color};width:${size}px;height:${size}px;${extra}"></span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

export const label = (text, cls = 'km-label') => L.divIcon({ className: cls, html: `<span>${text}</span>`, iconSize: null });

export const arrow = (deg, color) =>
  L.divIcon({ className: 'arrow', html: `<span style="transform:rotate(${deg}deg);color:${color}">➤</span>`, iconSize: [14, 14], iconAnchor: [7, 7] });

export { L, getPref };
