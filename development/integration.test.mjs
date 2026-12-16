import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { deleteApp as deleteAdminApp, getApps } from 'firebase-admin/app';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  connectFirestoreEmulator, getFirestore, collection, doc, deleteDoc, getDocFromServer, getDocsFromServer,
  orderBy, query, serverTimestamp, setDoc, updateDoc, where
} from 'firebase/firestore';
import { servicos } from '../netlify/functions/_comum.mjs';
import { acompanhar } from '../netlify/functions/acompanhar.mjs';
import { ordens } from '../netlify/functions/ordens.mjs';
import { operarOrdem } from '../netlify/functions/_ordens.mjs';
import { requireEmulators, host, authPort, firestorePort, projectId } from './isolation.mjs';

requireEmulators();
process.env.MD_BACKEND_MODE = 'emulator';
process.env.MD_FIREBASE_PROJECT = projectId;

const origin = 'https://integracao.example.test';
const agora = Date.now();
const prazo = '2030-06-15T09:30';
const foto = 'data:image/jpeg;base64,/9j/2Q==';
const senha = 'md-fixture-temporaria';
const sha = x => createHash('sha256').update(x).digest('hex');
const apps = [];
let backend, gestor, motorista, colega, bloqueado, publico, executar, tracking;
const comando = (acao, id, dados = {}) => ({ acao, id, operacao: randomUUID(), ...dados });

async function cliente(uid, { admin = false, ativo = true, funcao = 'Motorista' } = {}) {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId }, uid || 'cliente-integracao');
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, firestorePort);
  if (!uid) return { db };
  const email = uid + '@example.test';
  await backend.auth.createUser({ uid, email, password: senha, emailVerified: admin });
  if (admin) await backend.auth.setCustomUserClaims(uid, { mdAdmin: true });
  else await backend.db.doc(`equipe/${uid}`).set({ nome: 'Fixture ' + uid, ativo, funcao });
  const { user } = await signInWithEmailAndPassword(auth, email, senha);
  return { db, uid, token: await user.getIdToken() };
}

before(async () => {
  backend = { ...servicos(), origin, appId: 'fixture-app', appCheck: {
    verifyToken: async token => ({ appId: token === 'atestado-fixture' ? 'fixture-app' : 'outro-app' })
  } };
  [gestor, motorista, colega, bloqueado, publico] = await Promise.all([
    cliente('integracao-gestor', { admin: true }), cliente('integracao-motorista'),
    cliente('integracao-colega'), cliente('integracao-bloqueado', { ativo: false }), cliente(null)
  ]);
  executar = ordens(() => backend);
  tracking = acompanhar(() => backend, () => agora);
});
after(async () => {
  await Promise.all(apps.map(deleteApp));
  await Promise.all(getApps().map(deleteAdminApp));
});

function request(path, data, { token, source = origin, check= 'atestado-fixture' } = {}) {
  return new Request(origin + path, { method: 'POST', headers: {
    origin: source, 'content-type': 'application/json', 'x-firebase-appcheck': check,
    ...(token ? { authorization: `Bearer ${token}` } : {})
  }, body: JSON.stringify(data) });
}
const chamar = (ator, dados, fn = executar) => fn(request('/api/ordens', dados, { token: ator?.token }));
const acompanharPedido = (dados, ip = '192.0.2.10', opts) => tracking(request('/api/acompanhar', dados, opts), { ip });
const lerOrdem = async id => (await backend.db.doc(`ordens/${id}`).get()).data();

async function cotacao({ rastreio = true, enviarOrcamento = true } = {}) {
  const ref = doc(collection(publico.db, 'cotacoes'));
  const protocolo = 'MD-' + ref.id.slice(-6).toUpperCase();
  const token = randomBytes(32).toString('hex');
  await setDoc(ref, {
    protocolo, nome: 'Cliente interno', contato: '92900000000', email: 'interno@example.test',
    servico: 'Coleta e Entrega', origem: 'Origem interna', destino: 'Destino interno',
    descricao: 'Descrição privada', status: 'nova', fonte: 'app', createdAt: serverTimestamp(),
    ...(rastreio ? { rastreioHash: sha(token) } : {})
  });
  if (enviarOrcamento) await updateDoc(doc(gestor.db, 'cotacoes', ref.id), { status: 'orcamento', etapaEm: serverTimestamp() });
  return { id: ref.id, protocolo, token };
}

