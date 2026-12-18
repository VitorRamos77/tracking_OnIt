// Função do OnIt no Supabase: liga sua conta do Strava e guarda cada corrida no histórico.
//
// Rotas (todas em /functions/v1/onit-strava):
//   POST /start          (com login do app)  -> devolve o link de autorização do Strava
//   GET  /callback       (o Strava chama)    -> troca o código pelos tokens e volta para o app
//   GET  /webhook        (o Strava chama)    -> confirmação da inscrição do webhook
//   POST /webhook        (o Strava chama)    -> corrida nova/alterada/apagada
//   POST /sync           (com login do app)  -> importa as corridas dos últimos dias
//   POST /disconnect     (com login do app)  -> desliga o Strava
//   POST /setup-webhook  (x-setup-key)       -> inscreve o webhook (uma vez só)
//
// Segredos (supabase secrets set): STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_VERIFY_TOKEN, APP_URL
// O Supabase já fornece SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.
//
// Os tokens do Strava ficam na tabela `items` (kind 'onit-strava-token'), que o app não baixa.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const SB = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const FN_URL = `${env('SUPABASE_URL')}/functions/v1/onit-strava`;
const APP_URL = env('APP_URL') || 'https://vitorramos77.github.io/tracking_OnIt/';
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun', 'Walk', 'Hike']);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function userFrom(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data } = await SB.auth.getUser(jwt);
  return data.user ?? null;
}

// ---------- itens (mesma tabela do app) ----------
async function putItem(userId: string, id: string, kind: string, data: unknown, deleted = false) {
  const { error } = await SB.from('items').upsert({ id, user_id: userId, kind, data, deleted, updated_at: new Date().toISOString() });
  if (error) throw new Error('items: ' + error.message);
}
async function getToken(athleteId: number) {
  const { data } = await SB.from('items').select('id,user_id,data').eq('kind', 'onit-strava-token').eq('id', `strava-token-${athleteId}`).eq('deleted', false).maybeSingle();
  return data;
}
async function tokenForUser(userId: string) {
  const { data } = await SB.from('items').select('id,user_id,data').eq('kind', 'onit-strava-token').eq('user_id', userId).eq('deleted', false).limit(1);
  return data?.[0] ?? null;
}

async function stravaToken(body: Record<string, string>) {
  const r = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env('STRAVA_CLIENT_ID'), client_secret: env('STRAVA_CLIENT_SECRET'), ...body }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Strava token: ' + JSON.stringify(j).slice(0, 200));
  return j;
}

/** devolve um access token válido (renova se faltar < 5 min) */
async function accessToken(tok: { id: string; user_id: string; data: any }) {
  const d = tok.data;
  if (d.expires_at * 1000 > Date.now() + 5 * 60_000) return d.access_token as string;
  const j = await stravaToken({ grant_type: 'refresh_token', refresh_token: d.refresh_token });
  const nd = { ...d, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at };
  await putItem(tok.user_id, tok.id, 'onit-strava-token', nd);
  tok.data = nd;
  return nd.access_token as string;
}

