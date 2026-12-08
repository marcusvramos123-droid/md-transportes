import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { authPort, firestorePort, host, projectId, requireEmulators } from '../isolation.mjs';
import { launchBrowser } from './isolation.mjs';
import { readSdkAssets, sdkBase } from './sdk-assets.mjs';

requireEmulators();

test('SDK Firebase distribuído no CDN autentica e grava no projeto demo em Chromium', async t => {
  const assets = await readSdkAssets();
  const authOrigin = `http://${host}:${authPort}`;
  const dbOrigin = `http://${host}:${firestorePort}`;
  const server = createServer((_req, res) => res.writeHead(200, {
    'content-type': 'text/html',
    'content-security-policy': `connect-src ${authOrigin} ${dbOrigin}; object-src 'none'; frame-src 'none'`
  }).end('<!doctype html><title>Teste local do SDK</title>'));
  await new Promise(resolve => server.listen(0, host, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://${host}:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const blocked = [];
  await context.route('**/*', route => {
    const request = route.request().url();
    const remote = new URL(request).origin;
    if (assets.has(request)) return route.fulfill({
      body: assets.get(request), contentType: 'application/javascript',
      headers: { 'access-control-allow-origin': origin }
    });
    if ([origin, authOrigin, dbOrigin].includes(remote)) return route.continue();
    blocked.push(remote);
    return route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  await page.goto(origin);
  const result = await page.evaluate(async ({ sdkBase, authOrigin, host, firestorePort, projectId }) => {
    const appSDK = await import(sdkBase + 'firebase-app.js');
    const authSDK = await import(sdkBase + 'firebase-auth.js');
    const firestore = await import(sdkBase + 'firebase-firestore.js');
    const checkSDK = await import(sdkBase + 'firebase-app-check.js');
    const app = appSDK.initializeApp({ projectId, apiKey: 'demo-api-key' });
    const auth = authSDK.getAuth(app);
    authSDK.connectAuthEmulator(auth, authOrigin, { disableWarnings: true });
    const db = firestore.getFirestore(app);
    firestore.connectFirestoreEmulator(db, host, firestorePort);
    const { user } = await authSDK.createUserWithEmailAndPassword(auth, 'navegador-fixture@example.test', 'senha-fixture');
    const ref = firestore.doc(firestore.collection(db, 'cotacoes'));
    await firestore.setDoc(ref, {
      nome: 'Navegador sintético', contato: '', servico: 'Coleta e Entrega', origem: '', destino: '',
      descricao: 'Fixture', status: 'nova', fonte: 'app', createdAt: firestore.serverTimestamp()
    });
    let denial;
    try { await firestore.getDocFromServer(ref); } catch (e) { denial = e.code; }
    await authSDK.signOut(auth);
    return {
      authenticated: !!user.uid, projectId: db.app.options.projectId,
      denial, signedOut: auth.currentUser === null, appCheck: typeof checkSDK.ReCaptchaEnterpriseProvider
    };
  }, { sdkBase, authOrigin, host, firestorePort, projectId });
  assert.deepEqual(result, {
    authenticated: true, projectId, denial: 'permission-denied', signedOut: true, appCheck: 'function'
  });
  assert.deepEqual(blocked, []);
});

test('Chromium guarda comprovante offline após fechar a aba e confirma no emulador uma única vez', async t => {
  const { readFile } = await import('node:fs/promises');
  const { randomUUID } = await import('node:crypto');
  const { getApps, deleteApp } = await import('firebase-admin/app');
  const { servicos } = await import('../../netlify/functions/_comum.mjs');
  const { ordens } = await import('../../netlify/functions/ordens.mjs');
  const { comprovante } = await import('../../netlify/functions/comprovante.mjs');
  process.env.MD_BACKEND_MODE = 'emulator';
  process.env.MD_FIREBASE_PROJECT = projectId;
  const assets = await readSdkAssets();
  const filaJs = await readFile(new URL('../../services/fila-entregas.js', import.meta.url));
  const backend = servicos();
  t.after(() => Promise.all(getApps().map(deleteApp)));
  const uid = 'chromium-fila-fixture';
  const email = uid + '@example.test';
  const senha = 'fila-sintetica-emulador';
  const id = 'FilaChromiumFixture1';
  const chave = '0'.repeat(44);
  await backend.auth.createUser({ uid, email, password: senha });
  await backend.db.doc('equipe/' + uid).set({ nome: 'Fixture', funcao: 'Motorista', ativo: true });
  await backend.db.doc('cotacoes/' + id).set({ ordemId: id, status: 'em_execucao' });
  await backend.db.doc('ordens/' + id).set({
    responsavelUid: uid, servico: 'Coleta e Entrega', status: 'em_execucao',
    prazo: '2030-06-15T09:30', modo: 'entregas', rev: 3, atribuicaoRev: 2,
    coletadas: 1, entregues: 0, meta: 1
  });
  await backend.db.doc('entregas/' + chave).set({ ordemId: id, chave, uid, status: 'rota' });
  const authOrigin = `http://${host}:${authPort}`;
  let origin;
  const ops = ordens(() => ({ ...backend, origin }));
  const pdf = comprovante(() => ({ ...backend, origin }));
  const operacoes = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/fila.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(filaJs);
    if (req.url?.startsWith('/api/')) {
      const chunks = [];
      for await (const bytes of req) chunks.push(bytes);
      const body = Buffer.concat(chunks);
      if (req.url === '/api/ordens') operacoes.push(JSON.parse(body).operacao);
      const executar = req.url === '/api/ordens' ? ops : pdf;
      const resposta = await executar(new Request(origin + req.url, { method: req.method, headers: req.headers, body }));
      return res.writeHead(resposta.status, Object.fromEntries(resposta.headers)).end(Buffer.from(await resposta.arrayBuffer()));
    }
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': `connect-src 'self' ${authOrigin}; object-src 'none'` })
      .end('<!doctype html><title>Fixture local de operação offline</title>');
  });
  await new Promise(resolve => server.listen(0, host, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  origin = `http://${host}:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const bloqueados = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (assets.has(url)) return route.fulfill({ body: assets.get(url), contentType: 'application/javascript',
      headers: { 'access-control-allow-origin': origin } });
    if ([origin, authOrigin].includes(new URL(url).origin)) return route.continue();
    bloqueados.push(url);
    return route.abort('blockedbyclient');
  });
  async function abrir() {
    const page = await context.newPage();
    await page.goto(origin);
    await page.evaluate(async ({ sdkBase, authOrigin, projectId, email, senha }) => {
      const sdk = await import(sdkBase + 'firebase-app.js');
      const authSdk = await import(sdkBase + 'firebase-auth.js');
      const auth = authSdk.getAuth(sdk.initializeApp({ projectId, apiKey: 'demo-api-key' }));
      authSdk.connectAuthEmulator(auth, authOrigin, { disableWarnings: true });
      await authSdk.signInWithEmailAndPassword(auth, email, senha);
      window.requisitar = async (path, dados) => fetch(path, { method: 'POST', headers: {
        'content-type': 'application/json', authorization: 'Bearer ' + await auth.currentUser.getIdToken()
      }, body: JSON.stringify(dados) });
      const { criarFilaEntregas } = await import('/fila.js');
      window.criarFila = () => criarFilaEntregas({
        usuario: () => auth.currentUser,
        enviar: async dados => {
          const resp = await window.requisitar('/api/ordens', dados);
          if (!resp.ok) throw Object.assign(new Error((await resp.json()).erro), { status: resp.status });
        }
      });
      window.fila = window.criarFila();
    }, { sdkBase, authOrigin, projectId, email, senha });
    return page;
  }
  const page = await abrir();
  await context.setOffline(true);
  const operacao = randomUUID();
  const entrega = { acao: 'entregar', id, chave, operacao, atribuicaoRev: 2, rev: 3,
    recebedor: 'Pessoa sintética', conferencia: 'digitada', lat: -3.1, lng: -60.01, precisao: 5,
    foto: 'data:image/jpeg;base64,/9j/2Q==' };
  const resultados = await page.evaluate(async d => {
    const tela = document.createElement('canvas');
    tela.width = tela.height = 8;
    tela.getContext('2d').fillRect(0, 0, 8, 8);
    d.foto = tela.toDataURL('image/jpeg');
    const primeiro = await window.fila.enfileirar(d);
    const repetido = await window.fila.enfileirar({ ...d, operacao: crypto.randomUUID() });
    await window.fila.sincronizar();
    return { primeiro, repetido, estado: await window.fila.estado(primeiro) };
  }, entrega);
  assert.equal(resultados.primeiro, resultados.repetido);
  assert.equal(resultados.estado, 'pendente');
  assert.deepEqual(operacoes, []);
  assert.equal((await backend.db.doc('entregas/' + chave).get()).data().status, 'rota');
  await page.close();
  await context.setOffline(false);
  const nova = await abrir();
  const final = await nova.evaluate(async ({ id, chave, registro }) => {
    const antes = await window.fila.estado(registro);
    await Promise.all([window.fila.sincronizar(), window.criarFila().sincronizar()]);
    const depois = await window.fila.estado(registro);
    const comprovante = await window.requisitar('/api/comprovante', { id, chave });
    return { antes, depois, status: comprovante.status, assinatura: (await comprovante.text()).slice(0, 5) };
  }, { id, chave, registro: resultados.primeiro });
  assert.deepEqual(final, { antes: 'pendente', depois: 'confirmado', status: 200, assinatura: '%PDF-' });
  assert.deepEqual(operacoes, [operacao]);
  assert.equal((await backend.db.doc('ordens/' + id).get()).data().status, 'concluida');
  const falhas = await nova.evaluate(async dados => {
    const { criarFilaEntregas } = await import('/fila.js');
    let hora = 1000, tentativas = 0;
    const fila = criarFilaEntregas({
      usuario: () => ({ uid: 'fixture-outra-sessao' }),
      clock: () => hora,
      enviar: async () => {
        tentativas++;
        throw Object.assign(new Error(tentativas === 1 ? 'indisponivel' : 'sessao-expirada'), {
          status: tentativas === 1 ? 503 : 401
        });
      }
    });
    const isolado = (await fila.listar()).length === 0;
    const registro = await fila.enfileirar(dados);
    await fila.sincronizar();
    await fila.sincronizar();
    const emEspera = (await fila.listar())[0];
    hora += 2000;
    await fila.sincronizar();
    await fila.sincronizar();
    return { isolado, emEspera: emEspera.estado, durante: emEspera.tentativas,
      erro: await fila.estado(registro), tentativas };
  }, entrega);
  assert.deepEqual(falhas, { isolado: true, emEspera: 'pendente', durante: 1, erro: 'erro', tentativas: 2 });
  assert.deepEqual(bloqueados, []);
});
