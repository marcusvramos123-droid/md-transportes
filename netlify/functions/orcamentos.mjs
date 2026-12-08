import { FieldValue } from 'firebase-admin/firestore';
import { CATALOGO } from '../../services/catalogo.js';
import { calcularEstimativa, CAMPOS_TARIFA, decimalInteiro, LIMITE_CENTAVOS } from '../../utils/orcamento.js';
import { chaveOrdemValida } from './_ordens.mjs';
import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

const agora = FieldValue.serverTimestamp;
const permitidos = new Set(CATALOGO.map(s => s.opt));
const erro = (codigo, status = 400) => { throw new HttpError(status, codigo); };
const idValido = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

function converter(valor) {
  try { return decimalInteiro(valor, 2, LIMITE_CENTAVOS); }
  catch { erro('valor-monetario'); }
}

async function executar(db, uid, b) {
  const atual = db.doc('_tarifas/atual');
  if (b.acao === 'ler') return { tabela: (await atual.get()).data() || { versao: 0, servicos: {} } };

  if (b.acao === 'configurar') {
    if (!permitidos.has(b.servico) || !Number.isSafeInteger(b.versao) || b.versao < 0) erro('configuracao');
    const tarifa = Object.fromEntries(CAMPOS_TARIFA.map(k => [k, converter(b.tarifa?.[k])]));
    return db.runTransaction(async tx => {
      const antes = (await tx.get(atual)).data() || { versao: 0, servicos: {} };
      if (antes.versao !== b.versao) erro('tarifa-desatualizada', 409);
      const versao = antes.versao + 1;
      const tabela = { versao, servicos: { ...antes.servicos, [b.servico]: tarifa }, editadoPor: uid, criadoEm: agora() };
      tx.create(db.doc(`_tarifaVersoes/${versao}`), tabela);
      tx.set(atual, tabela);
      return { versao };
    });
  }
  if (!['estimar', 'aprovar', 'historico'].includes(b.acao) || !chaveOrdemValida(b.cotacao)) erro('cotacao');
  const cotacao = db.doc(`cotacoes/${b.cotacao}`);
  const estimativas = cotacao.collection('estimativas');
  if (b.acao === 'historico') {
    const proposta = await cotacao.get();
    if (!proposta.exists) erro('cotacao', 404);
    const snap = await estimativas.orderBy('criadaEm', 'desc').limit(20).get();
    return { vigente: proposta.data().estimativaAprovada || null, registros: snap.docs.map(d => ({ id: d.id, ...d.data() })) };
  }
  if (!idValido(b.estimativa)) erro('estimativa');
  const ref = estimativas.doc(b.estimativa);
  if (b.acao === 'estimar') {
    return db.runTransaction(async tx => {
      const [proposta, config, anterior] = await tx.getAll(cotacao, atual, ref);
      if (!proposta.exists) erro('cotacao', 404);
      if (anterior.exists) return { id: anterior.id, ...anterior.data(), repetida: true };
      const servico = proposta.data().servico;
      const tabela = config.data();
      const tarifa = tabela?.servicos[servico];
      if (!tarifa) erro('tarifa-ausente', 409);
      let composicao;
      try { composicao = calcularEstimativa(tarifa, b.dados); }
      catch { erro('medidas-ou-total'); }
      const estimativa = { servico, versao: tabela.versao, tarifa, composicao, estado: 'estimada', criadaPor: uid, criadaEm: agora() };
      tx.create(ref, estimativa);
      return { id: ref.id, ...estimativa };
    });
  }

  const manual = b.valorManual == null || b.valorManual === '' ? null : converter(b.valorManual);
  const motivo = typeof b.motivo === 'string' && b.motivo.length <= 500 ? b.motivo.trim() : '';
  return db.runTransaction(async tx => {
    const [proposta, estimativa] = await tx.getAll(cotacao, ref);
    if (!proposta.exists || !estimativa.exists) erro('estimativa', 404);
    const d = proposta.data(), e = estimativa.data();
    if (e.estado === 'aprovada') {
      if (d.estimativaAprovada !== ref.id || e.totalAprovado !== (manual ?? e.composicao.total)) erro('estimativa-ja-aprovada', 409);
      return { total: e.totalAprovado, repetida: true };
    }
    if (d.ordemId || !['nova', 'orcamento'].includes(d.status) || d.servico !== e.servico) erro('cotacao-fora-da-revisao', 409);
    if ((d.estimativaAprovada || null) !== (b.vigente || null)) erro('aprovacao-desatualizada', 409);
    const total = manual ?? e.composicao.total;
    if (total !== e.composicao.total && !motivo) erro('motivo-do-ajuste');
    tx.update(ref, { estado: 'aprovada', totalAprovado: total, motivo, aprovadaPor: uid, aprovadaEm: agora() });
    tx.update(cotacao, {
      estimativaAprovada: ref.id, valor: total / 100,
      ...(d.status === 'nova' ? { status: 'orcamento', etapaEm: agora() } : {})
    });
    return { total };
  });
}

export function orcamentos(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin } = getServices();
    validarOrigem(req, origin);
    const { uid } = await verificarDono(req, auth);
    return resposta(200, await executar(db, uid, await corpoJson(req)));
  });
}
export default orcamentos();
export const config = { path: '/api/orcamentos' };