function nota(n) {
  const digitos = String(n).padStart(43, '0');
  let soma = 0, peso = 2;
  for (const d of [...digitos].reverse()) { soma += Number(d) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const resto = soma % 11;
  return digitos + (resto < 2 ? 0 : 11 - resto);
}

async function ok(ator, acao, id, dados) {
  const r = await chamar(ator, comando(acao, id, dados));
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  return body;
}

test('Valida datas impossíveis, limite de notas e campos externos sem gravar', async () => {
  const ator = { gestor: true, uid: 'fixture' };
  const base = { modo: 'entregas', meta: 2, prazo };
  for (const dados of [
    { ...base, prazo: '2030-02-30T09:30' }, { ...base, meta: 21 }, { ...base, meta: 0 },
    { ...base, uid: 'uid com espaço' }, { ...base, responsavel: 'campo-externo' }
  ]) {
    await assert.rejects(operarOrdem(null, ator, comando('aprovar', 'fixture', dados)), { status: 400 });
  }
});

test('Cotação, aprovação concorrente, atribuição e duas entregas sincronizam o rastreio privado', async () => {
  const p = await cotacao({ enviarOrcamento: false });
  const refGestor = doc(gestor.db, 'cotacoes', p.id);
  await assert.rejects(getDocFromServer(doc(publico.db, 'cotacoes', p.id)), { code: 'permission-denied' });
  const aprovacao = { modo: 'entregas', meta: 2, prazo };
  assert.equal((await chamar(gestor, comando('aprovar', p.id, aprovacao))).status, 409);
  await updateDoc(refGestor, { status: 'orcamento', etapaEm: serverTimestamp() });
  await assert.rejects(updateDoc(refGestor, { status: 'agendado', etapaEm: serverTimestamp() }), { code: 'permission-denied' });

  const duas = await Promise.all([chamar(gestor, comando('aprovar', p.id, aprovacao)), chamar(gestor, comando('aprovar', p.id, aprovacao))]);
  assert.deepEqual(duas.map(r => r.status), [200, 200]);
  assert.equal((await backend.db.collection('ordens').doc(p.id).collection('eventos').get()).size, 1);
  assert.equal((await getDocFromServer(refGestor)).data().ordemId, p.id);
  assert.equal((await lerOrdem(p.id)).rev, 1);
  assert.equal((await chamar(motorista, comando('atribuir', p.id, { uid: motorista.uid, rev: 1 }))).status, 403);
  assert.equal((await chamar(gestor, comando('atribuir', p.id, { uid: bloqueado.uid, rev: 1 }))).status, 409);

  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  const painel = await getDocsFromServer(query(collection(gestor.db, 'ordens'),
    where('status', '==', 'liberada'), orderBy('atualizadaEm', 'desc')));
  assert.ok(painel.docs.some(d => d.id === p.id));
  const r = await getDocsFromServer(query(collection(motorista.db, 'ordens'), where('responsavelUid', '==', motorista.uid)));
  assert.ok(r.docs.some(d => d.id === p.id));
  await assert.rejects(getDocFromServer(doc(colega.db, 'ordens', p.id)), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(motorista.db, 'ordens', p.id), { status: 'concluida' }), { code: 'permission-denied' });
  await assert.rejects(deleteDoc(refGestor), { code: 'permission-denied' });
  await assert.rejects(getDocsFromServer(collection(motorista.db, 'ordens', p.id, 'eventos')), { code: 'permission-denied' });

  assert.equal((await chamar(colega, comando('iniciar', p.id, { rev: 2 }))).status, 403);
  await ok(motorista, 'iniciar', p.id, { rev: 2 });
  await ok(motorista, 'atualizar', p.id, { rev: 3, nota: 'Observação operacional privada' });
  assert.equal((await chamar(motorista, comando('concluir', p.id, { rev: 4, nota: 'Ainda falta entrega' }))).status, 409);
  await ok(motorista, 'coletar', p.id, { rev: 4, chave: nota(1) });
  assert.equal((await chamar(motorista, comando('coletar', p.id, { rev: 5, chave: nota(1) }))).status, 409);
  await ok(motorista, 'coletar', p.id, { rev: 5, chave: nota(2) });
  await assert.rejects(updateDoc(doc(gestor.db, 'entregas', nota(1)), { status: 'entregue' }), { code: 'permission-denied' });
  assert.equal((await chamar(motorista, comando('entregar', p.id, { rev: 6, chave: nota(1), recebedor: 'Pessoa privada', foto, conferencia: 'camera' }))).status, 400);

  const entrega = chave => ({ rev: 6, chave, recebedor: 'Pessoa privada', foto, fotoNota: foto,
    conferencia: 'camera', lat: -3.1, lng: -60.01, precisao: 5 });
  const primeira = comando('entregar', p.id, entrega(nota(1)));
  const segunda = comando('entregar', p.id, entrega(nota(2)));
  const respostas = await Promise.all([chamar(motorista, primeira), chamar(motorista, segunda)]);
  assert.deepEqual(respostas.map(res => res.status).sort(), [200, 409]);
  const ganhou = respostas[0].ok ? primeira : segunda;
  const perdeu = respostas[0].ok ? segunda : primeira;
  const falta = ganhou.chave === nota(1) ? nota(2) : nota(1);
  assert.equal((await (await chamar(motorista, ganhou)).json()).repetida, true);
  assert.equal((await lerOrdem(p.id)).status, 'em_execucao');
  await ok(motorista, 'entregar', p.id, { ...entrega(falta), rev: 7 });
  assert.equal((await lerOrdem(p.id)).status, 'concluida');
  assert.equal((await getDocFromServer(refGestor)).data().status, 'concluida');
  const registrado = (await backend.db.doc(`entregas/${falta}`).get()).data();
  assert.equal(registrado.ordemId, p.id);
  assert.equal(registrado.lat, -3.1);
  assert.equal(registrado.recebedor, 'Pessoa privada');
  assert.equal(registrado.fotoNota, foto);
  assert.ok(registrado.entregueEm.toMillis() > 0);
  assert.equal((await chamar(gestor, comando('cancelar', p.id, { rev: 8, motivo: 'Encerrada' }))).status, 409);

  const historico = await getDocsFromServer(query(collection(gestor.db, 'ordens', p.id, 'eventos'), orderBy('rev')));
  assert.deepEqual(historico.docs.map(evento => {
    const d = evento.data();
    assert.equal(d.resultado, 'confirmado');
    assert.ok(d.criadoEm.toMillis() > 0);
    return [d.tipo, d.statusAnterior, d.statusPosterior, d.atorUid];
  }), [
    ['aprovar', null, 'triagem', gestor.uid],
    ['liberar', 'triagem', 'liberada', gestor.uid],
    ['iniciar', 'liberada', 'em_execucao', motorista.uid],
    ['atualizar', 'em_execucao', 'em_execucao', motorista.uid],
    ['coletar', 'em_execucao', 'em_execucao', motorista.uid],
    ['coletar', 'em_execucao', 'em_execucao', motorista.uid],
    ['entregar', 'em_execucao', 'em_execucao', motorista.uid],
    ['entregar', 'em_execucao', 'concluida', motorista.uid]
  ]);
  assert.equal(historico.docs.filter(evento => evento.id === ganhou.operacao).length, 1);
  assert.ok(historico.docs.every(evento => evento.id !== perdeu.operacao));

  const visual = await acompanharPedido({ protocolo: p.protocolo, token: p.token });
  assert.equal(visual.status, 200);
  assert.match(visual.headers.get('cache-control'), /no-store/);
  const exibido = await visual.json();
  assert.deepEqual(Object.keys(exibido).sort(), ['etapas', 'progresso', 'protocolo', 'servico', 'status']);
  assert.deepEqual(exibido.etapas.map(evento => evento.status), ['nova', 'triagem', 'liberada', 'em_execucao', 'concluida']);
  assert.deepEqual(exibido.progresso, { entregues: 2, total: 2 });
  assert.doesNotMatch(JSON.stringify(exibido), /privad|fixture|foto|recebedor|nota|assinatura/i);
});

