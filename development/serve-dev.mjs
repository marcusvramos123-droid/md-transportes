import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { requireEmulators } from './isolation.mjs';
import { readSdkAssets, sdkBase } from './browser/sdk-assets.mjs';
import { servicos } from '../netlify/functions/_comum.mjs';
import { acompanhar } from '../netlify/functions/acompanhar.mjs';
import { ordens } from '../netlify/functions/ordens.mjs';
import { equipeCadastrar } from '../netlify/functions/equipe-cadastrar.mjs';
import { comprovante } from '../netlify/functions/comprovante.mjs';
import { orcamentos } from '../netlify/functions/orcamentos.mjs';
import { rotas } from '../netlify/functions/rotas.mjs';
import { pendenciasOperacionais } from '../netlify/functions/pendencias-operacionais.mjs';
import { equipeSenha } from '../netlify/functions/equipe-senha.mjs';
import { equipeTriagem } from '../netlify/functions/equipe-triagem.mjs';
import { alertaNovoPedido } from '../netlify/functions/alerta-novo-pedido.mjs';

requireEmulators();
process.env.MD_BACKEND_MODE = 'emulator';
process.env.MD_FIREBASE_PROJECT = 'demo-md-transportes';
const origin = 'http://127.0.0.1:4173';
const appId = 'app-local-demo';
const backend = servicos();
const local = () => ({ ...backend, origin, appId, appCheck: {
  async verifyToken(valor) {
    if (valor !== 'atestado-local-sintetico') throw new Error('Atestado de fixture inválido');
    return { appId };
  }
} });
const handlers = new Map([
  ['/api/acompanhar', acompanhar(local)], ['/api/ordens', ordens(local)],
  ['/api/equipe-cadastrar', equipeCadastrar(local)], ['/api/comprovante', comprovante(local)],
  ['/api/orcamentos', orcamentos(local)], ['/api/rotas', rotas(local)],
  ['/api/pendencias-operacionais', pendenciasOperacionais(local)],
  ['/api/equipe-senha', equipeSenha(local)], ['/api/equipe-triagem', equipeTriagem(local)],
  // Calcula o preço sugerido pela tabela como em produção; o push é simulado (não sai nada).
  ['/api/alerta-novo-pedido', alertaNovoPedido(local, async () => async () => {})]
]);

// Os módulos verificados referenciam firebase-app.js pelo URL do CDN.
const sdk = new Map([...await readSdkAssets()].map(([url, bytes]) => [
  url.split('/').pop(), bytes.toString('utf8').replaceAll(sdkBase + 'firebase-app.js', '/__sdk/firebase-app.js')
]));
const root = new URL('../_site/', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain'
};
const fixture = [
  { uid: 'gestor-demo', email: 'gestor@example.test', emailVerified: true, password: 'senha-demo-local-4173' },
  { uid: 'equipe-demo', email: 'motorista@equipe.example.test', password: 'senha-demo-local-4173' },
  { uid: 'escritorio-demo', email: 'escritorio@equipe.example.test', password: 'senha-demo-local-4173' }
];
console.log('Preparando contas sintéticas no Auth Emulator.');
for (const pessoa of fixture) await backend.auth.createUser(pessoa);
await backend.auth.setCustomUserClaims('gestor-demo', { mdAdmin: true });
console.log('Preparando perfil sintético no Firestore Emulator.');
await backend.db.doc('equipe/equipe-demo').set({ nome: 'Motorista de Demonstração', usuario: 'motorista', ativo: true, funcao: 'Motorista de carro leve' });
// Escritório: confere as ordens (triagem) antes da aprovação da Gestão.
await backend.db.doc('equipe/escritorio-demo').set({ nome: 'Escritório de Demonstração', usuario: 'escritorio', ativo: true, funcao: 'Auxiliar administrativo' });

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.headers.host !== '127.0.0.1:4173' || (req.headers.origin && req.headers.origin !== origin)) {
      res.writeHead(403).end();
      return;
    }
    const url = new URL(origin + req.url);
    const { pathname } = url;
    const handler = handlers.get(pathname);
    if (handler) {
      const metodo = req.method;
      const corpo = ['GET', 'HEAD'].includes(metodo) ? {} : { body: req, duplex: 'half' };
      const retorno = await handler(new Request(url, { method: metodo, headers: req.headers, ...corpo }), { ip: '127.0.0.1' });
      res.writeHead(retorno.status, Object.fromEntries(retorno.headers)).end(Buffer.from(await retorno.arrayBuffer()));
      return;
    }
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    if (pathname.startsWith('/simular/')) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('Integração externa simulada. Nenhum dado foi enviado.');
      return;
    }
    const modulo = /^\/__sdk\/(firebase-(?:app|auth|firestore)\.js)$/.exec(pathname)?.[1];
    if (modulo) { res.writeHead(200, { 'content-type': types['.js'] }).end(sdk.get(modulo)); return; }
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^[\w./-]+$/.test(rel) || rel.split('/').some(p => !p || p.startsWith('.'))) {
      res.writeHead(404).end();
      return;
    }
    const tipo = types[extname(rel)];
    if (!tipo) { res.writeHead(404).end(); return; }
    const conteudo = await readFile(new URL(rel, root));
    res.writeHead(200, { 'content-type': tipo }).end(conteudo);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
server.listen(4173, '127.0.0.1', () => console.log('MD Transportes DEV · http://127.0.0.1:4173'));
