import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { after, before, test } from 'node:test';
import { deleteApp as deleteAdminApp, getApps } from 'firebase-admin/app';
import { Timestamp } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { alertaChave } from '../netlify/functions/alerta-chave.mjs';
import { alertaInscrever } from '../netlify/functions/alerta-inscrever.mjs';
import { alertaNovoPedido } from '../netlify/functions/alerta-novo-pedido.mjs';
import { equipeCadastrar } from '../netlify/functions/equipe-cadastrar.mjs';
import { equipeSenha } from '../netlify/functions/equipe-senha.mjs';
import { equipePush } from '../netlify/functions/equipe-push.mjs';
import { enviarParaEquipe } from '../netlify/functions/_push.mjs';
import { servicos } from '../netlify/functions/_comum.mjs';
import { dadosExportados } from '../operacao.js';
import { persistirCotacao } from '../firebase-config.js';
import { authPort, host, projectId, requireEmulators } from './isolation.mjs';

requireEmulators();
process.env.MD_BACKEND_MODE = 'emulator';
process.env.MD_FIREBASE_PROJECT = projectId;
const origin = 'https://fixture.example.test';
const appId = 'fixture-app';
const senha = 'senha-ficticia-2a';
let services, admin, nonAdmin, unverified, outroAdmin;
const adminUid = 'functions-admin';
const outroUid = 'functions-outro-admin';
const now = Date.now();
const hora = new Date(now).toISOString().slice(0, 13);
const prova = 'c'.repeat(64);
const alertaHash = createHash('sha256').update(prova).digest('hex');