test('Reatribuição muda todos os vínculos, bloqueio impede operação e cancelamento encerra entregas em rota', async () => {
  const p = await cotacao({ rastreio: false });
  await ok(gestor, 'aprovar', p.id, { modo: 'entregas', meta: 2, prazo });
  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  await ok(motorista, 'iniciar', p.id, { rev: 2 });
  await ok(motorista, 'coletar', p.id, { chave: nota(3), rev: 3 });
  await ok(gestor, 'reagendar', p.id, { prazo: '2030-07-30T13:00', rev: 4 });
  await ok(gestor, 'atribuir', p.id, { uid: colega.uid, rev: 5 });
  await assert.rejects(getDocFromServer(doc(motorista.db, 'entregas', nota(3))), { code: 'permission-denied' });
  const herdada = (await getDocFromServer(doc(colega.db, 'entregas', nota(3)))).data();
  assert.equal(herdada.coletadaPorUid, motorista.uid);
  await backend.db.doc(`equipe/${colega.uid}`).update({ ativo: false });
  try {
    await assert.rejects(getDocFromServer(doc(colega.db, 'ordens', p.id)), { code: 'permission-denied' });
    assert.equal((await chamar(colega, comando('coletar', p.id, { rev: 6, chave: nota(4) }))).status, 403);
    await ok(gestor, 'cancelar', p.id, { rev: 6, motivo: 'Cancelamento sintético' });
  } finally { await backend.db.doc(`equipe/${colega.uid}`).update({ ativo: true }); }
  assert.equal((await backend.db.doc(`entregas/${nota(3)}`).get()).data().status, 'cancelada');
  assert.equal((await lerOrdem(p.id)).status, 'cancelada');
  assert.equal((await acompanharPedido({ protocolo: p.protocolo, token: p.token })).status, 404);
});

test('Serviço não físico exige execução registrada e erro antes do commit não deixa ordem órfã', async () => {
  const p = await cotacao();
  const corpo = comando('aprovar', p.id, { modo: 'servico', meta: 0, prazo });
  const db = {
    doc: backend.db.doc.bind(backend.db),
    collection: backend.db.collection.bind(backend.db),
    runTransaction: trabalho => backend.db.runTransaction(async tx => {
      await trabalho(tx);
      throw new Error('Fixture: transação abortada antes do commit');
    })
  };
  const falha = ordens(() => ({ ...backend, db }));
  assert.equal((await chamar(gestor, corpo, falha)).status, 503);
  assert.equal(await lerOrdem(p.id), undefined);
  assert.equal((await backend.db.doc(`cotacoes/${p.id}`).get()).data().status, 'orcamento');
  assert.equal((await chamar(gestor, corpo)).status, 200);
  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  await ok(motorista, 'iniciar', p.id, { rev: 2 });
  assert.equal((await chamar(motorista, comando('coletar', p.id, { rev: 3, chave: nota(5) }))).status, 409);
  assert.equal((await chamar(motorista, comando('concluir', p.id, { rev: 3, nota: '   ' }))).status, 400);
  await ok(motorista, 'concluir', p.id, { rev: 3, nota: 'Serviço conferido no local' });
  assert.equal((await lerOrdem(p.id)).status, 'concluida');
  assert.equal((await (await acompanharPedido({ protocolo: p.protocolo, token: p.token })).json()).progresso, null);
});

