import { lazy, Suspense, useEffect, useState } from 'react';
import { MapProvider, MapView } from './components/MapView.jsx';
import { ErrorBoundary, Toasts, Logo } from './components/ui.jsx';
import { useNav, go } from './lib/nav.js';
import { useSync } from './lib/sync.js';
import { usePref } from './lib/store.js';
import Home from './views/Home.jsx';
import RouteDetail from './views/RouteDetail.jsx';
// telas menos usadas carregam sob demanda (abertura mais rápida, principalmente no celular)
const load = {
  Editor: () => import('./views/Editor.jsx'),
  Run: () => import('./views/Run.jsx'),
  Discover: () => import('./views/Discover.jsx'),
  Settings: () => import('./views/Settings.jsx'),
  History: () => import('./views/History.jsx'),
  RunLog: () => import('./views/RunLog.jsx'),
};
const Editor = lazy(load.Editor);
const Run = lazy(load.Run);
const Discover = lazy(load.Discover);
const Settings = lazy(load.Settings);
const History = lazy(load.History);
const RunLog = lazy(load.RunLog);
// depois que a tela inicial aparece, baixa o resto com calma (trocar de tela fica instantâneo)
const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
idle(() => Object.values(load).forEach((f) => f().catch(() => {})));

const SYNC = {
  synced: ['ok', 'Sincronizado'],
  syncing: ['busy', 'Sincronizando…'],
  offline: ['off', 'Offline'],
  error: ['err', 'Erro de sync'],
  local: ['off', 'Só neste aparelho'],
};

export default function App() {
  const nav = useNav();
  const sync = useSync();
  const mapStyle = usePref('mapStyle', 'claro');
  const [sheet, setSheet] = useState('half'); // celular: 'half' | 'full' | 'min'
  const running = nav.view === 'run';
  useEffect(() => { if (nav.view !== 'home') setSheet((s) => (s === 'min' ? 'half' : s)); }, [nav.view]);

  const [cls, txt] = !sync.user && sync.configured && sync.ready ? ['warn', 'Entrar p/ sincronizar'] : SYNC[sync.status] || SYNC.local;
  let view;
  switch (nav.view) {
    case 'route': view = <RouteDetail id={nav.id} />; break;
    case 'edit': view = <Editor key={nav.id} id={nav.id} />; break;
    case 'run': view = <Run id={nav.id} />; break;
    case 'discover': view = <Discover />; break;
    case 'settings': view = <Settings />; break;
    case 'history': view = <History />; break;
    case 'log': view = <RunLog id={nav.id} />; break;
    default: view = <Home />;
  }

  return (
    <MapProvider>
      <div className={`app ${running ? 'running' : ''} sheet-${sheet}`}>
        {!running && (
          <header className="top">
            <button className="brand" onClick={() => go('/')}><Logo /> OnIt <small>rotas</small></button>
            <nav className="row gap top-nav">
              <button className={`nav-btn ${nav.view === 'home' || nav.view === 'route' ? 'on' : ''}`} onClick={() => go('/')}><span aria-hidden>🗺️</span><b>Rotas</b></button>
              <button className={`nav-btn ${nav.view === 'history' || nav.view === 'log' ? 'on' : ''}`} onClick={() => go('/history')}><span aria-hidden>📈</span><b>Histórico</b></button>
              <button className={`sync ${cls}`} onClick={() => go('/settings')} title={sync.error || txt} aria-label={txt}><i /><b>{txt}</b></button>
              <button className={`nav-btn icon ${nav.view === 'settings' ? 'on' : ''}`} title="Ajustes" aria-label="Ajustes" onClick={() => go('/settings')}>⚙︎</button>
            </nav>
          </header>
        )}
        <main className="main">
          <section className="map-wrap"><MapView style={mapStyle} /></section>
          <aside className={`panel ${running ? 'hud' : ''}`}>
            {!running && (
              <button className="grabber" aria-label="Expandir/recolher painel" onClick={() => setSheet((s) => (s === 'half' ? 'full' : s === 'full' ? 'min' : 'half'))}><span /></button>
            )}
            <ErrorBoundary key={nav.path}><Suspense fallback={<div className="panel-body"><div className="skeleton" /><div className="skeleton short" /></div>}>{view}</Suspense></ErrorBoundary>
          </aside>
        </main>
        <Toasts />
      </div>
    </MapProvider>
  );
}
