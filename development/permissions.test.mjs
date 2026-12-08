import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  getFirestore, query, serverTimestamp, setDoc, updateDoc, where
} from 'firebase/firestore';
import { authPort, firestorePort, host, projectId, requireEmulators } from './isolation.mjs';

requireEmulators();
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const active = 'fixture-active';
const blocked = 'fixture-blocked';
const coworker = 'fixture-coworker';
const cnpj = '00000000000000';
const chave = numero => '000000' + cnpj + String(numero).padStart(24, '0');
const foto = 'data:image/jpeg;base64,/9j/2Q==';
const day = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Manaus' }).format(new Date());
const quote = (overrides = {}) => ({
  nome: 'Pessoa fictícia', contato: '', servico: 'Coleta e Entrega', origem: '', destino: '',
  descricao: 'Cotação sintética', status: 'nova', fonte: 'site', createdAt: serverTimestamp(),
  ...overrides
});
const point = (uid = active, overrides = {}) => ({
  uid, nome: uid, tipo: 'entrada', foto, dia: day(), createdAt: serverTimestamp(), ...overrides
});
const shipment = (id, uid = active, overrides = {}) => ({
  uid, nome: uid, chave: id, cnpj, numero: '1', serie: '1', status: 'rota',
  dia: day(), coletadaEm: serverTimestamp(), ...overrides
});
const receipt = (overrides = {}) => ({
  status: 'entregue', foto, recebedor: 'Pessoa fictícia',
  diaEntrega: day(), entregueEm: serverTimestamp(), ...overrides
});

let env;
const anonymous = () => env.unauthenticatedContext().firestore();
const member = uid => env.authenticatedContext(uid, { email: `${uid}@example.test` }).firestore();
const admin = (verified, mdAdmin = true) => env.authenticatedContext('fixture-admin', {
  email: 'fixture-admin@example.test', email_verified: verified, mdAdmin
}).firestore();
const get = (db, path) => getDocFromServer(doc(db, path));
const put = (db, path, data) => setDoc(doc(db, path), data);
const patch = (db, path, data) => updateDoc(doc(db, path), data);
const del = (db, path) => deleteDoc(doc(db, path));

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host, port: firestorePort, rules } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      put(db, 'config/site', { rotulo: 'Configuração fictícia' }),
      put(db, 'cotacoes/existente', quote()),
      ...[active, blocked, coworker].flatMap((uid, index) => [
        put(db, `equipe/${uid}`, { nome: uid, ativo: uid !== blocked }),
        put(db, `ponto/${uid}`, point(uid)),
        put(db, `entregas/${chave(index)}`, shipment(chave(index), uid))
      ])
    ]);
  });
});
after(async () => env?.cleanup());

for (const [role, context] of [
  ['Visitante', anonymous],
  ['Cliente autenticado sem vínculo', () => member('fixture-client')],
  ['Funcionário ativo', () => member(active)],
  ['Funcionário bloqueado', () => member(blocked)],
  ['Usuário não autorizado', () => member('fixture-unrelated')]
]) {
  test(`${role}: configuração pública e criação de cotação, isolamento dos dados privados`, async () => {
    const db = context();
    await assertSucceeds(get(db, 'config/site'));
    await assertSucceeds(put(db, 'cotacoes/nova', quote({ fonte: role === 'Visitante' ? 'site' : 'app' })));
    await assertFails(get(db, 'cotacoes/existente'));
    await assertFails(getDocsFromServer(collection(db, 'cotacoes')));
    await assertFails(patch(db, 'cotacoes/nova', { notas: 'restrito' }));
    await assertFails(del(db, 'cotacoes/nova'));
    await assertFails(put(db, 'config/site', { rotulo: 'restrito' }));
    await assertFails(get(db, `equipe/${coworker}`));
    await assertFails(get(db, `ponto/${coworker}`));
    await assertFails(get(db, `entregas/${chave(2)}`));
    await assertFails(put(db, `equipe/${coworker}`, { ativo: true }));
    await assertFails(patch(db, `entregas/${chave(2)}`, receipt()));
  });
}

test('Anônimo e usuários sem vínculo não registram ponto ou entrega', async () => {
  for (const db of [anonymous(), member('fixture-client'), member('fixture-unrelated')]) {
    await assertFails(put(db, 'ponto/novo', point()));
    await assertFails(put(db, `entregas/${chave(3)}`, shipment(chave(3))));
    await assertFails(get(db, `equipe/${active}`));
  }
});

