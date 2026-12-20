// Localização: uma leitura (para "perto de mim") ou acompanhamento contínuo (modo corrida).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { isNative, nativeKeepAwake } from './native.js';

let here = null; // { pos:[lat,lng], acc, at }
const subs = new Set();
const emit = () => subs.forEach((f) => f());
try { here = JSON.parse(sessionStorage.getItem('onit.here')); } catch { /* ok */ }

export const useHere = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => here);
export const getHere = () => here;

function setHere(p) {
  here = { pos: [p.coords.latitude, p.coords.longitude], acc: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, at: Date.now() };
  try { sessionStorage.setItem('onit.here', JSON.stringify(here)); } catch { /* ok */ }
  emit();
}

const ERR = { 1: 'Permissão de localização negada. Libere nas configurações do navegador.', 2: 'Não consegui achar sua posição (GPS sem sinal).', 3: 'O GPS demorou demais para responder.' };

export function locateOnce({ timeout = 12000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Este navegador não tem localização.'));
    if (here && Date.now() - here.at < 60_000) return resolve(here);
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere(p); resolve(here); },
      (e) => reject(new Error(ERR[e.code] || e.message)),
      { enableHighAccuracy: true, timeout, maximumAge: 30_000 },
    );
  });
}

/** acompanha a posição enquanto `active`; devolve { here, error } */
export function useWatch(active) {
  const pos = useHere();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!active || !('geolocation' in navigator)) { if (active) setError('Este navegador não tem localização.'); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => { setError(''); setHere(p); },
      (e) => setError(ERR[e.code] || e.message),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);
  return { here: pos, error };
}

/** mantém a tela acesa (modo corrida); volta a pedir quando o app reaparece */
export function useWakeLock(active) {
  useEffect(() => {
    if (active && isNative()) { nativeKeepAwake(true); return () => { nativeKeepAwake(false); }; }
    if (!active || !('wakeLock' in navigator)) return;
    let lock = null, dead = false;
    const req = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch { /* sem suporte/negado */ } };
    const onVis = () => { if (!document.hidden && !dead) req(); };
    req();
    document.addEventListener('visibilitychange', onVis);
    return () => { dead = true; document.removeEventListener('visibilitychange', onVis); lock?.release?.().catch(() => {}); };
  }, [active]);
}
