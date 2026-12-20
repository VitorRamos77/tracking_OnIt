import { Component, useMemo, useState } from 'react';
import { TYPES, TYPE_KEYS, routePoints } from '../lib/routes.js';
import { fmtKm, decode } from '../lib/geo.js';
import { exportAll } from '../lib/store.js';
import { isNative, shareFile } from '../lib/native.js';

export function TypeChip({ t, small, active, onClick }) {
  const m = TYPES[t];
  if (!m) return null;
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`chip ${small ? 'sm' : ''} ${active ? 'on' : ''}`} style={{ '--c': m.color }} onClick={onClick}>
      <span aria-hidden>{m.emoji}</span> {m.label}
    </Tag>
  );
}

export function TypePicker({ value = [], onChange }) {
  const toggle = (t) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  return (
    <div className="chips">
      {TYPE_KEYS.map((t) => <TypeChip key={t} t={t} active={value.includes(t)} onClick={() => toggle(t)} />)}
    </div>
  );
}

export function ElevationChart({ elev, dist, height = 90, color = '#4da3ff' }) {
  const [hover, setHover] = useState(null);
  const data = useMemo(() => (Array.isArray(elev) ? elev.filter(Number.isFinite) : []), [elev]);
  if (data.length < 2) return <p className="muted small">Altimetria indisponível para esta rota.</p>;
  const W = 600, H = height, pad = 4;
  let min = Math.min(...data), max = Math.max(...data);
  if (max - min < 20) { const mid = (max + min) / 2; min = mid - 10; max = mid + 10; }
  const x = (i) => pad + (i / (data.length - 1)) * (W - 2 * pad);
  const y = (v) => H - pad - ((v - min) / (max - min)) * (H - 2 * pad - 14);
  const line = data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = `${line}L${x(data.length - 1)},${H}L${x(0)},${H}Z`;
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  };
  return (
    <div className="elev">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Perfil de altimetria">
        <defs>
          <linearGradient id="eg" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.45" />
            <stop offset="1" stopColor={color} stopOpacity="0.03" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#eg)" />
        <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="#fff" strokeOpacity="0.5" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="elev-legend small muted">
        {hover != null
          ? <span>{fmtKm((hover / (data.length - 1)) * dist)} · {Math.round(data[hover])} m</span>
          : <span>mín {Math.round(Math.min(...data))} m · máx {Math.round(Math.max(...data))} m</span>}
      </div>
    </div>
  );
}

export class ErrorBoundary extends Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err, info) { console.error('Erro na tela:', err, info); }
  render() {
    if (!this.state.err) return this.props.children;
    const backup = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }));
      a.download = `onit-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    };
    return (
      <div className="crash">
        <h3>Ops, esta tela travou</h3>
        <p className="muted small">Seus dados estão salvos. Tente voltar; se repetir, baixe um backup.</p>
        <code className="small">{String(this.state.err?.message || this.state.err).slice(0, 200)}</code>
        <div className="row">
          <button className="btn" onClick={() => { this.setState({ err: null }); location.hash = '#/'; }}>Voltar ao início</button>
          <button className="btn ghost" onClick={() => location.reload()}>Recarregar</button>
          <button className="btn ghost" onClick={backup}>Baixar backup</button>
        </div>
      </div>
    );
  }
}

export function download(name, text, type = 'application/octet-stream') {
  // no APK não há "baixar arquivo": abre o compartilhar do Android (salvar no Drive, mandar no Zap…)
  if (isNative()) { shareFile(name, text, type).catch(() => {}); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

let toastFn = () => {};
export const toast = (msg, kind = '') => toastFn(msg, kind);
export function Toasts() {
  const [list, setList] = useState([]);
  toastFn = (msg, kind) => {
    const id = Math.random();
    setList((l) => [...l.slice(-2), { id, msg, kind }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 3800);
  };
  return <div className="toasts">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}</div>;
}

// ---------- visuais ----------
const shapeCache = new Map();
function shapePath(key, getPts) {
  if (shapeCache.has(key)) return shapeCache.get(key);
  let d = '';
  try {
    const pts = getPts();
    if (pts.length > 1) {
      const k = Math.cos((pts[0][0] * Math.PI) / 180);
      const step = Math.max(1, Math.floor(pts.length / 90));
      const sel = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((p) => [p[1] * k, -p[0]]);
      const xs = sel.map((p) => p[0]), ys = sel.map((p) => p[1]);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
      const span = Math.max(w, h) || 1;
      const ox = ((span - w) / span) * 44, oy = ((span - h) / span) * 44; // centraliza
      d = sel.map(([x, y], i) => `${i ? 'L' : 'M'}${(6 + ox + ((x - x0) / span) * 88).toFixed(1)},${(6 + oy + ((y - y0) / span) * 88).toFixed(1)}`).join('');
    }
  } catch { d = ''; }
  if (shapeCache.size > 300) shapeCache.clear();
  shapeCache.set(key, d);
  return d;
}

/** miniatura do traçado (SVG leve, calculado uma vez por rota) */
export function RouteShape({ route, line, color = '#f97316', size = 52 }) {
  const key = line || route?.line || '';
  const d = shapePath(key, () => (line ? decode(line) : routePoints(route)));
  return (
    <svg className="shape" width={size} height={size} viewBox="0 0 100 100" aria-hidden style={{ '--c': color }}>
      {d && <path d={d} className="shape-glow" />}
      {d && <path d={d} className="shape-line" />}
    </svg>
  );
}

export function Logo({ size = 26 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo-mark">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fb923c" />
          <stop offset="1" stopColor="#f43f5e" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#lg)" />
      <path d="M8 23c3 0 4-3 6-7s4-7 8-7" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="8" cy="23" r="2.6" fill="#fff" />
      <circle cx="23" cy="9" r="2.6" fill="#0e1116" stroke="#fff" strokeWidth="1.8" />
    </svg>
  );
}