function req(path, { method = 'POST', body, token, appCheck, source = origin } = {}) {
  const headers = { origin: source };
  if (token) headers.authorization = `Bearer ${token}`;
  if (appCheck) headers['x-firebase-appcheck'] = appCheck;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Request(origin + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function usuario(uid, emailVerified, claims) {
  const email = `${uid}@example.test`;
  await services.auth.createUser({ uid, email, password: senha, emailVerified });
  await services.auth.setCustomUserClaims(uid, claims);
  const app = initializeApp({ apiKey: 'demo-api-key', projectId }, uid);
  try {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    const cred = await signInWithEmailAndPassword(auth, email, senha);
    return await cred.user.getIdToken();
  } finally {
    await deleteApp(app);
  }
}

before(async () => {
  services = {
    ...servicos(), origin, appId,
    appCheck: { verifyToken: async token => {
      if (token === 'fixture-negado') throw new Error('token rejeitado');
      return { appId: token === 'fixture-valido' ? appId : 'fixture-de-outro-app' };
    } }
  };
  [admin, nonAdmin, unverified, outroAdmin] = await Promise.all([
    usuario(adminUid, true, { mdAdmin: true }),
    usuario('functions-sem-claim', true, {}),
    usuario('functions-nao-verificado', false, { mdAdmin: true }),
    usuario(outroUid, true, { mdAdmin: true })
  ]);
});
after(async () => {
  await Promise.all(getApps().map(deleteAdminApp));
});

const registro = usuario => ({ usuario, nome: 'Pessoa de teste', funcao: 'Motorista', senha, operacao: randomUUID() });
const inscricao = (id = 'webpush-fixture') => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { auth: Buffer.alloc(16, 3).toString('base64url'), p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url') }
});
const cadastro = (body, token = admin) => req('/api/equipe-cadastrar', { body, token });
const inscrever = (body, token = admin, method = 'POST') => req('/api/alerta-inscrever', { body, token, method });
const notify = (id, options = {}) => req('/api/alerta-novo-pedido', {
  body: { id, prova, ...options.fields }, appCheck: 'fixture-valido', ...options
});

async function cotacao(n, data = {}) {
  const id = String(n).padStart(20, '0');
  await services.db.doc(`cotacoes/${id}`).set({
    createdAt: Timestamp.fromMillis(now), status: 'nova', servico: 'Viagem/Frete', fonte: 'app',
    protocolo: `MD-${id.slice(-6)}`, alertaHash, ...data
  });
  return id;
}

test('Functions administrativas exigem token Firebase válido, origin, claim e e-mail verificado', async () => {
  const endpoint = alertaChave(() => services, async () => ({ publicKey: 'chave-publica-sintetica' }));
  const pedir = token => endpoint(req('/api/alerta-chave', { method: 'GET', token }));
  assert.equal((await pedir()).status, 401);
  assert.equal((await pedir('token-invalido')).status, 401);
  assert.equal((await pedir(nonAdmin)).status, 403);
  assert.equal((await pedir(unverified)).status, 403);
  assert.equal((await pedir(admin)).status, 200);
  const r = await equipeCadastrar(() => services)(req('/api/equipe-cadastrar', {
    body: registro('origem-invalida'), token: admin, source: 'https://outra-origem.example.test'
  }));
  assert.equal(r.status, 403);
  await services.auth.setCustomUserClaims(adminUid, {});
  try { assert.equal((await pedir(admin)).status, 403); }
  finally { await services.auth.setCustomUserClaims(adminUid, { mdAdmin: true }); }
});

test('Migração por UID preserva claims da conta verificada e vale após renovar o token', async () => {
  const uid = 'fixture-migracao';
  const email = `${uid}@example.test`;
  await services.auth.createUser({ uid, email, password: senha, emailVerified: true });
  const anteriores = { fixture: true };
  await services.auth.setCustomUserClaims(uid, anteriores);
  const app = initializeApp({ apiKey: 'demo-api-key', projectId }, uid);
  try {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    const { user } = await signInWithEmailAndPassword(auth, email, senha);
    const endpoint = alertaChave(() => services, async () => ({ publicKey: 'fixture' }));
    const consultar = async () => endpoint(req('/api/alerta-chave', { method: 'GET', token: await user.getIdToken() }));
    assert.equal((await consultar()).status, 403);
    await services.auth.setCustomUserClaims(uid, { ...anteriores, mdAdmin: true });
    await user.getIdToken(true);
    assert.equal((await consultar()).status, 200);
    assert.deepEqual((await services.auth.getUser(uid)).customClaims, { fixture: true, mdAdmin: true });
    await services.auth.setCustomUserClaims(uid, anteriores);
    assert.equal((await consultar()).status, 403);
  } finally {
    await deleteApp(app);
  }
});

test('Cadastro concorrente preserva um único UID e rejeita operação diferente ou elevação', async () => {
  const endpoint = equipeCadastrar(() => services);
  const data = registro('motorista-concorrente');
  const r = await Promise.all([endpoint(cadastro(data)), endpoint(cadastro(data))]);
  assert.deepEqual(r.map(x => x.status), [200, 200]);
  const resultados = await Promise.all(r.map(x => x.json()));
  assert.equal(resultados[0].uid, resultados[1].uid);
  const uid = resultados[0].uid;
  assert.equal((await services.db.doc(`equipe/${uid}`).get()).data().ativo, true);
  const user = await services.auth.getUser(uid);
  assert.equal(user.disabled, false);
  assert.equal(user.customClaims?.mdAdmin, undefined);
  assert.equal((await endpoint(cadastro(registro(data.usuario)))).status, 409);
  assert.equal((await endpoint(cadastro({ ...registro('cargo-invalido'), mdAdmin: true }))).status, 400);
  assert.equal((await endpoint(cadastro(registro('outro-usuario'), nonAdmin))).status, 403);
  await services.auth.createUser({ uid: 'fixture-legado-externo', email: 'existente@equipe.example.test', password: senha });
  assert.equal((await endpoint(cadastro(registro('existente')))).status, 409);
  assert.equal((await services.db.doc('equipe/fixture-legado-externo').get()).exists, false);
});

test('Troca de senha da equipe exige dono, corrige o domínio do login e não toca em administradores', async () => {
  const r = await equipeCadastrar(() => services)(cadastro(registro('motorista-senha')));
  assert.equal(r.status, 200);
  const { uid } = await r.json();
  const trocar = (body, token = admin, extra = {}) => equipeSenha(() => ({ ...services, ...extra }))(req('/api/equipe-senha', { body, token }));
  assert.equal((await trocar({ uid, senha: 'nova-senha-1' }, nonAdmin)).status, 403);
  assert.equal((await trocar({ uid, senha: '123' })).status, 400);
  assert.equal((await trocar({ uid, senha: 'nova-senha-1', mdAdmin: true })).status, 400);
  assert.equal((await trocar({ uid: adminUid, senha: 'nova-senha-1' })).status, 404);
  const ok = await trocar({ uid, senha: 'nova-senha-1' }, admin, { equipeDominio: '@equipe.mdtransportes.com.br' });
  assert.equal(ok.status, 200);
  const user = await services.auth.getUser(uid);
  assert.equal(user.email, 'motorista-senha@equipe.mdtransportes.com.br');
  assert.equal(user.customClaims?.mdAdmin, undefined);
  await services.db.doc('equipe/' + adminUid).set({ nome: 'Fixture', usuario: 'dono', ativo: true });
  try { assert.equal((await trocar({ uid: adminUid, senha: 'nova-senha-1' })).status, 409); }
  finally { await services.db.doc('equipe/' + adminUid).delete(); }
});

test('Falha de perfil mantém conta desativada, e a mesma operação retoma sem duplicar', async () => {
  const data = registro('perfil-falhou');
  let chamadas = 0;
  const db = {
    doc: services.db.doc.bind(services.db),
    runTransaction: callback => {
      if (++chamadas === 2) throw new Error('fixture: falha de Firestore');
      return services.db.runTransaction(callback);
    }
  };
  const falha = await equipeCadastrar(() => ({ ...services, db }))(cadastro(data));
  assert.equal(falha.status, 503);
  const user = await services.auth.getUserByEmail(`${data.usuario}@equipe.example.test`);
  assert.equal(user.disabled, true);
  assert.equal((await services.db.doc(`equipe/${user.uid}`).get()).exists, false);
  const retoma = await equipeCadastrar(() => services)(cadastro(data));
  assert.equal(retoma.status, 200);
  assert.equal((await retoma.json()).uid, user.uid);
  assert.equal((await services.auth.getUser(user.uid)).disabled, false);
});

test('Falha na ativação mantém perfil e conta desativada para retomada', async () => {
  const data = registro('ativacao-falhou');
  const auth = new Proxy(services.auth, { get(target, key) {
    if (key === 'updateUser') return async () => { throw new Error('fixture: falha de Auth'); };
    const method = Reflect.get(target, key);
    return typeof method === 'function' ? method.bind(target) : method;
  } });
  const falha = await equipeCadastrar(() => ({ ...services, auth }))(cadastro(data));
  assert.equal(falha.status, 503);
  const user = await services.auth.getUserByEmail(`${data.usuario}@equipe.example.test`);
  assert.equal(user.disabled, true);
  assert.equal((await services.db.doc(`equipe/${user.uid}`).get()).data().ativo, false);
  assert.equal((await equipeCadastrar(() => services)(cadastro(data))).status, 200);
  assert.equal((await services.auth.getUser(user.uid)).disabled, false);
});

test('Se a conclusão falhar depois de ativar Auth, a conta ainda não ganha acesso operacional', async () => {
  const data = registro('conclusao-falhou');
  let chamadas = 0;
  const db = {
    doc: services.db.doc.bind(services.db),
    runTransaction: callback => {
      if (++chamadas === 3) throw new Error('fixture: falha na conclusão');
      return services.db.runTransaction(callback);
    }
  };
  assert.equal((await equipeCadastrar(() => ({ ...services, db }))(cadastro(data))).status, 503);
  const user = await services.auth.getUserByEmail(`${data.usuario}@equipe.example.test`);
  const doc = services.db.doc(`equipe/${user.uid}`);
  assert.equal(user.disabled, false);
  assert.equal((await doc.get()).data().ativo, false);
  assert.equal((await equipeCadastrar(() => services)(cadastro(data))).status, 200);
  assert.equal((await doc.get()).data().ativo, true);
});

test('Exportação sem fotos remove selfie e foto da nota, preservando dados legados', () => {
  const fixture = { foto: 'selfie', fotoNota: 'nota', recebedor: 'Fixture', createdAt: Timestamp.fromMillis(0) };
  assert.deepEqual(dadosExportados('registro', fixture, false), {
    id: 'registro', recebedor: 'Fixture', createdAt: '1970-01-01T00:00:00.000Z'
  });
  assert.equal(dadosExportados('registro', fixture, true).fotoNota, 'nota');
});

test('Push valida origem, App Check, prova e conteúdo persistido, sem enviar pré-gravação', async () => {
  let envios = 0;
  const endpoint = alertaNovoPedido(() => services, async () => async () => { envios++; }, () => now);
  const id = await cotacao(1, { servico: 'serviço inválido' });
  await services.db.doc(`cotacoes/${id}`).delete();
  assert.equal((await endpoint(notify(id))).status, 404);
  const valido = await cotacao(2);
  assert.equal((await endpoint(notify(valido, { source: 'https://outro.example.test' }))).status, 403);
  for (const appCheck of [undefined, 'fixture-negado', 'outro-aplicativo']) {
    assert.equal((await endpoint(notify(valido, { appCheck }))).status, 401);
  }
  assert.equal((await endpoint(notify(valido, { fields: { prova: 'f'.repeat(64) } }))).status, 404);
  assert.equal((await endpoint(notify(await cotacao(1, { servico: 'serviço inválido' })))).status, 409);
  assert.equal((await endpoint(notify(await cotacao(3, { createdAt: Timestamp.fromMillis(now - 16 * 60_000) })))).status, 409);
  assert.equal(envios, 0);
});

test('Push concorrente reserva um envio, usa somente dados canônicos e remove inscrição', async () => {
  const saidas = [];
  const endpoint = alertaNovoPedido(() => services, async () => async (_sub, msg) => { saidas.push(JSON.parse(msg)); }, () => now);
  const subscriptionEndpoint = alertaInscrever(() => services);
  const sub = inscricao();
  assert.equal((await subscriptionEndpoint(inscrever({ inscricao: { ...sub, endpoint: 'https://outro.example.test/fixture' } }))).status, 400);
  assert.equal((await subscriptionEndpoint(inscrever({ inscricao: sub }))).status, 200);
  const id = await cotacao(4, { servico: 'Coleta e Entrega', detalhes: {
    'Tipo de transporte': 'Carro dedicado (exclusivo)', 'Veículo': 'Fiorino (até ~650 kg)', 'Peso total (kg)': '300', 'Data desejada': '17/12/2026'
  } });
  const respostas = await Promise.all(Array.from({ length: 6 }, () => endpoint(notify(id, { fields: { servico: 'IGNORAR' } }))));
  assert.ok(respostas.every(r => r.status === 200));
  const json = await Promise.all(respostas.map(r => r.json()));
  assert.equal(json.filter(r => r.duplicado).length, 5);
  assert.equal(saidas.length, 1);
  assert.equal(saidas[0].titulo, 'Novo pedido · confirme o preço');
  assert.match(saidas[0].corpo, /Coleta e Entrega · Sugestão R\$\s?361,00/);
  // O pedido já chega com a estimativa automática pela tabela da MD, aguardando aprovação do dono.
  const pedido = (await services.db.doc(`cotacoes/${id}`).get()).data();
  assert.equal(pedido.sugestao.total, 36100);
  assert.equal(pedido.status, 'nova');
  assert.equal(pedido.estimativaAprovada, undefined);
  const est = (await services.db.doc(`cotacoes/${id}/estimativas/${pedido.sugestao.estimativa}`).get()).data();
  assert.equal(est.estado, 'estimada');
  assert.equal(est.automatica, true);
  assert.equal(est.composicao.total, 36100);
  assert.equal(saidas[0].tag, id);
  assert.equal((await subscriptionEndpoint(inscrever({ endpoint: sub.endpoint }, outroAdmin, 'DELETE'))).status, 403);
  assert.equal((await subscriptionEndpoint(inscrever({ endpoint: sub.endpoint }, admin, 'DELETE'))).status, 200);
  const semTabela = await cotacao(5);
  assert.equal((await endpoint(notify(semTabela))).status, 200);
  // Viagem/Frete sem detalhes: a tabela não cobre, então não há preço sugerido (o dono calcula na Gestão).
  assert.equal((await services.db.doc(`cotacoes/${semTabela}`).get()).data().sugestao, undefined);
  assert.equal(saidas.length, 1);
});

test('Limite horário é atômico sob concorrência entre cotações diferentes', async () => {
  const endpoint = alertaNovoPedido(() => services, async () => async () => {}, () => now);
  await services.db.doc('_push/limite').set({ hora, n: 59 });
  const ids = await Promise.all([cotacao(6), cotacao(7)]);
  const respostas = await Promise.all(ids.map(id => endpoint(notify(id))));
  assert.deepEqual(respostas.map(r => r.status).sort(), [200, 429]);
  assert.equal((await services.db.doc('_push/limite').get()).data().n, 60);
});

test('Entrega externa incerta é registrada e nunca reenviada automaticamente', async () => {
  let tentativas = 0;
  const endpoint = alertaNovoPedido(() => services, async () => async () => {
    tentativas++;
    throw new Error('fixture: timeout externo');
  }, () => now);
  await services.db.doc('_push/limite').set({ hora, n: 0 });
  const subscriptionEndpoint = alertaInscrever(() => services);
  assert.equal((await subscriptionEndpoint(inscrever({ inscricao: inscricao('falha-envio') }))).status, 200);
  const id = await cotacao(8);
  const resposta = await endpoint(notify(id));
  assert.equal(resposta.status, 502);
  const falha = await resposta.json();
  assert.equal(falha.falhas, 1);
  assert.deepEqual(await (await endpoint(notify(id))).json(), { ok: true, duplicado: true });
  assert.equal(tentativas, 1);
});

test('O cliente só dispara push depois de confirmação da escrita; uma falha preserva o fallback', async () => {
  let ok, enviar;
  const espera = new Promise(resolve => { ok = resolve; });
  const alerta = new Promise(resolve => { enviar = resolve; });
  const dados = { prova, alertaHash };
  const persistindo = persistirCotacao('fixture', async campos => {
    assert.deepEqual(campos, { alertaHash });
    await espera;
  }, { criarProva: async () => dados, avisar: enviar });
  const progresso = await Promise.race([alerta, Promise.resolve('pendente')]);
  assert.equal(progresso, 'pendente');
  ok();
  await persistindo;
  assert.equal(await alerta, 'fixture');
  let enviouNaFalha = false;
  await assert.rejects(persistirCotacao('fixture', async () => { throw new Error('gravação negada'); }, {
    criarProva: async () => dados, avisar: () => { enviouNaFalha = true; }
  }), /gravação negada/);
  assert.equal(enviouNaFalha, false);
});

test('Service worker ignora payload inválido e limita abertura à Gestão local', async () => {
  const listeners = new Map(), notificacoes = [], rotas = [];
  const self = {
    addEventListener: (nome, listener) => listeners.set(nome, listener),
    registration: {
      scope: origin + '/',
      showNotification: async (titulo, opcoes) => notificacoes.push({ titulo, opcoes })
    },
    clients: {
      matchAll: async () => [],
      openWindow: async url => rotas.push(url)
    }
  };
  runInNewContext(await readFile(new URL('../sw.js', import.meta.url), 'utf8'), { self, URL });
  const push = listeners.get('push');
  let tarefa;
  const waitUntil = value => { tarefa = value; };
  push({ data: { json: () => ({ tag: 'invalido' }) }, waitUntil });
  assert.equal(notificacoes.length, 0);
  const id = '00000000000000000009';
  push({ data: { json: () => ({ tag: id, titulo: 'Fixture', corpo: 'Fixture', url: 'https://outro.example.test' }) }, waitUntil });
  await tarefa;
  assert.equal(notificacoes[0].opcoes.data.url, `gestao.html#p-${id}`);
  const click = listeners.get('notificationclick');
  click({ notification: { close() {}, data: { url: 'https://outro.example.test/' } }, waitUntil });
  await tarefa;
  assert.deepEqual(rotas, [origin + '/gestao.html']);
  // Aviso do MD Equipe: ícone da equipe e abre as tarefas.
  push({ data: { json: () => ({ app: 'equipe', tag: id, titulo: 'Nova tarefa para você', corpo: 'MD-000009 · Coleta' }) }, waitUntil });
  await tarefa;
  assert.equal(notificacoes[1].opcoes.data.url, 'equipe.html#tarefas');
  assert.equal(notificacoes[1].opcoes.icon, 'icons/equipe-192.png');
  click({ notification: { close() {}, data: notificacoes[1].opcoes.data }, waitUntil });
  await tarefa;
  assert.deepEqual(rotas, [origin + '/gestao.html', origin + '/equipe.html#tarefas']);
});

test('MD Equipe inscreve o próprio celular e recebe aviso de tarefa; quem sai ou é bloqueado deixa de receber', async () => {
  const r = await equipeCadastrar(() => services)(cadastro(registro('motorista-push')));
  assert.equal(r.status, 200);
  const { uid } = await r.json();
  await services.auth.updateUser(uid, { password: senha });
  const { email } = await services.auth.getUser(uid);
  const app = initializeApp({ apiKey: 'demo-api-key', projectId }, 'push-equipe');
  let token;
  try {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
    token = await (await signInWithEmailAndPassword(auth, email, senha)).user.getIdToken();
  } finally { await deleteApp(app); }
  const endpoint = equipePush(() => services, async () => ({ publicKey: 'chave-publica-fixture' }));
  const chamar = (method, body, t = token) => endpoint(req('/api/equipe-push', { method, body, token: t }));
  assert.equal((await chamar('GET', undefined, undefined)).status, 401);
  assert.equal((await chamar('GET', undefined, admin)).status, 403, 'quem não é da equipe não inscreve');
  assert.deepEqual(await (await chamar('GET')).json(), { chave: 'chave-publica-fixture' });
  assert.equal((await chamar('POST', { inscricao: { ...inscricao('eq-1'), endpoint: 'https://outro.example.test/x' } })).status, 400);
  for (const n of [1, 2, 3]) assert.equal((await chamar('POST', { inscricao: inscricao('eq-' + n) })).status, 200);
  assert.equal((await chamar('POST', { inscricao: inscricao('eq-4') })).status, 409, 'até 3 aparelhos por pessoa');
  assert.equal((await chamar('DELETE', { endpoint: inscricao('eq-3').endpoint })).status, 200);

  const enviados = [];
  const send = async (sub, payload) => {
    if (sub.endpoint.endsWith('eq-2')) throw Object.assign(new Error('expirada'), { statusCode: 410 });
    enviados.push([sub.endpoint, JSON.parse(payload)]);
  };
  const payload = JSON.stringify({ app: 'equipe', titulo: 'Nova tarefa para você', corpo: 'MD-X · Coleta', tag: '00000000000000000001' });
  assert.deepEqual(await enviarParaEquipe({ db: services.db, send }, uid, payload), { enviados: 1, falhas: 0 });
  assert.deepEqual(enviados.map(([e]) => e), [inscricao('eq-1').endpoint]);
  assert.deepEqual(Object.keys((await services.db.doc(`_pushEquipe/${uid}`).get()).data().itens).length, 1, 'aparelho expirado sai da lista');
  await services.db.doc(`equipe/${uid}`).update({ ativo: false });
  assert.deepEqual(await enviarParaEquipe({ db: services.db, send }, uid, payload), { enviados: 0, falhas: 0 });
  assert.equal(Object.keys((await services.db.doc(`_pushEquipe/${uid}`).get()).data().itens).length, 0, 'bloqueado deixa de receber');
  assert.equal((await chamar('POST', { inscricao: inscricao('eq-5') })).status, 403);
});