test('Comprovante concorrente com reatribuição respeita a posse e preserva a autoria', async () => {
  const p = await cotacao();
  const chave = nota(6);
  await ok(gestor, 'aprovar', p.id, { modo: 'entregas', meta: 2, prazo });
  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  await ok(motorista, 'iniciar', p.id, { rev: 2 });
  await ok(motorista, 'coletar', p.id, { chave, rev: 3 });
  const [troca, registro] = await Promise.all([
    chamar(gestor, comando('atribuir', p.id, { uid: colega.uid, rev: 4 })),
    chamar(motorista, comando('entregar', p.id, { chave, rev: 4, foto, conferencia: 'digitada', recebedor: 'Fixture' }))
  ]);
  assert.equal(Number(troca.ok) + Number(registro.ok), 1);
  if (troca.ok) {
    assert.ok([403, 409].includes(registro.status));
    await ok(colega, 'entregar', p.id, { chave, rev: 5, foto, conferencia: 'digitada', recebedor: 'Fixture' });
  } else {
    assert.equal(troca.status, 409);
    await ok(gestor, 'atribuir', p.id, { uid: colega.uid, rev: 5 });
  }
  const registroFinal = (await backend.db.doc(`entregas/${chave}`).get()).data();
  assert.equal(registroFinal.uid, colega.uid);
  assert.equal(registroFinal.entreguePorUid, troca.ok ? colega.uid : motorista.uid);
  assert.equal((await lerOrdem(p.id)).entregues, 1);
  await assert.rejects(getDocFromServer(doc(motorista.db, 'entregas', chave)), { code: 'permission-denied' });
});

test('Agendamento legado migra e reverte com o mesmo ID antes da execução, sem perder o histórico', async () => {
  const p = await cotacao({ rastreio: false });
  const ref = doc(gestor.db, 'cotacoes', p.id);
  await updateDoc(ref, { status: 'agendado', agendadoPara: '2030-03-01T12:00', etapaEm: serverTimestamp() });
  const primeira = await ok(gestor, 'aprovar', p.id, { modo: 'servico', meta: 0, prazo });
  assert.equal(primeira.id, p.id);
  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  await ok(gestor, 'desvincular', p.id, { motivo: 'Retomar a programação anterior', rev: 2 });
  const legado = (await getDocFromServer(ref)).data();
  assert.equal(legado.status, 'agendado');
  assert.equal(legado.agendadoPara, '2030-03-01T12:00');
  assert.equal(legado.ordemId, undefined);
  assert.equal((await lerOrdem(p.id)).revertida, true);
  const nova = await ok(gestor, 'aprovar', p.id, { modo: 'servico', meta: 0, prazo });
  assert.equal(nova.id, p.id);
  assert.equal(nova.rev, 4);
  await ok(gestor, 'liberar', p.id, { uid: motorista.uid, rev: 4, motivo: 'Fixture urgente' });
  await ok(motorista, 'iniciar', p.id, { rev: 5 });
  assert.equal((await chamar(gestor, comando('desvincular', p.id, { motivo: 'Tarde demais', rev: 6 }))).status, 409);
  assert.equal((await backend.db.collection('ordens').doc(p.id).collection('eventos').get()).size, 6);
});

test('Rastreio exige prova e App Check, nega enumeração e reserva quota atomicamente', async () => {
  const p = await cotacao();
  const par = { protocolo: p.protocolo, token: p.token };
  assert.equal((await acompanharPedido(par, '192.0.2.5', { source: 'https://outra.example.test' })).status, 403);
  assert.equal((await acompanharPedido(par, '192.0.2.5', { check: 'outro-app' })).status, 401);
  for (const dados of [{ ...par, token: 'f'.repeat(64) }, { ...par, protocolo: 'MD-000000' }, { protocolo: p.protocolo }]) {
    const resp = await acompanharPedido(dados, '192.0.2.20');
    assert.equal(resp.status, 404);
    assert.deepEqual(await resp.json(), { erro: 'acompanhamento' });
  }
  const ip = '192.0.2.30';
  const janela = Math.floor(agora / 300000);
  await backend.db.doc(`_rastreioLimites/${janela}-${sha(ip)}`).set({ n: 19 });
  const result = await Promise.all([acompanharPedido(par, ip), acompanharPedido(par, ip)]);
  assert.deepEqual(result.map(r => r.status).sort(), [200, 429]);
});

test('Estimativas arredondam em centavos, preservam a versão e exigem aprovação explícita', async () => {
  const { orcamentos } = await import('../netlify/functions/orcamentos.mjs');
  const fn = orcamentos(() => backend);
  const enviar = (p, dados) => fn(request('/api/orcamentos', dados, { token: p.token }));
  const p = await cotacao({ enviarOrcamento: false });
  const tarifa = { base: '1,00', km: '0,01', kg: '0', m3: '0', hora: '0', taxas: '0,10', minimo: '1,25' };
  const configurar = { acao: 'configurar', servico: 'Coleta e Entrega', tarifa, versao: 0 };
  assert.equal((await enviar(motorista, configurar)).status, 403);
  const concorrentes = await Promise.all([enviar(gestor, configurar), enviar(gestor, configurar)]);
  assert.deepEqual(concorrentes.map(r => r.status).sort(), [200, 409]);
  const id = randomUUID();
  const estimar = { acao: 'estimar', cotacao: p.id, estimativa: id,
    dados: { distancia: '0,500', peso: '0', volume: '0', horas: '0', aplicarTaxas: true } };
  const resposta = await enviar(gestor, estimar);
  assert.equal(resposta.status, 200);
  const { versao, composicao } = await resposta.json();
  assert.equal(versao, 1);
  assert.equal(composicao.parcelas.distancia, 1);
  assert.equal(composicao.subtotal, 111);
  assert.equal(composicao.total, 125);
  assert.equal((await backend.db.doc('cotacoes/' + p.id).get()).data().status, 'nova');
  assert.equal((await enviar(gestor, { ...configurar, versao: 1 })).status, 200);
  assert.equal((await (await enviar(gestor, estimar)).json()).versao, 1);
  const aprovar = { acao: 'aprovar', cotacao: p.id, estimativa: id, valorManual: '2,01' };
  assert.equal((await enviar(gestor, aprovar)).status, 400);
  const aprovada = await enviar(gestor, { ...aprovar, motivo: 'Revisão sintética' });
  assert.equal(aprovada.status, 200);
  assert.equal((await aprovada.json()).total, 201);
  assert.equal((await backend.db.doc('cotacoes/' + p.id).get()).data().estimativaAprovada, id);
});