test('Cotação rejeita campos extras, opções inválidas, tamanho excessivo e horário do cliente', async () => {
  const db = anonymous();
  for (const data of [
    { notas: 'restrito' }, { status: 'concluida' }, { servico: 'inexistente' },
    { descricao: '' }, { detalhes: [] }, { nome: 'x'.repeat(121) }, { createdAt: new Date(0) }
  ]) await assertFails(put(db, 'cotacoes/invalida', quote(data)));
});

test('Funcionário ativo acessa os próprios registros e consulta apenas por UID', async () => {
  const db = member(active);
  await assertSucceeds(get(db, `equipe/${active}`));
  await assertSucceeds(get(db, `ponto/${active}`));
  await assertSucceeds(get(db, `entregas/${chave(0)}`));
  for (const name of ['ponto', 'entregas']) {
    const records = collection(db, name);
    const result = await assertSucceeds(getDocsFromServer(query(records, where('uid', '==', active))));
    assert.equal(result.size, 1);
    await assertFails(getDocsFromServer(records));
  }
  await assertFails(patch(db, `equipe/${active}`, { ativo: false }));
});

test('Funcionário ativo cria ponto próprio, sem editar, apagar ou atribuir a terceiros', async () => {
  const db = member(active);
  await assertSucceeds(put(db, 'ponto/novo', point()));
  await assertFails(patch(db, 'ponto/novo', { tipo: 'saida' }));
  await assertFails(del(db, 'ponto/novo'));
  await assertFails(put(db, 'ponto/outro', point(coworker)));
  for (const data of [
    { nome: coworker }, { dia: '2000-01-01' }, { tipo: 'pausa' }, { lat: 1 },
    { lat: 91, lng: 0, precisao: 1 }, { foto: 'https://example.test/foto.jpg' }
  ]) await assertFails(put(db, 'ponto/invalido', point(active, data)));
});

test('Funcionário ativo cria entrega e confirma uma vez com a evidência exigida', async () => {
  const db = member(active);
  const id = chave(3);
  const path = `entregas/${id}`;
  await assertFails(put(db, 'entregas/chave-invalida', shipment('chave-invalida')));
  await assertFails(put(db, path, shipment(id, coworker)));
  await assertFails(put(db, path, shipment(id, active, { cnpj: '11111111111111' })));
  await assertSucceeds(put(db, path, shipment(id)));
  await assertFails(patch(db, path, receipt({ uid: coworker })));
  await assertFails(patch(db, path, receipt({ conferencia: 'camera' })));
  await assertFails(patch(db, path, receipt({ recebedor: '' })));
  await assertSucceeds(patch(db, path, receipt({ conferencia: 'camera', fotoNota: foto })));
  await assertFails(patch(db, path, receipt({ recebedor: 'Mudança posterior' })));
  await assertFails(del(db, path));
});

test('Funcionário bloqueado lê seu perfil e perde acesso operacional', async () => {
  const db = member(blocked);
  await assertSucceeds(get(db, `equipe/${blocked}`));
  await assertFails(get(db, `ponto/${blocked}`));
  await assertFails(get(db, `entregas/${chave(1)}`));
  await assertFails(getDocsFromServer(query(collection(db, 'ponto'), where('uid', '==', blocked))));
  await assertFails(getDocsFromServer(query(collection(db, 'entregas'), where('uid', '==', blocked))));
  await assertFails(put(db, 'ponto/bloqueado', point(blocked)));
  await assertFails(put(db, `entregas/${chave(3)}`, shipment(chave(3), blocked)));
  await assertFails(patch(db, `entregas/${chave(1)}`, receipt()));
  await assertFails(patch(db, `equipe/${blocked}`, { ativo: true }));
});

