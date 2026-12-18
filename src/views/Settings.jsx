import { useRef, useState } from 'react';
import { useSync, signIn, signUp, signOut, resetPassword, pull, callFn } from '../lib/sync.js';
import { go } from '../lib/nav.js';
import { usePref, setPref, exportAll, importAll } from '../lib/store.js';
import * as store from '../lib/store.js';
import { DEFAULT_PACES, PACE_LABELS, DEFAULT_PLAN, WEEKDAYS, TYPES, TYPE_KEYS, catalogInfo, seedCatalog, KIND } from '../lib/routes.js';
import { parsePace } from '../lib/geo.js';
import { download, toast } from '../components/ui.jsx';
import { back } from '../lib/nav.js';
import { checkForUpdate } from '../lib/update.js';
import catalog from '../data/catalog.json';

export default function Settings() {
  return (
    <div className="panel-body">
      <div className="row between">
        <button className="btn ghost sm" onClick={back}>← Voltar</button>
        <b>Ajustes</b>
        <span />
      </div>
      <Account />
      <Strava />
      <Paces />
      <Plan />
      <MapStyle />
      <Backup />
      <About />
    </div>
  );
}

function Account() {
  const s = useSync();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn, ok) => {
    setBusy(true);
    try { const r = await fn(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); }
    catch (e) { toast(traduz(e.message), 'err'); }
    finally { setBusy(false); }
  };
  if (!s.configured) return <section className="card"><h4>Sincronização</h4><p className="small muted">Sem servidor configurado: as rotas ficam só neste aparelho.</p></section>;
  if (s.user) {
    return (
      <section className="card">
        <h4>Sincronização</h4>
        <p className="small">Conectado como <b>{s.user.email}</b>. Mesma conta do Organizador.</p>
        <p className="small muted">Status: {STATUS[s.status] || s.status}{s.last ? ` · última às ${s.last.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}{s.error ? ` · ${traduz(s.error)}` : ''}</p>
        <div className="row gap">
          <button className="btn" onClick={() => act(pull, 'Sincronizado')} disabled={busy}>Sincronizar agora</button>
          <button className="btn ghost" onClick={() => act(signOut, 'Saiu da conta')} disabled={busy}>Sair</button>
        </div>
      </section>
    );
  }
  return (
    <section className="card">
      <h4>Entrar para sincronizar PC ↔ celular</h4>
      <p className="small muted">Use a mesma conta do Organizador. Entre com ela no PC e no celular: toda rota criada num aparece no outro em segundos.</p>
      <form className="col gap" onSubmit={(e) => { e.preventDefault(); act(() => signIn(email, pw), 'Conectado!'); }}>
        <input className="input" type="email" autoComplete="email" placeholder="e-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="input" type="password" autoComplete="current-password" placeholder="senha" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={6} />
        <div className="row gap wrap">
          <button className="btn primary" disabled={busy}>Entrar</button>
          <button type="button" className="btn ghost" disabled={busy || !email || pw.length < 6} onClick={() => act(() => signUp(email, pw), (needs) => (needs ? 'Conta criada: confirme pelo link no seu e-mail.' : 'Conta criada!'))}>Criar conta</button>
          <button type="button" className="btn ghost" disabled={busy || !email} onClick={() => act(() => resetPassword(email), 'Enviamos um link para redefinir a senha.')}>Esqueci a senha</button>
        </div>
      </form>
    </section>
  );
}
const STATUS = { synced: 'sincronizado ✓', syncing: 'sincronizando…', offline: 'sem internet (salvo no aparelho)', error: 'erro — tentando de novo', local: 'só neste aparelho' };
const traduz = (m = '') => (/Invalid login/i.test(m) ? 'E-mail ou senha incorretos.' : /Email not confirmed/i.test(m) ? 'Confirme seu e-mail pelo link que enviamos.' : /Failed to fetch|NetworkError/i.test(m) ? 'Sem conexão com o servidor.' : m);

function Strava() {
  const s = useSync();
  const st = usePref('strava', null);
  const [busy, setBusy] = useState(false);
  if (!s.user) return null;
  const off = async () => {
    if (!confirm('Desconectar o Strava? As corridas que já estão no histórico continuam.')) return;
    setBusy(true);
    try { await callFn('/disconnect'); toast('Strava desconectado'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <section className="card">
      <h4>Relógio (Amazfit → Zepp → Strava)</h4>
      {st?.connected
        ? <><p className="small">Strava conectado{st.athlete ? ` (${st.athlete})` : ''}. Cada corrida do relógio entra sozinha no Histórico.</p>
            <div className="row gap"><button className="btn" onClick={() => go('/history')}>Abrir histórico</button><button className="btn ghost danger" disabled={busy} onClick={off}>Desconectar</button></div></>
        : <><p className="small muted">Conecte o Strava para o histórico automático das corridas do relógio.</p><button className="btn strava-btn" onClick={() => go('/history')}>Conectar</button></>}
      <p className="tiny muted">Para mandar uma rota ao relógio: abra a rota → GPX / Compartilhar → Zepp.</p>
    </section>
  );
}

function Paces() {
  const paces = usePref('paces', DEFAULT_PACES);
  const [draft, setDraft] = useState(null);
  const v = draft || { ...DEFAULT_PACES, ...paces };
  const saveP = () => {
    for (const [k, val] of Object.entries(v)) if (!parsePace(val)) return toast(`Ritmo "${PACE_LABELS[k]}" inválido. Use mm:ss, ex.: 5:20`, 'err');
    setPref('paces', v); setDraft(null); toast('Ritmos salvos');
  };
  return (
    <section className="card">
      <h4>Meus ritmos (min/km)</h4>
      <p className="small muted">Usados nos treinos sugeridos de cada rota e no tempo estimado.</p>
      <div className="grid2">
        {Object.keys(DEFAULT_PACES).map((k) => (
          <label key={k} className="field">{PACE_LABELS[k]}
            <input className="input" inputMode="numeric" value={v[k]} onChange={(e) => setDraft({ ...v, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      {draft && <button className="btn primary" onClick={saveP}>Salvar ritmos</button>}
    </section>
  );
}

function Plan() {
  const plan = usePref('plan', DEFAULT_PLAN);
  const p = { ...DEFAULT_PLAN, ...plan };
  return (
    <section className="card">
      <h4>Plano da semana</h4>
      <p className="small muted">Define o "treino do dia" na tela inicial, com as melhores rotas para ele.</p>
      <div className="grid2">
        {WEEKDAYS.map((d, i) => (
          <label key={i} className="field">{d}
            <select className="input" value={p[i] || ''} onChange={(e) => setPref('plan', { ...p, [i]: e.target.value })}>
              <option value="">Descanso</option>
              {TYPE_KEYS.map((t) => <option key={t} value={t}>{TYPES[t].emoji} {TYPES[t].label}</option>)}
            </select>
          </label>
        ))}
      </div>
    </section>
  );
}

function MapStyle() {
  const style = usePref('mapStyle', 'claro');
  return (
    <section className="card">
      <h4>Mapa</h4>
      <div className="seg">
        {[['claro', 'Padrão (melhor no sol)'], ['ciclovias', 'Ciclovias e trilhas'], ['escuro', 'Escuro']].map(([k, l]) => (
          <button key={k} className={`seg-btn ${style === k ? 'on' : ''}`} onClick={() => setPref('mapStyle', k)}>{l}</button>
        ))}
      </div>
    </section>
  );
}

function Backup() {
  const ref = useRef(null);
  const restore = () => {
    const ids = restoredIds();
    for (const id of ids) store.save(KIND, { ...catalogRoute(id), id, source: 'catalog' });
    toast(ids.length ? `${ids.length} sugestões restauradas` : 'Nenhuma sugestão apagada para restaurar');
  };
  return (
    <section className="card">
      <h4>Backup</h4>
      <div className="row gap wrap">
        <button className="btn" onClick={() => download(`onit-backup-${new Date().toISOString().slice(0, 10)}.json`, exportAll(), 'application/json')}>Baixar backup</button>
        <button className="btn ghost" onClick={() => ref.current?.click()}>Restaurar backup</button>
        <button className="btn ghost" onClick={restore}>Restaurar sugestões apagadas</button>
        <input ref={ref} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          try { toast(`${importAll(await f.text())} itens restaurados`); } catch (err) { toast(err.message, 'err'); }
          e.target.value = '';
        }} />
      </div>
    </section>
  );
}

const restoredIds = () => (catalog.routes || []).map((r) => r.id).filter((id) => { const raw = store.rawItem(id); return !raw || raw.deleted; });
const catalogRoute = (id) => (catalog.routes || []).find((r) => r.id === id);

function About() {
  const [msg, setMsg] = useState('');
  return (
    <section className="card">
      <h4>Sobre</h4>
      <p className="small muted">OnIt · versão {__BUILD__} · {catalogInfo.count} sugestões (catálogo {catalogInfo.version}). Mapas e caminhos © OpenStreetMap; altimetria SRTM/Open-Meteo.</p>
      <p className="small muted">O app se atualiza sozinho: quando há versão nova, ela é aplicada assim que você não estiver correndo nem editando.</p>
      <button className="btn ghost sm" onClick={async () => setMsg(await checkForUpdate())}>Procurar atualização</button>
      {msg && <span className="small"> {msg}</span>}
      <button className="btn ghost sm" onClick={() => { seedCatalog(); toast('Catálogo conferido'); }}>Conferir catálogo</button>
    </section>
  );
}
