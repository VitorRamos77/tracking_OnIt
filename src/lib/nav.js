// Navegação por hash (#/route/id): o botão "voltar" do celular funciona e nada depende do servidor.
import { useSyncExternalStore } from 'react';

const read = () => {
  const h = (location.hash || '#/').slice(1) || '/';
  const parts = h.split('?')[0].split('/').filter(Boolean);
  return { path: h, view: parts[0] || 'home', id: parts[1] ? decodeURIComponent(parts[1]) : null };
};
let cur = read();
const subs = new Set();
window.addEventListener('hashchange', () => { cur = read(); subs.forEach((f) => f()); });

export const useNav = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => cur);
export const go = (path) => { location.hash = '#' + path; };
export const replace = (path) => { history.replaceState(null, '', '#' + path); cur = read(); subs.forEach((f) => f()); };
export const back = () => { if (history.length > 1) history.back(); else go('/'); };
