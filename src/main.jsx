import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';
import { init } from './lib/sync.js';
import { seedCatalog } from './lib/routes.js';
import { initUpdates } from './lib/update.js';
import { initIntervals } from './lib/intervals.js';
import { ErrorBoundary } from './components/ui.jsx';

try { seedCatalog(); } catch (e) { console.error('catálogo:', e); }
try { init(); } catch (e) { console.error('sync:', e); }
initUpdates();
try { initIntervals(); } catch (e) { console.error('intervals:', e); }

// pede ao navegador para não apagar os dados do app quando faltar espaço
navigator.storage?.persist?.().catch(() => {});

window.addEventListener('unhandledrejection', (e) => console.warn('promessa sem tratamento:', e.reason));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