test('Tabela da MD sugere orçamento por peso e veículo, versiona a tabela e aprova pelo mesmo fluxo', async () => {
  const { orcamentos } = await import('../netlify/functions/orcamentos.mjs');
  const { calcularTabelaMD, TABELA_MD_PADRAO } = await import('../utils/tarifario-md.js');
  const fn = orcamentos(() => backend);
  const enviar = (p, dados) => fn(request('/api/orcamentos', dados, { token: p.token }));
  // Regras da planilha: R$ 80 até 10 kg, R$ 0,80 por kg excedente; carro dedicado por veículo.
  const total = d => calcularTabelaMD(TABELA_MD_PADRAO, d).total;
  assert.equal(total({ modalidade: 'distribuicao', peso: '8' }), 8000);
  assert.equal(total({ modalidade: 'distribuicao', peso: '50' }), 11200);
  assert.equal(total({ modalidade: 'distribuicao', peso: '10,5' }), 8040);
  assert.equal(total({ modalidade: 'dedicado', veiculo: 'fiorino', fimDeSemana: true }), 39710);
  assert.equal(total({ modalidade: 'dedicado', veiculo: 'truck', mercado: true }), 119500);
  assert.equal(total({ modalidade: 'container', cargaDescarga: true }), 249000);
  assert.equal(total({ modalidade: 'maoDeObra', ajudantes: 5 }), 90000);
  assert.throws(() => total({ modalidade: 'dedicado', veiculo: 'navio' }));

  const lida = await (await enviar(gestor, { acao: 'ler-md' })).json();
  assert.equal(lida.versao, 0);
  assert.equal(lida.tabela.distribuicao.minimo, 8000);
  assert.equal((await enviar(motorista, { acao: 'ler-md' })).status, 403);
  const p = await cotacao({ enviarOrcamento: false });
  const id = randomUUID();
  const estimar = { acao: 'estimar-md', cotacao: p.id, estimativa: id, dados: { modalidade: 'distribuicao', peso: '50' } };
  const r = await enviar(gestor, estimar);
  assert.equal(r.status, 200);
  const e = await r.json();
  assert.equal(e.modelo, 'md');
  assert.equal(e.composicao.total, 11200);
  assert.equal((await enviar(gestor, { ...estimar, estimativa: randomUUID(), dados: { modalidade: 'x' } })).status, 400);
  const nova = JSON.parse(JSON.stringify(lida.tabela));
  nova.distribuicao.minimo = 9000;
  assert.equal((await enviar(gestor, { acao: 'configurar-md', tabela: nova, versao: 0 })).status, 200);
  assert.equal((await enviar(gestor, { acao: 'configurar-md', tabela: nova, versao: 0 })).status, 409);
  assert.equal((await enviar(gestor, { acao: 'configurar-md', tabela: { ...nova, maoDeObra: {} }, versao: 1 })).status, 400);
  assert.equal((await (await enviar(gestor, { acao: 'ler-md' })).json()).tabela.distribuicao.minimo, 9000);
  const aprovada = await enviar(gestor, { acao: 'aprovar', cotacao: p.id, estimativa: id });
  assert.equal(aprovada.status, 200);
  assert.equal((await aprovada.json()).total, 11200);
  const depois = (await backend.db.doc('cotacoes/' + p.id).get()).data();
  assert.equal(depois.precoConfirmado, 112);
  assert.equal(depois.valor, undefined, 'valor só é gravado quando o orçamento é enviado ao cliente');
  assert.equal(depois.status, 'nova', 'aprovar não marca o orçamento como enviado ao cliente');
  // Depois de enviado ao cliente, o preço não pode mais ser trocado pela calculadora.
  await backend.db.doc('cotacoes/' + p.id).update({ status: 'orcamento', valor: 112 });
  const outra = await enviar(gestor, { acao: 'estimar-md', cotacao: p.id, estimativa: randomUUID(), dados: { modalidade: 'distribuicao', peso: '80' } });
  assert.equal(outra.status, 200);
  const tarde = await enviar(gestor, { acao: 'aprovar', cotacao: p.id, estimativa: (await outra.json()).id, vigente: depois.estimativaAprovada });
  assert.equal(tarde.status, 409);
  assert.equal((await backend.db.doc('cotacoes/' + p.id).get()).data().valor, 112);
});

