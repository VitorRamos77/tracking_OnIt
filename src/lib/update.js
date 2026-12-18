// Atualização automática do app (PWA). A versão nova é baixada em segundo plano e aplicada
// quando o app vai para segundo plano ou quando você volta à tela inicial — nunca no meio
// de uma corrida ou de uma edição.
import { isBusy, onBusyChange } from './busy.js';

let updateSW = null;
let waiting = false;
let reg = null;

function apply() {
  if (!waiting || !updateSW || isBusy()) return;
  waiting = false;
  updateSW(true);
}

export async function initUpdates() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD || !location.protocol.startsWith('http')) return;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        waiting = true;
        if (document.hidden || !isBusy()) apply();
      },
      onRegisteredSW(_url, r) {
        reg = r;
        // procura versão nova a cada 20 min e sempre que o app volta para a frente
        setInterval(() => r?.update().catch(() => {}), 20 * 60_000);
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) apply(); else reg?.update().catch(() => {});
    });
    onBusyChange((busy) => { if (!busy) apply(); });
  } catch (e) {
    console.warn('pwa:', e);
  }
}

export async function checkForUpdate() {
  if (!reg) return 'Atualização automática só funciona no app publicado.';
  try {
    await reg.update();
    if (reg.installing || reg.waiting) { waiting = true; apply(); return 'Versão nova encontrada, aplicando…'; }
    return 'Você já está na versão mais nova.';
  } catch {
    return 'Sem conexão para verificar agora.';
  }
}
