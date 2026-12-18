// Gera src/data/catalog.json: rotas sugeridas com geometria real (OSM, roteamento a pé)
// e altimetria (Open-Meteo). Rode: npm run catalog
// Ritmos nos treinos usam marcadores trocados pelo app: {facil} {moderado} {limiar} {tiro} {forte}
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { routeFoot, elevationProfile } from '../src/lib/services.js';
import { simplify, round5, lengthOf, climb, encode } from '../src/lib/geo.js';

const OUT = new URL('../src/data/catalog.json', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ROUTES = [
  {
    id: 'cat-lagoa',
    name: 'Volta da Lagoa',
    area: 'Lagoa',
    types: ['continua', 'fartlek', 'longao'],
    surface: 'Ciclovia/pista de corrida plana, piso liso',
    wp: [[-22.98025, -43.21388], [-22.98045, -43.20718], [-22.97871, -43.20107], [-22.97558, -43.2003], [-22.96706, -43.2037], [-22.96299, -43.20494], [-22.96291, -43.21115], [-22.96775, -43.21732], [-22.97128, -43.21599], [-22.98025, -43.21388]],
    why: 'Volta fechada de ~7,5 km, praticamente plana e sem cruzamentos. Ritmo constante sem parar em sinal — o lugar ideal para corrida contínua e para fartlek por tempo.',
    tips: 'Corra no sentido anti-horário para cruzar menos com ciclistas na pista. Bebedouros e quiosques ao longo da volta. Cedo (antes das 8h) ou à noite é mais fresco.',
    workouts: [
      { type: 'continua', title: 'Contínua 1 volta', steps: ['1 volta inteira (7,5 km) a {facil}/km', 'Últimos 1 km a {moderado}/km se estiver bem'] },
      { type: 'fartlek', title: 'Fartlek 1-2-3', steps: ['Aquecer 10 min a {facil}', '3× (1 min forte {tiro} · 1 min leve · 2 min {limiar} · 1 min leve · 3 min {moderado} · 2 min leve)', 'Soltar até completar a volta'] },
      { type: 'longao', title: 'Longão 2 voltas', steps: ['2 voltas (15 km) a {facil}/km', 'Hidratar entre as voltas no ponto de partida'] },
    ],
  },
  {
    id: 'cat-claudio-coutinho',
    name: 'Pista Cláudio Coutinho',
    area: 'Urca',
    types: ['regenerativo', 'continua', 'fartlek'],
    surface: 'Caminho calçado à beira-mar, sombreado, com leves ondulações',
    wp: [[-22.95399, -43.16393], [-22.95118, -43.15259]],
    outBack: true,
    why: 'Saindo da Praia Vermelha, colado no IME. Pista fechada para carros, sombreada e com vista para o mar: ótima para regenerativo e para soltar as pernas depois de treino forte.',
    tips: 'Aberta normalmente das 6h às 18h. Pode encher no fim de semana à tarde. Cuidado com o piso úmido perto das pedras.',
    workouts: [
      { type: 'regenerativo', title: 'Regenerativo', steps: ['2 idas e voltas (≈5 km) bem leve, ≥ {facil}/km', 'Conversando: se não der para falar, está rápido'] },
      { type: 'fartlek', title: 'Fartlek de árvores', steps: ['Aquecer 1 ida e volta', 'Na 2ª ida: acelere até a próxima curva/árvore grande, solte até a seguinte (≈ 8–10 vezes)', 'Volta leve'] },
    ],
  },
  {
    id: 'cat-aterro',
    name: 'Aterro: Marina da Glória ↔ Botafogo',
    area: 'Flamengo',
    types: ['tiros', 'continua', 'fartlek'],
    surface: 'Pista de corrida/ciclovia plana, retas longas',
    wp: [[-22.9205, -43.17], [-22.939, -43.171]],
    outBack: true,
    why: 'Retas longas e planas, larguíssimas e sem carro. Para tiros de 1 km é o melhor lugar da Zona Sul: dá para manter o ritmo sem curvas fechadas.',
    tips: 'Use os marcadores de 200 m / 1 km do app para saber onde começar e terminar cada tiro. Movimentado à noite e fim de semana (o Aterro fecha para carros aos domingos).',
    workouts: [
      { type: 'tiros', title: 'Tiros 6×1 km', steps: ['Aquecer 2 km a {facil}', '6× 1 km a {tiro}/km · 2 min trote entre eles', 'Soltar 1–2 km'] },
      { type: 'tiros', title: 'Pirâmide 400-800-1200-800-400', steps: ['Aquecer 2 km', '400 m {forte} · 800 m {tiro} · 1200 m {limiar} · 800 m {tiro} · 400 m {forte}', 'Recuperação: metade da distância trotando', 'Soltar 1 km'] },
      { type: 'continua', title: 'Contínua ida e volta', steps: ['Ida e volta (≈5 km) a {facil}', 'Opcional: 2 ida-e-voltas para 10 km'] },
    ],
  },
  {
    id: 'cat-botafogo-reta',
    name: 'Reta da Enseada de Botafogo',
    area: 'Botafogo',
    types: ['tiros'],
    surface: 'Calçadão/ciclovia plana em frente à praia',
    wp: [[-22.944, -43.18], [-22.9475, -43.181], [-22.9495, -43.1822]],
    outBack: true,
    why: 'Reta de quase 1 km bem perto da Urca, com o Pão de Açúcar de frente. Serve para tiros de 400–800 m sem precisar ir até o Aterro.',
    tips: 'Tiros de ida e volta: corra a reta num sentido, trote de volta como recuperação.',
    workouts: [
      { type: 'tiros', title: 'Tiros 8×400 m', steps: ['Aquecer: corra da Urca até aqui (≈2 km) a {facil}', '8× 400 m a {forte}/km · recuperação 200 m trotando', 'Volta leve para casa'] },
      { type: 'tiros', title: 'Tiros 5×800 m', steps: ['Aquecer 2 km', '5× 800 m a {tiro}/km · 2 min trote', 'Soltar 1 km'] },
    ],
  },
  {
    id: 'cat-copacabana',
    name: 'Orla de Copacabana (Leme ↔ Forte)',
    area: 'Copacabana',
    types: ['continua', 'longao', 'fartlek'],
    surface: 'Ciclovia/calçadão plano à beira-mar',
    wp: [[-22.964, -43.1695], [-22.979, -43.189], [-22.98645, -43.1892]],
    outBack: true,
    why: '≈3,6 km de orla plana, que dá ≈7 km na ida e volta. Os postos de salva-vidas servem de marcação natural para fartlek.',
    tips: 'Corra na pista de corrida do lado da areia, não no calçadão de pedra portuguesa (escorrega e tem gente). Sol forte depois das 9h — sem sombra.',
    workouts: [
      { type: 'continua', title: 'Contínua ida e volta', steps: ['Leme → Forte → Leme (≈7 km) a {facil}/km'] },
      { type: 'fartlek', title: 'Fartlek de postos', steps: ['Aquecer até o Posto 2', 'Forte de um posto ao próximo ({limiar}), leve até o seguinte — alternando até o Forte', 'Volta toda leve'] },
    ],
  },
  {
    id: 'cat-ipanema-leblon',
    name: 'Orla Ipanema–Leblon',
    area: 'Ipanema',
    types: ['fartlek', 'continua', 'tiros'],
    surface: 'Ciclovia/calçadão plano',
    wp: [[-22.98645, -43.1892], [-22.9864, -43.2], [-22.987, -43.214], [-22.9875, -43.2235]],
    outBack: true,
    why: 'Do Arpoador ao fim do Leblon (≈3,6 km), plana e reta. Dá para combinar com a Lagoa pelo Jardim de Alah para um longão.',
    tips: 'Vento de frente costuma bater na volta (de oeste para leste) à tarde: guarde energia.',
    workouts: [
      { type: 'fartlek', title: 'Fartlek 10×1 min', steps: ['Aquecer 10 min', '10× (1 min a {tiro} · 1 min trote)', 'Soltar até o Arpoador'] },
      { type: 'tiros', title: 'Tiros 4×1,5 km', steps: ['Aquecer 2 km', '4× 1,5 km a {limiar}/km · 3 min trote', 'Soltar 1 km'] },
    ],
  },
  {
    id: 'cat-urca-botafogo',
    name: 'Circuito Urca–Botafogo',
    area: 'Urca',
    types: ['continua', 'fartlek'],
    surface: 'Calçadas e calçadão, plano com pequenas ondulações',
    wp: [[-22.9548, -43.1655], [-22.9525, -43.174], [-22.947, -43.181], [-22.9495, -43.1675], [-22.9485, -43.1638], [-22.9548, -43.1655]],
    why: 'Sai e volta na Praia Vermelha passando pela enseada de Botafogo e pela Mureta da Urca. Bom para contínua curta em dia corrido.',
    tips: 'Atenção nas travessias da Av. Pasteur e da Av. Portugal.',
    workouts: [
      { type: 'continua', title: 'Contínua curta', steps: ['1 volta a {facil}/km', 'Se quiser mais: emende 1 ida e volta na Cláudio Coutinho'] },
      { type: 'fartlek', title: 'Fartlek progressivo', steps: ['1º terço {facil}', '2º terço {moderado}', 'Último terço {limiar}'] },
    ],
  },
  {
    id: 'cat-morro-urca',
    name: 'Trilha do Morro da Urca',
    area: 'Urca',
    types: ['subida'],
    surface: 'Trilha de terra e pedra, íngreme (≈200 m de subida)',
    wp: [[-22.95399, -43.16393], [-22.95082, -43.16399]],
    autoUphill: true,
    outBack: true,
    why: 'A subida mais perto do IME: sai da Pista Cláudio Coutinho e sobe até o Morro da Urca. Treino de força que protege de lesão e deixa a corrida no plano mais fácil.',
    tips: 'Trilha: tênis com boa aderência, não vá depois de chuva. Desça caminhando nos trechos de pedra. Horário da Pista Cláudio Coutinho (≈6h–18h).',
    workouts: [
      { type: 'subida', title: 'Subidas curtas 8×', steps: ['Aquecer 1 ida e volta na Cláudio Coutinho', '8× 60–90 s subindo a trilha forte (esforço 8/10) · descer caminhando/trotando', 'Soltar 10 min no plano'] },
      { type: 'subida', title: 'Subida até o topo', steps: ['Aquecer 15 min', 'Subir até o Morro da Urca em esforço constante (7/10)', 'Descer com calma e soltar 10 min'] },
    ],
  },
  {
    id: 'cat-vista-chinesa',
    name: 'Subida da Vista Chinesa',
    area: 'Jardim Botânico',
    types: ['subida', 'longao'],
    surface: 'Asfalto na floresta, subida longa e constante',
    wp: [[-22.9674, -43.2368], [-22.9665, -43.2445], [-22.9726, -43.2486]],
    autoUphill: true,
    outBack: true,
    why: 'Subida longa e sombreada pela Floresta da Tijuca até o mirante. Treino de força e de mente para a meia maratona: se sobe isso, a prova fica fácil.',
    tips: 'Leve água: não tem ponto de apoio no meio. Fim de semana fechada para carros em alguns horários. Na descida, passos curtos para poupar os joelhos.',
    workouts: [
      { type: 'subida', title: 'Subida contínua', steps: ['Aquecer 2 km no plano (Jardim Botânico)', 'Subir até a Vista Chinesa em esforço constante (não olhe o ritmo, olhe o esforço 6–7/10)', 'Descer leve'] },
    ],
  },
  {
    id: 'cat-longao-zona-sul',
    name: 'Longão Zona Sul (Urca → Lagoa → Urca)',
    area: 'Urca',
    types: ['longao'],
    surface: 'Orla, ciclovias e calçadas, quase todo plano',
    wp: [[-22.9548, -43.1655], [-22.947, -43.181], [-22.964, -43.1695], [-22.98645, -43.1892], [-22.9864, -43.2], [-22.98025, -43.21388], [-22.96291, -43.21115], [-22.96299, -43.20494], [-22.9525, -43.174], [-22.9548, -43.1655]],
    why: 'Volta grande saindo da Praia Vermelha: Botafogo, Copacabana, Ipanema, Lagoa e volta pelo Humaitá. Distância de longão para quem prepara meia maratona.',
    tips: 'Passa pelo Túnel Novo (calçada protegida). Planeje água: quiosques na orla e na Lagoa. Para encurtar, volte da Lagoa de ônibus/metrô.',
    workouts: [
      { type: 'longao', title: 'Longão confortável', steps: ['Tudo a {facil}/km ou mais lento', 'Gel/água a cada 40–45 min', 'Último km pode ser {moderado}'] },
    ],
  },
  {
    id: 'cat-aterro-longo',
    name: 'Urca → Aterro → Marina (ida e volta)',
    area: 'Urca',
    types: ['longao', 'continua'],
    surface: 'Calçadão e pistas do Aterro, plano',
    wp: [[-22.9548, -43.1655], [-22.9525, -43.174], [-22.944, -43.18], [-22.939, -43.171], [-22.9205, -43.17]],
    outBack: true,
    why: 'Longão 100% plano e com retas: bom para treinar o ritmo de prova da meia.',
    tips: 'Na volta, a reta de Botafogo é o último esforço — dá para fechar progressivo.',
    workouts: [
      { type: 'longao', title: 'Longão com final no ritmo de prova', steps: ['Ida inteira a {facil}', 'Volta: últimos 3 km a {moderado}'] },
    ],
  },
];

const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { routes: [] };
const out = [];
for (const r of ROUTES) {
  process.stdout.write(`${r.id}… `);
  let pts = await routeFoot(r.wp);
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
  const { wp, autoUphill, ...meta } = r;
  out.push({ ...meta, outBack: !!r.outBack, line: encode(pts), dist, gain: c.gain, elev: elev || [] });
  await sleep(800);
}
writeFileSync(OUT, JSON.stringify({ version: new Date().toISOString().slice(0, 10), generated: new Date().toISOString(), routes: out }, null, 1));
console.log('ok →', OUT.pathname);