test('Entregas concorrentes preservam a atribuição, recuperam falha parcial de objetos e geram PDF privado', async () => {
  const { comprovante } = await import('../netlify/functions/comprovante.mjs');
  const { adaptadorEvidencias } = await import('../netlify/functions/_evidencias.mjs');
  const { PDFDocument } = await import('pdf-lib');
  const p = await cotacao();
  await ok(gestor, 'aprovar', p.id, { modo: 'entregas', meta: 2, prazo });
  await ok(gestor, 'liberar', p.id, { rev: 1, uid: motorista.uid, motivo: 'Fixture urgente' });
  await ok(motorista, 'iniciar', p.id, { rev: 2 });
  await ok(motorista, 'coletar', p.id, { rev: 3, chave: nota(51) });
  await ok(motorista, 'coletar', p.id, { rev: 4, chave: nota(52) });
  const gravados = new Map();
  let falhar = true;
  const objetos = {
    async gravar(chave, bytes) {
      gravados.set(chave, bytes);
      if (falhar) { falhar = false; throw new Error('Falha sintética após escrita'); }
    },
    async ler(chave) { return gravados.get(chave); },
    async remover(chave) { gravados.delete(chave); }
  };
  const ops = ordens(() => ({ ...backend, objetos }));
  const pdf = comprovante(() => ({ ...backend, objetos }));
  const entregar = n => comando('entregar', p.id, {
    rev: 5, atribuicaoRev: 2, chave: nota(n), recebedor: 'Recebedor sintético', foto,
    conferencia: 'digitada', lat: -3.1, lng: -60.01, precisao: 5
  });
  const primeira = entregar(51);
  assert.equal((await chamar(motorista, primeira, ops)).status, 503);
  assert.equal((await backend.db.doc('entregas/' + primeira.chave).get()).data().status, 'rota');
  const segunda = entregar(52);
  assert.equal((await chamar(motorista, { ...segunda, atribuicaoRev: 1 }, ops)).status, 409);
  const confirmadas = await Promise.all([chamar(motorista, primeira, ops), chamar(motorista, segunda, ops)]);
  assert.deepEqual(confirmadas.map(r => r.status), [200, 200]);
  assert.equal((await (await chamar(motorista, primeira, ops)).json()).repetida, true);
  assert.equal(gravados.size, 2);
  assert.equal((await lerOrdem(p.id)).status, 'concluida');
  const getPDF = user => pdf(request('/api/comprovante', { id: p.id, chave: primeira.chave }, { token: user?.token }));
  assert.equal((await getPDF()).status, 401);
  assert.equal((await getPDF(colega)).status, 403);
  assert.equal((await getPDF(bloqueado)).status, 403);
  const documento = await getPDF(motorista);
  assert.equal(documento.status, 200);
  assert.equal(documento.headers.get('cache-control'), 'private, no-store');
  assert.equal((await PDFDocument.load(await documento.arrayBuffer())).getPageCount(), 1);
  const adapter = adaptadorEvidencias(backend.db, objetos);
  const nova = await adapter.reservar({ chave: nota(51), foto }, p.id, randomUUID());
  await objetos.gravar(nova.lote[0].chave, nova.lote[0].bytes);
  assert.equal(await adapter.limpar(nova.ref, () => Date.now() + 90000000), true);
  assert.equal(gravados.size, 2);
});

