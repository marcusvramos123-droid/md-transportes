// Camada de produção da MD Transportes.
// Uso: node producao/aplicar.mjs _site
// Transforma o artefato gerado por development/build.mjs (que é DEV: emuladores,
// links simulados e dados sintéticos) no site de produção. Os fontes DEV não
// são alterados. Cada troca confere se o padrão existe; se uma fase nova mudar
// o código e algum padrão sumir, o build FALHA em vez de publicar quebrado.
import { readFile, writeFile, readdir, copyFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Endereço principal do site: a Netlify informa o domínio principal em URL durante o build.
const ORIGEM = (process.env.MD_SITE_URL || process.env.URL || 'https://bright-klepon-70c3d3.netlify.app').replace(/\/$/, '');
const aqui = fileURLToPath(new URL('.', import.meta.url));
const site = process.argv[2];
if (!site) { console.error('Uso: node producao/aplicar.mjs <pasta _site>'); process.exit(1); }

const falhas = [];
const feito = [];
const falhar = msg => falhas.push(msg);

async function arquivos(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor') out.push(...await arquivos(p)); }
    else if (/\.(html|js|mjs|webmanifest|txt|xml|json)$/.test(e.name)) out.push(p);
  }
  return out;
}

const ler = p => readFile(join(site, p), 'utf8');
const gravar = (p, s) => writeFile(join(site, p), s);

// ---------- 1. Arquivos inteiros trocados pela versão de produção ----------
for (const nome of ['firebase-config.js', 'analytics.js', 'robots.txt', 'sitemap.xml']) {
  await stat(join(site, nome)).catch(() => falhar(`${nome} não existe no _site`));
  if (nome.endsWith('.txt') || nome.endsWith('.xml')) {
    const s = await readFile(join(aqui, nome), 'utf8');
    await writeFile(join(site, nome), s.replaceAll('https://bright-klepon-70c3d3.netlify.app', ORIGEM));
  } else await copyFile(join(aqui, nome), join(site, nome));
  feito.push(`substituído ${nome}`);
}
feito.push(`endereço principal: ${ORIGEM}`);

// ---------- 2. Trocas de texto em todos os arquivos (fora de vendor/) ----------
// [de, para, mínimo de ocorrências no site inteiro]
const TROCAS = [
  // Links simulados → reais (a ordem importa: com barra antes, sem barra depois)
  ['/simular/whatsapp/', 'https://wa.me/', 1],
  ['simular\\/whatsapp\\/', 'wa\\.me\\/', 0],
  ['simular/whatsapp/', 'wa.me/', 0],
  ['/simular/telefone/', 'tel:', 1],
  ['/simular/email/', 'mailto:', 1],
  ['/simular/mapa?api=1&amp;', 'https://www.google.com/maps/search/?api=1&amp;', 0],
  ['/simular/mapa?api=1&', 'https://www.google.com/maps/search/?api=1&', 1],
  ['/simular/mapa?q=', 'https://www.google.com/maps?q=', 1],
  ['/simular/geocodificacao?', 'https://nominatim.openstreetmap.org/reverse?', 1],
  // Dados sintéticos → dados reais da empresa
  ['Empresa de demonstração', 'M. A. D. da R. Junior', 1],
  ['00.000.000/0000-00', '46.256.669/0001-40', 1],
  ['5500000000000', '5592995230399', 1],
  ['(00) 00000-0000', '(92) 99523-0399', 1],
  ['Endereço sintético', 'Avenida do Futuro, 1061 - Tarumã', 1],
  ['Endereco+sintetico', 'Avenida+do+Futuro%2C+1061%2C+Tarum%C3%A3%2C+Manaus+-+AM', 1],
  ['CEP 00000-000', 'CEP 69041-005', 1],
  ['contato@example.test', 'contato@empresa.com.br', 0],
  ['@equipe.example.test', '@equipe.mdtransportes.com.br', 1]
];

const todos = await arquivos(site);
const conteudo = new Map();
for (const p of todos) conteudo.set(p, await readFile(p, 'utf8'));
for (const [de, para, minimo] of TROCAS) {
  let n = 0;
  for (const [p, s] of conteudo) {
    const partes = s.split(de);
    if (partes.length > 1) { n += partes.length - 1; conteudo.set(p, partes.join(para)); }
  }
  if (n < minimo) falhar(`padrão não encontrado: "${de}"`);
  else if (n) feito.push(`${n}× "${de}" → "${para}"`);
}
for (const [p, s] of conteudo) await writeFile(p, s);

