// Gera src/data/catalog.json: rotas sugeridas com geometria real (OSM, roteamento a pé)
// e altimetria (Open-Meteo). Rode: npm run catalog
// Ritmos nos treinos usam marcadores trocados pelo app: {facil} {moderado} {limiar} {tiro} {forte}
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { routeFoot, elevationProfile } from '../src/lib/services.js';
import { simplify, round5, lengthOf, climb, encode } from '../src/lib/geo.js';

const OUT = new URL('../src/data/catalog.json', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Região: Asa Norte, Brasília (catálogo refeito em 2026-12-18; antes era Zona Sul do Rio).
// `geom`: traçado pronto em scripts/geom/<nome>.json (extraído do OSM onde o roteador a pé não passa, ex.: Eixão).
const OLHOS = [-15.7434, -47.8864]; // entrada do Parque Olhos d'Água (lado da 413/414 Norte)
const ICC = [[-15.76, -47.87], [-15.7631, -47.866], [-15.7663, -47.8685], [-15.7631, -47.8715], [-15.76, -47.87]];
const ROUTES = [
  {
    id: 'cat-bsb-olhos-dagua',
    name: "Coopevia do Parque Olhos d'Água",
    area: 'Asa Norte',
    types: ['regenerativo', 'fartlek', 'continua'],
    surface: 'Pista de cooper calçada (com trechos de deck de madeira), sombreada, quase plana',
    geom: 'coopevia',
    why: 'A volta de ≈2 km do parque mais perto de você: arborizado, fechado para carros e cheio de corredores. Perfeito para regenerativo e para fartlek por tempo dando várias voltas.',
    tips: 'Aberto em geral das 5h30 às 20h. Bebedouros e banheiros no parque. Nos trechos de deck de madeira, cuidado quando estiver molhado (dezembro é época de chuva à tarde).',
    workouts: [
      { type: 'regenerativo', title: 'Regenerativo 2–3 voltas', steps: ['2 a 3 voltas (4–6 km) bem leve, ≥ {facil}/km', 'Se não der para conversar, está rápido'] },
      { type: 'fartlek', title: 'Fartlek 1 volta forte / 1 leve', steps: ['Aquecer 1 volta a {facil}', '2× (1 volta a {limiar} · 1 volta trotando) — ≈10 km no total', 'Quando ficar fácil, faça 3×'] },
      { type: 'continua', title: 'Contínua 4 voltas', steps: ['4 voltas (≈8 km) a {facil}/km, última volta a {moderado}'] },
    ],
  },
  {
    id: 'cat-bsb-eixao-lazer',
    name: 'Eixão do Lazer: Asa Norte ↔ Rodoviária',
    area: 'Eixão Norte',
    types: ['longao', 'continua'],
    surface: 'Asfalto da via expressa, largo e com leve subida indo para o centro',
    geom: 'eixao-lazer',
    why: 'Aos domingos e feriados o Eixão fecha para carros: são ≈12 km de asfalto liso, sem sinal nem cruzamento, descendo por uma pista e voltando pela outra. O melhor longão de Brasília.',
    tips: 'SÓ domingos e feriados (≈6h às 18h). Nos outros dias é via expressa — não corra nela. Sem sombra: vá cedo, leve água/boné; o sol do cerrado é forte e o ar é seco.',
    workouts: [
      { type: 'longao', title: 'Longão do domingo', steps: ['Ida até a Rodoviária a {facil}/km', 'Volta pela outra pista no mesmo ritmo', 'Últimos 2 km a {moderado} se estiver bem'] },
      { type: 'continua', title: 'Contínua curta no Eixão', steps: ['Vire na altura da 110 Norte (≈4–5 km no total) a {facil}'] },
    ],
  },
  {
    id: 'cat-bsb-eixao-tiros',
    name: 'Tiros no Eixão Norte (reta de 2 km)',
    area: 'Eixão Norte',
    types: ['tiros', 'fartlek'],
    surface: 'Asfalto, reta longa e plana',
    geom: 'eixao-tiros-ida',
    outBack: true,
    why: 'Reta de ≈2 km sem curva nem cruzamento: dá para repetir tiros de 1 km sempre no mesmo trecho e comparar os tempos.',
    tips: 'Só domingos e feriados (Eixão do Lazer). Use as marcações de 200 m / 1 km do app; as passagens subterrâneas e as quadras também servem de referência — cada quadra tem ≈250 m.',
    workouts: [
      { type: 'tiros', title: 'Tiros 6×1 km', steps: ['Aquecer 2 km a {facil}', '6× 1 km a {tiro}/km · 2 min trote entre eles', 'Soltar 1–2 km'] },
      { type: 'tiros', title: 'Tiros de quadra 10×250 m', steps: ['Aquecer 2 km', '10× uma quadra (≈250 m) a {forte} · trote a quadra seguinte', 'Soltar 1 km'] },
      { type: 'fartlek', title: 'Fartlek de quadras', steps: ['Aquecer 1 km', 'Alterne: 2 quadras a {limiar} · 1 quadra leve, até a 110 e de volta'] },
    ],
  },
  {
    id: 'cat-bsb-pista-co-unb',
    name: 'Até a pista de atletismo do Centro Olímpico (UnB)',
    area: 'UnB',
    types: ['tiros'],
    surface: "Ciclovias das L1/L2/L3 Norte; no fim, pista de atletismo de 400 m",
    wp: [OLHOS, [-15.7615, -47.8605]],
    why: 'Durante a semana o melhor lugar para tiros é uma pista de 400 m: distância exata, piso próprio e sem trânsito. O trajeto pelas ciclovias (≈5 km) serve de aquecimento.',
    tips: 'O acesso à pista do CO/UnB pode exigir cadastro ou ter horário restrito — confirme na portaria antes. Se for de carro/bike, faça o aquecimento lá mesmo (2–3 voltas).',
    workouts: [
      { type: 'tiros', title: 'Tiros 8×400 m na pista', steps: ['Aquecer: este trajeto ou 2 km na pista a {facil}', '8× 400 m (1 volta) a {forte}/km · 200 m trotando', 'Soltar 1 km'] },
      { type: 'tiros', title: 'Tiros 5×800 m na pista', steps: ['Aquecer 2 km', '5× 800 m (2 voltas) a {tiro}/km · 2 min trote', 'Soltar 1 km'] },
    ],
  },
  {
    id: 'cat-bsb-minhocao',
    name: 'Volta do Minhocão (ICC/UnB)',
    area: 'UnB',
    types: ['fartlek', 'continua'],
    surface: 'Calçadas e vias internas do campus, plano',
    wp: ICC,
    why: 'Volta de ≈2,6 km ao redor do Instituto Central de Ciências, plana e com pouco carro: boa para fartlek por referência (blocos, pontos de ônibus) e contínuas dando voltas.',
    tips: 'Fim de semana e férias o campus fica vazio e tranquilo. À noite, prefira os trechos iluminados.',
    workouts: [
      { type: 'fartlek', title: 'Fartlek 2-1', steps: ['Aquecer 1 volta', '8× (2 min a {limiar} · 1 min trote)', 'Soltar 1 volta'] },
      { type: 'continua', title: 'Contínua 3 voltas', steps: ['3 voltas (≈8 km) a {facil}/km'] },
    ],
  },
  {
    id: 'cat-bsb-longao-unb',
    name: "Longão Olhos d'Água → UnB → Olhos d'Água",
    area: 'Asa Norte',
    types: ['longao', 'continua'],
    surface: 'Ciclovias das L1/L2/L3 Norte e campus da UnB, quase plano',
    wp: [OLHOS, ...ICC, OLHOS],
    why: 'Longão de ≈10 km para os dias de semana, sem depender do Eixão: vai pelas ciclovias até a UnB, dá a volta no Minhocão e volta.',
    tips: 'Cruzamentos da L2 e L3: use as faixas. Para chegar a 14–16 km, emende 2 voltas na Coopevia do Olhos d’Água no fim.',
    workouts: [
      { type: 'longao', title: 'Longão confortável', steps: ['Tudo a {facil}/km ou mais lento', 'Água a cada 30–40 min (ar seco)', 'Último km pode ser {moderado}'] },
    ],
  },
  {
    id: 'cat-bsb-subida-w3',
    name: 'Subida do Lago até a W5 Norte',
    area: 'Asa Norte',
    types: ['subida', 'continua'],
    surface: 'Calçadas e ciclovias, subida longa e suave',
    wp: [[-15.733, -47.893], [-15.7392, -47.899], [-15.747, -47.906]],
    autoUphill: true,
    why: 'Brasília é plana, mas a Asa Norte sobe do lado do Lago até a W3/W5: ≈5,5 km subindo sem parar (+65 m). Bom para treinar força e ritmo em subida longa.',
    tips: 'Cruzamentos do Eixinho, Eixão (use a passagem subterrânea) e W3. Volte descendo leve, ou de ônibus pela W3.',
    workouts: [
      { type: 'subida', title: 'Subida em ritmo', steps: ['Aquecer 10 min no plano', 'Subir tudo em esforço constante 6–7/10 (o ritmo cai um pouco, normal)', 'Voltar trotando'] },
      { type: 'subida', title: 'Subidas 6×2 min', steps: ['Aquecer 15 min', '6× 2 min subindo forte (esforço 8/10) · descer trotando', 'Soltar 10 min'] },
    ],
  },
  {
    id: 'cat-bsb-parque-cidade',
    name: 'Parque da Cidade (volta grande)',
    area: 'Parque da Cidade',
    types: ['longao', 'continua', 'tiros'],
    surface: 'Ciclovia/pista de cooper asfaltada, plana',
    geom: 'parque-cidade',
    closeLoop: true,
    why: 'O circuito clássico de Brasília: ≈10 km de volta, plano, com pista própria para corrida e muita gente correndo. Bom para longão e para tiros longos (1–2 km) com a marcação do app.',
    tips: 'Fica na Asa Sul (≈8 km daqui): vá de carro/ônibus. Estacionamentos e bebedouros ao longo da volta. Corra na pista de cooper, deixe a ciclovia para as bikes.',
    workouts: [
      { type: 'longao', title: 'Longão 1 volta e meia', steps: ['1 volta (≈10 km) a {facil}', 'Mais meia volta se o plano pedir 15 km'] },
      { type: 'tiros', title: 'Tiros 4×2 km', steps: ['Aquecer 2 km', '4× 2 km a {limiar}/km · 3 min trote', 'Soltar 1 km'] },
      { type: 'continua', title: 'Contínua 1 volta', steps: ['1 volta inteira a {facil}/km'] },
    ],
  },
];

const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { routes: [] };
old.routes = old.routes.filter((x) => ROUTES.some((r) => r.id === x.id));
const out = [];
for (const r of ROUTES) {
  process.stdout.write(`${r.id}… `);
  let pts = r.geom ? JSON.parse(readFileSync(new URL(`./geom/${r.geom}.json`, import.meta.url), 'utf8')) : await routeFoot(r.wp);
  if (pts && r.closeLoop) {
    const back = await routeFoot([pts[pts.length - 1], pts[0]]);
    pts = pts.concat((back || [pts[0]]).slice(1));
  }
  if (!pts) {
    const prev = old.routes.find((x) => x.id === r.id);
    if (prev) { console.log('falhou, mantendo versão anterior'); out.push(prev); continue; }
    console.log('falhou, usando linha reta'); pts = r.wp;
  }
  pts = round5(simplify(pts, 2.5));
  await sleep(800);
  let elev = await elevationProfile(pts, 80);
  if (r.autoUphill && elev && elev[0] > elev[elev.length - 1]) { pts.reverse(); elev = elev.reverse(); }
  if (r.outBack) {
    pts = pts.concat(pts.slice(0, -1).reverse());
    if (elev) elev = elev.concat(elev.slice(0, -1).reverse()).filter((_, i, a) => i % 2 === 0 || i === a.length - 1);
  }
  const dist = Math.round(lengthOf(pts));
  const c = climb(elev);
  console.log(`${(dist / 1000).toFixed(2)} km, +${c.gain} m, ${pts.length} pts`);
  const { wp, autoUphill, geom, closeLoop, ...meta } = r;
  out.push({ ...meta, outBack: !!r.outBack, line: encode(pts), dist, gain: c.gain, elev: elev || [] });
  await sleep(800);
}
// a versão muda a cada geração: faz os aparelhos atualizarem as sugestões que você não editou
writeFileSync(OUT, JSON.stringify({ version: new Date().toISOString().slice(0, 16), generated: new Date().toISOString(), routes: out }, null, 1));
console.log('ok →', OUT.pathname);