test('Rotas manuais e pendências respeitam versões, isolamento e deduplicação', async () => {
  const { rotas } = await import('../netlify/functions/rotas.mjs');
  const { avaliarPrazos, entregarAvisos } = await import('../netlify/functions/_avisos-operacionais.mjs');
  const fn = rotas(() => backend);
  const enviar = (p, dados) => fn(request('/api/rotas', dados, { token: p.token }));
  const p = await cotacao();
  const q = await cotacao();
  const filtro = { dia: prazo.slice(0, 10), uid: motorista.uid, regiao: 'Região sintética' };
  for (const ordem of [p, q]) {
    await ok(gestor, 'aprovar', ordem.id, { modo: 'entregas', meta: 1, prazo });
    await ok(gestor, 'liberar', ordem.id, { rev: 1, uid: motorista.uid, motivo: 'Fixture urgente' });
    await ok(gestor, 'reagendar', ordem.id, { rev: 2, prazo, regiao: filtro.regiao });
  }
  assert.equal((await enviar(motorista, { acao: 'listar', ...filtro })).status, 403);
  const rota = await (await enviar(gestor, { acao: 'listar', ...filtro })).json();
  assert.equal(rota.paradas.length, 2);
  const paradas = rota.paradas.reverse().map(({ id, rev }) => ({ id, rev }));
  const ordenar = { acao: 'salvar', ...filtro, paradas };
  const tentativas = await Promise.all([enviar(gestor, ordenar), enviar(gestor, ordenar)]);
  assert.deepEqual(tentativas.map(r => r.status).sort(), [200, 409]);
  assert.equal((await lerOrdem(paradas[0].id)).rotaPosicao, 0);
  const { pendenciasOperacionais } = await import('../netlify/functions/pendencias-operacionais.mjs');
  const pendencias = pendenciasOperacionais(() => backend);
  const whatsapp = acao => pendencias(request('/api/pendencias-operacionais', { acao, ordem: p.id }, { token: gestor.token }));
  assert.equal((await whatsapp('confirmada')).status, 409);
  assert.match((await (await whatsapp('preparada')).json()).url, /^\/simular\/whatsapp\//);
  assert.equal((await (await whatsapp('enviada')).json()).estado, 'enviada');
  assert.equal((await (await whatsapp('confirmada')).json()).estado, 'confirmada');
  const caixa = db => doc(db, 'avisosEquipe', motorista.uid, 'ordens', p.id);
  assert.equal((await getDocFromServer(caixa(motorista.db))).data().tipo, 'status');
  await assert.rejects(getDocFromServer(caixa(colega.db)), { code: 'permission-denied' });
  const horario = Date.parse(prazo + ':00-04:00');
  assert.ok(await avaliarPrazos(backend.db, horario - 60000) >= 2);
  assert.equal(await avaliarPrazos(backend.db, horario - 60000), 0);
  assert.ok(await avaliarPrazos(backend.db, horario + 60000) >= 2);
  assert.equal((await getDocFromServer(caixa(motorista.db))).data().tipo, 'atraso');
  const chamados = [];
  const disparar = async ({ tag }, tipo) => { chamados.push([tag, tipo]); return { enviados: 1 }; };
  await Promise.all([entregarAvisos(backend.db, disparar), entregarAvisos(backend.db, disparar)]);
  while (await entregarAvisos(backend.db, disparar)) { /* drena lotes da suíte */ }
  assert.equal(chamados.filter(([id, tipo]) => id === p.id && tipo === 'atraso').length, 1);
});

test('Ordem nasce na conferência do escritório, vai para aprovação, pode ser devolvida e só então é liberada', async () => {
  const triagista = await cliente('integracao-triagista', { funcao: 'Auxiliar administrativo' });
  const ajudante = await cliente('integracao-ajudante', { funcao: 'Ajudante' });
  const a = await cotacao();
  await ok(gestor, 'aprovar', a.id, { modo: 'entregas', meta: 1, prazo });
  const nascida = await lerOrdem(a.id);
  assert.equal(nascida.status, 'triagem');
  assert.equal(nascida.responsavelUid, triagista.uid, 'o escritório recebe a conferência automaticamente');
  assert.equal(nascida.cliente.nome, 'Cliente interno');
  assert.equal((await backend.db.doc(`avisosEquipe/${triagista.uid}/ordens/${a.id}`).get()).data().tipo, 'triagem');
  assert.equal((await backend.db.doc(`cotacoes/${a.id}`).get()).data().status, 'agendado');
  // O escritório lê a própria ordem; o motorista ainda não.
  assert.ok((await getDocFromServer(doc(triagista.db, 'ordens', a.id))).exists());
  await assert.rejects(getDocFromServer(doc(motorista.db, 'ordens', a.id)), { code: 'permission-denied' });
  // Execução não confere, escritório não executa.
  assert.equal((await chamar(gestor, comando('atribuir', a.id, { uid: motorista.uid, rev: 1 }))).status, 409);
  assert.equal((await chamar(motorista, comando('enviar', a.id, { itens: [nota(20)], conferencia: { cliente: true, rota: true, itens: true }, rev: 1 }))).status, 403);
  const conferencia = { cliente: true, rota: true, itens: true };
  assert.equal((await chamar(triagista, comando('enviar', a.id, { itens: [nota(20)], conferencia: { ...conferencia, rota: false }, rev: 1 }))).status, 400);
  assert.equal((await chamar(triagista, comando('enviar', a.id, { itens: [], conferencia, rev: 1 }))).status, 400);
  await ok(triagista, 'enviar', a.id, { itens: [nota(20)], conferencia, rev: 1 });
  let o = await lerOrdem(a.id);
  assert.equal(o.status, 'aprovacao');
  assert.equal(o.responsavelUid, null);
  assert.equal(o.triagistaUid, triagista.uid);
  assert.deepEqual(o.itensPrevistos.map(i => i.chave), [nota(20)]);
  assert.ok(o.marcos.triadaEm.toMillis() > 0);
  await assert.rejects(getDocFromServer(doc(triagista.db, 'ordens', a.id)), { code: 'permission-denied' });
  // Só a Gestão aprova ou devolve; devolver exige motivo e volta para quem conferiu.
  assert.equal((await chamar(triagista, comando('liberar', a.id, { uid: motorista.uid, rev: 2 }))).status, 403);
  assert.equal((await chamar(gestor, comando('devolver', a.id, { motivo: '', rev: 2 }))).status, 400);
  await ok(gestor, 'devolver', a.id, { motivo: 'Falta a segunda nota', rev: 2 });
  o = await lerOrdem(a.id);
  assert.equal(o.status, 'triagem');
  assert.equal(o.responsavelUid, triagista.uid);
  assert.equal(o.devolucoes, 1);
  assert.equal(o.ultimaDevolucao.motivo, 'Falta a segunda nota');
  assert.equal((await backend.db.doc(`avisosEquipe/${triagista.uid}/ordens/${a.id}`).get()).data().tipo, 'devolucao');
  await ok(triagista, 'enviar', a.id, { itens: [nota(20), nota(21)], conferencia, rev: 3 });
  assert.equal((await chamar(gestor, comando('liberar', a.id, { uid: triagista.uid, rev: 4 }))).status, 409);
  await ok(gestor, 'liberar', a.id, { uid: motorista.uid, rev: 4 });
  o = await lerOrdem(a.id);
  assert.equal(o.status, 'liberada');
  assert.equal(o.meta, 2);
  assert.equal(o.motoristaUid, motorista.uid);
  assert.equal(o.override, false);
  assert.ok(o.marcos.aprovadaEm.toMillis() > 0);
  assert.equal((await backend.db.doc(`avisosEquipe/${motorista.uid}/ordens/${a.id}`).get()).data().tipo, 'atribuicao');
  // O motorista bipa só as notas conferidas.
  await ok(motorista, 'iniciar', a.id, { rev: 5 });
  assert.equal((await chamar(motorista, comando('coletar', a.id, { chave: nota(22), rev: 6 }))).status, 409);
  await ok(motorista, 'coletar', a.id, { chave: nota(20), rev: 6 });
  // O cliente não vê a conferência nem a devolução.
  const visto = await (await acompanharPedido({ protocolo: a.protocolo, token: a.token }, '192.0.2.77')).json();
  assert.deepEqual(visto.etapas.map(e => e.status), ['nova', 'triagem', 'liberada', 'em_execucao']);
  const tipos = (await backend.db.collection(`ordens/${a.id}/eventos`).orderBy('rev').get()).docs.map(d => d.data().tipo);
  assert.deepEqual(tipos, ['aprovar', 'enviar', 'devolver', 'enviar', 'liberar', 'iniciar', 'coletar']);

  // Override de urgência: pula a conferência, com motivo; Mão de obra pode ir para o ajudante.
  const b = await cotacao();
  await ok(gestor, 'aprovar', b.id, { modo: 'servico', meta: 0, prazo });
  assert.equal((await chamar(gestor, comando('liberar', b.id, { uid: ajudante.uid, rev: 1 }))).status, 400);
  await ok(gestor, 'liberar', b.id, { uid: ajudante.uid, rev: 1, motivo: 'Cliente pediu para hoje' });
  o = await lerOrdem(b.id);
  assert.equal(o.status, 'liberada');
  assert.equal(o.override, true);
  assert.equal(o.overrideMotivo, 'Cliente pediu para hoje');

  // A Gestão desliga a conferência de alguém: as próximas ordens ficam sem conferente (Gestão escolhe).
  const { definirTriagem } = await import('../netlify/functions/equipe-triagem.mjs');
  assert.deepEqual(await definirTriagem(backend, { uid: triagista.uid, podeTriar: false }), { uid: triagista.uid, podeTriar: false });
  await assert.rejects(definirTriagem(backend, { uid: triagista.uid, podeTriar: 'sim' }), { status: 400 });
  const c = await cotacao();
  await ok(gestor, 'aprovar', c.id, { modo: 'servico', meta: 0, prazo });
  assert.equal((await lerOrdem(c.id)).responsavelUid, null);
  await definirTriagem(backend, { uid: triagista.uid, podeTriar: true });
  await ok(gestor, 'atribuir', c.id, { uid: triagista.uid, rev: 1 });
  assert.equal((await lerOrdem(c.id)).triagistaUid, triagista.uid);
});

test('Dono encerra ordem que não fechou sozinha, reabre depois de cancelar e corrige o valor cobrado', async () => {
  const a = await cotacao();
  await ok(gestor, 'aprovar', a.id, { modo: 'servico', meta: 0, prazo });
  await ok(gestor, 'liberar', a.id, { uid: motorista.uid, rev: 1, motivo: 'Fixture urgente' });
  assert.equal((await chamar(motorista, comando('encerrar', a.id, { nota: 'x', rev: 2 }))).status, 403);
  assert.equal((await chamar(gestor, comando('encerrar', a.id, { nota: '', rev: 2 }))).status, 400);
  await ok(gestor, 'encerrar', a.id, { nota: 'Serviço feito, funcionário esqueceu de concluir', rev: 2 });
  assert.equal((await lerOrdem(a.id)).status, 'concluida');
  assert.equal((await backend.db.doc(`cotacoes/${a.id}`).get()).data().status, 'concluida');
  const refA = doc(gestor.db, 'cotacoes', a.id);
  await updateDoc(refA, { valor: 350 });
  assert.equal((await backend.db.doc(`cotacoes/${a.id}`).get()).data().valor, 350);
  await assert.rejects(updateDoc(refA, { status: 'cancelada', etapaEm: serverTimestamp() }), { code: 'permission-denied' });

  const b = await cotacao();
  await ok(gestor, 'aprovar', b.id, { modo: 'servico', meta: 0, prazo });
  assert.equal((await chamar(gestor, comando('reabrir', b.id, { motivo: 'cedo demais', rev: 1 }))).status, 409);
  await ok(gestor, 'cancelar', b.id, { motivo: 'Modo errado', rev: 1 });
  assert.equal((await backend.db.doc(`cotacoes/${b.id}`).get()).data().status, 'cancelada');
  await ok(gestor, 'reabrir', b.id, { motivo: 'Cancelei por engano', rev: 2 });
  const reaberto = (await backend.db.doc(`cotacoes/${b.id}`).get()).data();
  assert.equal(reaberto.status, 'orcamento');
  assert.equal(reaberto.ordemId, undefined);
  const refeita = await ok(gestor, 'aprovar', b.id, { modo: 'servico', meta: 0, prazo });
  assert.equal(refeita.status, 'triagem');
  assert.equal((await backend.db.doc(`cotacoes/${b.id}`).get()).data().ordemId, b.id);
});