// ---------- 3. CSP de produção em todas as páginas ----------
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.gstatic.com https://www.googletagmanager.com https://www.google.com https://www.recaptcha.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://www.googletagmanager.com https://*.google-analytics.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.googleapis.com https://firestore.googleapis.com wss://*.firebaseio.com https://*.firebaseio.com https://www.gstatic.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://nominatim.openstreetmap.org https://www.google.com",
  "frame-src 'self' blob: https://www.google.com https://www.recaptcha.net https://md-transportes-d36e1.firebaseapp.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "worker-src 'self' blob:"
].join('; ');
const reCSP = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;
for (const p of todos.filter(p => p.endsWith('.html'))) {
  const s = await readFile(p, 'utf8');
  if (!reCSP.test(s)) { falhar(`CSP não encontrada em ${relative(site, p)}`); continue; }
  await writeFile(p, s.replace(reCSP, `<meta http-equiv="Content-Security-Policy" content="${CSP}">`));
}
feito.push('CSP de produção aplicada nas páginas');

// ---------- 4. Service worker: versão nova e limpeza dos caches antigos (V1 incluída) ----------
{
  let s = await ler('sw.js');
  const antes = s;
  s = s.replace(/const VERSAO = 'md-app-dev-v(\d+)';/, (_, n) => `const VERSAO = 'md-app-v${30 + Number(n) - 27}';`);
  s = s.replace("k.startsWith('md-app-dev-')", "k.startsWith('md-app-')");
  s = s.replace(" || url.pathname.startsWith('/simular/')", '');
  if (s === antes || /md-app-dev-/.test(s)) falhar('sw.js: versão ou limpeza de cache não aplicadas');
  await gravar('sw.js', s);
  feito.push(`sw.js: ${/const VERSAO = '([^']+)'/.exec(s)?.[1]} e limpeza de caches md-app-*`);
}

// ---------- 5. SEO do site (endereço canônico, prévia de link e dados da empresa) ----------
{
  let s = await ler('index.html');
  const seo = `<link rel="canonical" href="${ORIGEM}/">
<meta property="og:url" content="${ORIGEM}/">
<meta property="og:image" content="${ORIGEM}/icons/icon-1024-lojas.png">
<meta name="twitter:card" content="summary">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"MovingCompany","name":"MD Transportes","legalName":"M. A. D. da R. Junior","taxID":"46.256.669/0001-40","url":"${ORIGEM}/","logo":"${ORIGEM}/icons/logo-md.png","image":"${ORIGEM}/icons/icon-1024-lojas.png","telephone":"+55-92-99523-0399","address":{"@type":"PostalAddress","streetAddress":"Avenida do Futuro, 1061 - Tarumã","addressLocality":"Manaus","addressRegion":"AM","postalCode":"69041-005","addressCountry":"BR"},"areaServed":[{"@type":"City","name":"Manaus"},{"@type":"State","name":"Amazonas"}],"priceRange":"$$","sameAs":["https://wa.me/5592995230399"]}
</script>
`;
  if (!s.includes('rel="canonical"')) {
    if (!s.includes('</head>')) falhar('index.html sem </head>');
    s = s.replace('</head>', seo + '</head>');
    await gravar('index.html', s);
    feito.push('index.html: canonical, og:url/og:image e dados estruturados');
  }
}

// ---------- 6. Varredura final: nada de DEV pode sobrar ----------
const PROIBIDOS = ['127.0.0.1', '/__sdk/', 'simular', 'demo-md-transportes', 'example.test',
  'sintético', 'sintetico', 'Empresa de demonstração', '5500000000000', '00.000.000/0000', 'md-app-dev-'];
for (const p of await arquivos(site)) {
  const s = await readFile(p, 'utf8');
  for (const t of PROIBIDOS) if (s.includes(t)) falhar(`resíduo DEV "${t}" em ${relative(site, p)}`);
}

if (falhas.length) {
  console.error('Camada de produção FALHOU:\n - ' + falhas.join('\n - '));
  process.exit(1);
}
console.log('Camada de produção aplicada:\n - ' + feito.join('\n - '));