async function api(token: string, path: string) {
  const r = await fetch('https://www.strava.com/api/v3' + path, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Strava ${path}: HTTP ${r.status}`);
  return r.json();
}

// ---------- corrida -> item 'onit-run' ----------
async function saveActivity(tok: { id: string; user_id: string; data: any }, activityId: number) {
  const token = await accessToken(tok);
  const a = await api(token, `/activities/${activityId}?include_all_efforts=false`);
  if (!a) return 'não encontrada';
  if (!RUN_TYPES.has(a.sport_type || a.type)) return 'ignorada (não é corrida)';
  // altitude e FC a cada ~ponto para gráficos (amostrado)
  let streams: Record<string, number[]> = {};
  try {
    const s = await api(token, `/activities/${activityId}/streams?keys=distance,altitude,heartrate,velocity_smooth&key_by_type=true&series_type=distance&resolution=low`);
    for (const k of ['distance', 'altitude', 'heartrate', 'velocity_smooth']) if (s?.[k]?.data) streams[k] = s[k].data.map((v: number) => Math.round(v * 10) / 10);
  } catch { streams = {}; }
  const data = {
    source: 'strava',
    strava_id: a.id,
    name: a.name,
    sport: a.sport_type || a.type,
    start: a.start_date,
    start_local: a.start_date_local,
    tz: a.timezone,
    dist: Math.round(a.distance),
    moving: a.moving_time,
    elapsed: a.elapsed_time,
    gain: Math.round(a.total_elevation_gain || 0),
    hr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    hr_max: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    cadence: a.average_cadence ? Math.round(a.average_cadence * 2) : null,
    calories: a.calories ? Math.round(a.calories) : null,
    device: a.device_name || null,
    line: a.map?.polyline || a.map?.summary_polyline || '',
    splits: (a.splits_metric || []).map((s: any) => ({ d: Math.round(s.distance), t: s.moving_time, hr: s.average_heartrate ? Math.round(s.average_heartrate) : null, z: Math.round(s.elevation_difference || 0) })),
    laps: (a.laps || []).map((l: any) => ({ d: Math.round(l.distance), t: l.moving_time, hr: l.average_heartrate ? Math.round(l.average_heartrate) : null })),
    streams,
  };
  // mantém o que você escolheu no app (rota e tipo) quando o Strava manda uma atualização
  const { data: old } = await SB.from('items').select('data').eq('id', `strava-${a.id}`).maybeSingle();
  const keep = old?.data ? { routeId: old.data.routeId, type: old.data.type } : {};
  await putItem(tok.user_id, `strava-${a.id}`, 'onit-run', { ...keep, ...data });
  return 'salva';
}

async function backfill(tok: any, days: number) {
  const token = await accessToken(tok);
  const after = Math.floor(Date.now() / 1000) - days * 86400;
  const list = (await api(token, `/athlete/activities?after=${after}&per_page=60`)) || [];
  const runs = list.filter((a: any) => RUN_TYPES.has(a.sport_type || a.type));
  // pula as que já existem
  const ids = runs.map((a: any) => `strava-${a.id}`);
  const { data: have } = await SB.from('items').select('id').in('id', ids.length ? ids : ['-']);
  const known = new Set((have || []).map((x: any) => x.id));
  let saved = 0;
  for (const a of runs) {
    if (known.has(`strava-${a.id}`)) continue;
    if (saved >= 25) break; // respeita o limite de chamadas do Strava; o resto vem no próximo "sincronizar"
    await saveActivity(tok, a.id);
    saved++;
  }
  return { found: runs.length, saved, pending: runs.length - known.size - saved };
}

// ---------- servidor ----------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/onit-strava/, '') || '/';
  try {
    // 1) início do OAuth
    if (path === '/start' && req.method === 'POST') {
      const user = await userFrom(req);
      if (!user) return json({ error: 'Entre na sua conta no app primeiro.' }, 401);
      const state = crypto.randomUUID();
      await putItem(user.id, `strava-state-${state}`, 'onit-strava-state', { created: Date.now() });
      const u = new URL('https://www.strava.com/oauth/authorize');
      u.search = new URLSearchParams({ client_id: env('STRAVA_CLIENT_ID'), redirect_uri: `${FN_URL}/callback`, response_type: 'code', approval_prompt: 'auto', scope: 'read,activity:read_all', state }).toString();
      return json({ url: u.toString() });
    }

    // 2) volta do Strava
    if (path === '/callback') {
      const back = (q: string) => Response.redirect(`${APP_URL}#/history?strava=${q}`, 302);
      const state = url.searchParams.get('state') || '';
      const code = url.searchParams.get('code');
      if (url.searchParams.get('error') || !code) return back('cancelado');
      const { data: st } = await SB.from('items').select('id,user_id,data').eq('id', `strava-state-${state}`).maybeSingle();
      if (!st || Date.now() - st.data.created > 15 * 60_000) return back('expirou');
      await SB.from('items').delete().eq('id', st.id);
      const scope = url.searchParams.get('scope') || '';
      if (!scope.includes('activity:read')) return back('sem-permissao');
      const j = await stravaToken({ grant_type: 'authorization_code', code });
      const athlete = j.athlete || {};
      const tokId = `strava-token-${athlete.id}`;
      await putItem(st.user_id, tokId, 'onit-strava-token', { athlete_id: athlete.id, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at, scope });
      await putItem(st.user_id, 'onit-pref-strava', 'onit-pref', { value: { connected: true, athlete: `${athlete.firstname || ''} ${athlete.lastname || ''}`.trim(), athlete_id: athlete.id, since: new Date().toISOString() } });
      // importa as últimas semanas logo de cara
      try { await backfill({ id: tokId, user_id: st.user_id, data: { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at } }, 30); } catch (e) { console.error('backfill', e); }
      return back('ok');
    }

    // 3) webhook: confirmação
    if (path === '/webhook' && req.method === 'GET') {
      if (url.searchParams.get('hub.verify_token') !== env('STRAVA_VERIFY_TOKEN')) return json({ error: 'token' }, 403);
      return json({ 'hub.challenge': url.searchParams.get('hub.challenge') });
    }

    // 4) webhook: eventos (o Strava espera resposta em até 2 s)
    if (path === '/webhook' && req.method === 'POST') {
      const ev = await req.json();
      const work = (async () => {
        const tok = await getToken(ev.owner_id);
        if (!tok) return;
        if (ev.object_type === 'athlete' && ev.updates?.authorized === 'false') {
          await putItem(tok.user_id, tok.id, 'onit-strava-token', {}, true);
          await putItem(tok.user_id, 'onit-pref-strava', 'onit-pref', { value: { connected: false } });
          return;
        }
        if (ev.object_type !== 'activity') return;
        if (ev.aspect_type === 'delete') await putItem(tok.user_id, `strava-${ev.object_id}`, 'onit-run', {}, true);
        else console.log(ev.object_id, await saveActivity(tok, ev.object_id));
      })().catch((e) => console.error('webhook', e));
      // deixa o trabalho terminar depois de responder
      // @ts-ignore EdgeRuntime existe no Supabase
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
      return json({ ok: true });
    }

    // 5) sincronizar à mão
    if (path === '/sync' && req.method === 'POST') {
      const user = await userFrom(req);
      if (!user) return json({ error: 'Entre na sua conta no app primeiro.' }, 401);
      const tok = await tokenForUser(user.id);
      if (!tok) return json({ error: 'Strava não conectado.' }, 400);
      const body = await req.json().catch(() => ({}));
      return json(await backfill(tok, Math.min(Number(body.days) || 30, 180)));
    }

    // 6) desligar
    if (path === '/disconnect' && req.method === 'POST') {
      const user = await userFrom(req);
      if (!user) return json({ error: 'login' }, 401);
      const tok = await tokenForUser(user.id);
      if (tok) {
        try { await fetch('https://www.strava.com/oauth/deauthorize', { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(tok)}` } }); } catch { /* já sem acesso */ }
        await putItem(user.id, tok.id, 'onit-strava-token', {}, true);
      }
      await putItem(user.id, 'onit-pref-strava', 'onit-pref', { value: { connected: false } });
      return json({ ok: true });
    }

    // 7) inscrever o webhook (uma vez)
    if (path === '/setup-webhook' && req.method === 'POST') {
      if (req.headers.get('x-setup-key') !== env('STRAVA_VERIFY_TOKEN')) return json({ error: 'chave' }, 403);
      const form = new FormData();
      form.set('client_id', env('STRAVA_CLIENT_ID'));
      form.set('client_secret', env('STRAVA_CLIENT_SECRET'));
      form.set('callback_url', `${FN_URL}/webhook`);
      form.set('verify_token', env('STRAVA_VERIFY_TOKEN'));
      const r = await fetch('https://www.strava.com/api/v3/push_subscriptions', { method: 'POST', body: form });
      const list = await (await fetch(`https://www.strava.com/api/v3/push_subscriptions?client_id=${env('STRAVA_CLIENT_ID')}&client_secret=${env('STRAVA_CLIENT_SECRET')}`)).json();
      return json({ status: r.status, created: await r.json().catch(() => null), subscriptions: list });
    }

    return json({ error: 'rota desconhecida', path }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
