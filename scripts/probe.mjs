// node scripts/probe.mjs '{"nome":[[lat,lng],...]}' -> distância, ruas, altimetria
import { routeFoot, elevationProfile } from '../src/lib/services.js';
import { lengthOf, climb } from '../src/lib/geo.js';
const all = JSON.parse(process.argv[2]);
for (const [k, wp] of Object.entries(all)) {
  const url = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + wp.map(([a, b]) => `${b},${a}`).join(';') + '?overview=false&steps=true';
  const r = await (await fetch(url)).json();
  const names = [...new Set(r.routes[0].legs.flatMap((l) => l.steps.map((s) => s.name)).filter(Boolean))].slice(0, 8).join(', ');
  const p = await routeFoot(wp);
  const e = p ? await elevationProfile(p, 30) : null;
  console.log(k, Math.round(r.routes[0].distance), 'm |', names, '| snap', r.waypoints.map((w) => Math.round(w.distance)).join('/'), '| elev', e ? `${Math.round(e[0])}→${Math.round(e[e.length - 1])} ${JSON.stringify(climb(e))}` : '-');
  await new Promise((s) => setTimeout(s, 1500));
}
