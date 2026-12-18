// Desenho de rotas no Leaflet (linha, início/fim, setas de sentido e marcações de distância).
import { L, dot, label, arrow } from './MapView.jsx';
import { markers, pointAt, cumulative, bearing, isLoop } from '../lib/geo.js';
import { TYPES } from '../lib/routes.js';

export const colorOf = (r) => TYPES[r?.types?.[0]]?.color || '#9aa4b2';

export function drawRoute(g, pts, color, { weight = 5, step = 0, arrows = true, ends = true, onClick, tooltip, faded = false, half = false } = {}) {
  if (!pts || pts.length < 2) return null;
  const casing = L.polyline(pts, { color: '#0b0d12', weight: weight + 3, opacity: faded ? 0.25 : 0.55, interactive: false }).addTo(g);
  const line = L.polyline(pts, { color, weight, opacity: faded ? 0.55 : 0.95, lineJoin: 'round', bubblingMouseEvents: false }).addTo(g);
  if (onClick) { line.on('click', onClick); casing.on('click', onClick); }
  if (tooltip) line.bindTooltip(tooltip, { sticky: true, direction: 'top', className: 'tip' });
  // ida e volta: o caminho de volta é o mesmo, então setas/marcações só na ida
  const mp = half ? pts.slice(0, Math.floor(pts.length / 2) + 1) : pts;
  const cum = cumulative(mp);
  const total = cum[cum.length - 1];
  if (arrows && total > 300) {
    const every = Math.max(250, total / 14);
    for (let d = every / 2; d < total; d += every) {
      const a = pointAt(mp, d - 5, cum), b = pointAt(mp, d + 5, cum);
      L.marker(pointAt(mp, d, cum), { icon: arrow(bearing(a, b) - 90, color), interactive: false, keyboard: false }).addTo(g);
    }
  }
  if (step > 0) {
    for (const m of markers(mp, step)) {
      const t = step >= 1000 ? `${Math.round(m.dist / 1000)}` : m.dist >= 1000 ? `${(m.dist / 1000).toFixed(1).replace('.', ',')}` : `${m.dist}`;
      L.marker(m.at, { icon: label(t), interactive: false, keyboard: false }).addTo(g);
    }
  }
  if (ends) {
    if (half) {
      L.marker(mp[mp.length - 1], { icon: dot('#f59e0b', 14, 'border:3px solid #fff'), title: 'Retorno' }).addTo(g);
      L.marker(pts[0], { icon: dot('#22c55e', 18, 'border:3px solid #fff'), title: 'Início/fim' }).addTo(g);
    } else if (isLoop(pts)) {
      L.marker(pts[0], { icon: dot('#22c55e', 18, 'border:3px solid #fff'), title: 'Início/fim' }).addTo(g);
    } else {
      L.marker(pts[pts.length - 1], { icon: dot('#ef4444', 14, 'border:3px solid #fff'), title: 'Fim' }).addTo(g);
      L.marker(pts[0], { icon: dot('#22c55e', 18, 'border:3px solid #fff'), title: 'Início' }).addTo(g);
    }
  }
  return line;
}
