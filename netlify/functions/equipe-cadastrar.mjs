import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

const funcoes = new Set([
  'Motorista de carro leve', 'Motorista de caminhão truck', 'Ajudante',
  'Auxiliar administrativo', 'Assistente administrativo',
  // Nomes antigos continuam aceitos para não quebrar cadastros e telas já abertas.
  'Motorista', 'Escritório', 'Outro'
]);

function validarCadastro(body) {
  const { usuario, senha, funcao, operacao } = body;
  const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
  if (!Object.keys(body).every(k => ['usuario', 'senha', 'funcao', 'operacao', 'nome'].includes(k)) ||
      typeof usuario !== 'string' || !/^[a-z0-9._-]{3,30}$/.test(usuario) ||
      nome.length < 1 || nome.length > 120 || !funcoes.has(funcao) ||
      typeof senha !== 'string' || senha.length < 6 || Buffer.byteLength(senha) > 128 ||
      typeof operacao !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operacao)) {
    throw new HttpError(400, 'dados-cadastro');
  }
  return { usuario, nome, funcao, operacao, senha };
}

async function contaDesativada(auth, uid, email, senha) {
  let user;
  try { user = await auth.getUser(uid); } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    try {
      user = await auth.createUser({ uid, email, password: senha, disabled: true });
    } catch (createError) {
      if (!['auth/uid-already-exists', 'auth/email-already-exists'].includes(createError.code)) throw createError;
      // Outra execução da mesma operação pode ter criado este UID. Nunca adota conta por e-mail.
      user = await auth.getUser(uid).catch(error => {
        if (error.code === 'auth/user-not-found') throw new HttpError(409, 'usuario-existente');
        throw error;
      });
    }
  }
  if (user.email !== email || Object.keys(user.customClaims || {}).length) throw new HttpError(409, 'identidade-existente');
  return user;
}

export async function cadastrar({ db, auth, equipeDominio = '@equipe.example.test' }, body) {
  const { usuario, nome, funcao, operacao, senha } = validarCadastro(body);
  const uid = 'md-equipe-' + createHash('sha256').update(usuario).digest('hex');
  const email = usuario + equipeDominio;
  const ref = db.doc(`_equipeCadastro/${uid}`);
  const perfil = db.doc(`equipe/${uid}`);
  const estado = await db.runTransaction(async tx => {
    const [job, pessoa] = await tx.getAll(ref, perfil);
    if (!job.exists) {
      if (pessoa.exists) throw new HttpError(409, 'usuario-existente');
      tx.create(ref, { operacao, nome, funcao, usuario, etapa: 'reservado', criadoEm: FieldValue.serverTimestamp() });
      return 'reservado';
    }
    const d = job.data();
    if (d.operacao !== operacao || d.nome !== nome || d.funcao !== funcao) {
      throw new HttpError(409, 'usuario-existente-ou-pendente');
    }
    if (d.etapa !== 'reservado' && !pessoa.exists) throw new HttpError(409, 'cadastro-requer-reconciliacao');
    return d.etapa;
  });
  if (estado === 'concluido') return { uid };

  // A conta nasce desativada. Falha na escrita mantém a reserva e a conta inoperante para retomada.
  let user;
  if (estado === 'reservado') {
    user = await contaDesativada(auth, uid, email, senha);
  } else {
    user = await auth.getUser(uid);
    if (user.email !== email || Object.keys(user.customClaims || {}).length) throw new HttpError(409, 'identidade-existente');
  }
  await db.runTransaction(async tx => {
    const [job, pessoa] = await tx.getAll(ref, perfil);
    if (job.data()?.etapa !== 'reservado') return;
    if (!user.disabled || pessoa.exists) throw new HttpError(409, 'cadastro-requer-reconciliacao');
    tx.create(perfil, { nome, funcao, usuario, ativo: false, provisionando: true, criadoEm: FieldValue.serverTimestamp() });
    tx.update(ref, { etapa: 'perfil' });
  });
  // Com perfil durável, uma falha na ativação mantém a conta desativada e permite retomada.
  if (user.disabled) {
    const pessoa = await perfil.get();
    if (pessoa.data()?.provisionando === true) await auth.updateUser(uid, { disabled: false });
    else if ((await ref.get()).data()?.etapa !== 'concluido') throw new HttpError(409, 'cadastro-requer-reconciliacao');
  }
  await db.runTransaction(async tx => {
    const [job, pessoa] = await tx.getAll(ref, perfil);
    if (job.data()?.etapa === 'concluido') return;
    if (job.data()?.etapa !== 'perfil' || pessoa.data()?.provisionando !== true || pessoa.data()?.ativo !== false) {
      throw new HttpError(409, 'cadastro-requer-reconciliacao');
    }
    tx.update(perfil, { ativo: true, provisionando: FieldValue.delete() });
    tx.update(ref, { etapa: 'concluido' });
  });
  return { uid };
}

export function equipeCadastrar(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const services = getServices();
    validarOrigem(req, services.origin);
    await verificarDono(req, services.auth);
    return resposta(200, await cadastrar(services, await corpoJson(req)));
  });
}

export default equipeCadastrar();
export const config = { path: '/api/equipe-cadastrar' };