test('Administrador consulta coleções privadas e gerencia pedidos, configuração e equipe', async () => {
  const db = admin(true);
  for (const name of ['cotacoes', 'equipe', 'ponto', 'entregas', 'config']) {
    const records = await assertSucceeds(getDocsFromServer(collection(db, name)));
    assert.ok(records.size > 0);
  }
  await assertSucceeds(patch(db, 'cotacoes/existente', { status: 'orcamento', etapaEm: serverTimestamp() }));
  await assertFails(patch(db, 'cotacoes/existente', { valor: -1 }));
  await assertFails(patch(db, 'cotacoes/existente', { nome: 'alteração fora do contrato' }));
  await assertSucceeds(put(db, 'config/site', { rotulo: 'Configuração atualizada' }));
  await assertSucceeds(patch(db, `equipe/${active}`, { ativo: false }));
  await assertFails(get(member(active), `ponto/${active}`));
  await assertFails(put(db, 'equipe/conta-sem-auth', { ativo: true, nome: 'Fixture' }));
  await assertFails(patch(db, `equipe/${active}`, { funcao: 'Administrador' }));
  await assertFails(get(db, '_push/inscricoes'));
  await assertFails(put(db, '_pushDispatches/id', { estado: 'finalizado' }));
  await assertFails(put(db, '_equipeCadastro/id', { etapa: 'concluido' }));
  await assertSucceeds(del(db, `ponto/${active}`));
  await assertSucceeds(del(db, 'cotacoes/existente'));
  await assertFails(put(db, 'fora-do-contrato/teste', { fixture: true }));
});

test('Admin sem e-mail verificado ou sem claim não acessa dados administrativos', async () => {
  for (const db of [admin(false), admin(true, false), admin(true, 'true')]) {
    await assertFails(get(db, 'cotacoes/existente'));
    await assertFails(put(db, 'config/site', { rotulo: 'restrito' }));
  }
});

test('Cotação valida prova imutável, transições, timestamp e campos sensíveis', async () => {
  const db = admin(true);
  const cotacao = 'cotacoes/00000000000000000003';
  const hash = 'a'.repeat(64);
  await assertFails(put(anonymous(), cotacao, quote({ protocolo: 'MD-000003', alertaHash: 'incorreto' })));
  await assertFails(put(anonymous(), cotacao, quote({ protocolo: 'MD-000001', alertaHash: hash })));
  await assertFails(put(anonymous(), cotacao, quote({ alertaHash: hash })));
  await assertSucceeds(put(anonymous(), cotacao, quote({ protocolo: 'MD-000003', alertaHash: hash })));
  await assertFails(patch(db, cotacao, { alertaHash: 'b'.repeat(64) }));
  await assertFails(patch(db, cotacao, { status: 'concluida', etapaEm: serverTimestamp() }));
  await assertFails(patch(db, cotacao, { status: 'orcamento' }));
  await assertFails(patch(db, cotacao, { etapaEm: serverTimestamp() }));
  await assertFails(patch(db, cotacao, { status: 'orcamento', etapaEm: new Date(0) }));
  await assertFails(patch(db, cotacao, { agendadoPara: '2030-00-99T26:11' }));
  await assertFails(patch(db, cotacao, { posVenda: true }));
  for (const status of ['orcamento', 'agendado', 'andamento', 'concluida']) {
    await assertSucceeds(patch(db, cotacao, { status, etapaEm: serverTimestamp() }));
  }
  await assertSucceeds(patch(db, cotacao, { posVenda: true }));
  await assertFails(patch(db, cotacao, { status: 'nova', etapaEm: serverTimestamp() }));
});

test('Documentos legados aceitam edição independente e cancelamento pode ser reaberto', async () => {
  const db = admin(true);
  const path = 'cotacoes/legado';
  await env.withSecurityRulesDisabled(context => put(context.firestore(), path, { ...quote(), agendadoPara: 'formato antigo' }));
  await assertSucceeds(patch(db, path, { notas: 'anotação' }));
  await assertSucceeds(patch(db, path, { status: 'cancelada', etapaEm: serverTimestamp() }));
  await assertSucceeds(patch(db, path, { status: 'nova', etapaEm: serverTimestamp() }));
});

test('Auth emulado: login, senha incorreta, isolamento por UID e perda do acesso autenticado ao sair', async () => {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId }, 'fixture-auth');
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${host}:${authPort}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, firestorePort);
  try {
    const email = `fixture-${crypto.randomUUID()}@example.test`;
    const password = 'senha-ficticia-local';
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    const path = `equipe/${user.uid}`;
    await env.withSecurityRulesDisabled(context => put(context.firestore(), path, { ativo: true, nome: 'Fixture Auth' }));
    await signOut(auth);
    await assertFails(get(db, path));
    await assert.rejects(signInWithEmailAndPassword(auth, email, 'senha-incorreta'),
      error => ['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(error.code));
    const session = await signInWithEmailAndPassword(auth, email, password);
    assert.equal(session.user.uid, user.uid);
    assert.ok((await assertSucceeds(get(db, path))).exists());
    await assertFails(get(db, `equipe/${coworker}`));
    await signOut(auth);
    await assertFails(get(db, path));
  } finally {
    await deleteApp(app);
  }
});
