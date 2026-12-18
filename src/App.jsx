import { useEffect, useState } from 'react';
import { MapProvider, MapView } from './components/MapView.jsx';
import { ErrorBoundary, Toasts } from './components/ui.jsx';
import { useNav, go } from './lib/nav.js';
import { useSync } from './lib/sync.js';
import { usePref } from './lib/store.js';
import Home from './views/Home.jsx';
import RouteDetail from './views/RouteDetail.jsx';
import Editor from './views/Editor.jsx';
import Run from './views/Run.jsx';
import Discover from './views/Discover.jsx';
import Settings from './views/Settings.jsx';
import History from './views/History.jsx';
import RunLog from './views/RunLog.jsx';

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
            <button className="brand" onClick={() => go('/')}><span className="logo">◆</span> OnIt <small>rotas</small></button>
            <div className="row gap">
              <button className={`btn sm ${nav.view === 'history' || nav.view === 'log' ? 'primary' : 'ghost'}`} onClick={() => go('/history')}>Histórico</button>
              <button className={`sync ${cls}`} onClick={() => go('/settings')} title={sync.error || ''}><i />{txt}</button>
              <button className="btn icon ghost" title="Ajustes" onClick={() => go('/settings')}>⚙︎</button>
            </div>
          </header>
        )}
        <main className="main">
          <section className="map-wrap"><MapView style={mapStyle} /></section>
          <aside className={`panel ${running ? 'hud' : ''}`}>
            {!running && (
              <button className="grabber" aria-label="Expandir/recolher painel" onClick={() => setSheet((s) => (s === 'half' ? 'full' : s === 'full' ? 'min' : 'half'))}><span /></button>
            )}
            <ErrorBoundary key={nav.path}>{view}</ErrorBoundary>
          </aside>
        </main>
        <Toasts />
      </div>
    </MapProvider>
  );
}
