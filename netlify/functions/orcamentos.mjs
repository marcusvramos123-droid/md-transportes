import { FieldValue } from 'firebase-admin/firestore';
import { CATALOGO } from '../../services/catalogo.js';
import { calcularEstimativa, CAMPOS_TARIFA, decimalInteiro, LIMITE_CENTAVOS } from '../../utils/orcamento.js';
import { calcularTabelaMD, TABELA_MD_PADRAO, validarTabelaMD } from '../../utils/tarifario-md.js';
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

  // Tarifário da MD (por peso, veículo e adicionais). Sem versão salva, vale a planilha do Manoel.
  const md = db.doc('_tarifas/md');
  const tabelaMD = dados => dados?.tabela ? dados : { versao: 0, tabela: TABELA_MD_PADRAO };
  if (b.acao === 'ler-md') return tabelaMD((await md.get()).data());
  if (b.acao === 'configurar-md') {
    if (!Number.isSafeInteger(b.versao) || b.versao < 0) erro('configuracao');
    try { validarTabelaMD(b.tabela); } catch { erro('configuracao'); }
    return db.runTransaction(async tx => {
      const antes = tabelaMD((await tx.get(md)).data());
      if (antes.versao !== b.versao) erro('tarifa-desatualizada', 409);
      const versao = antes.versao + 1;
      const registro = { versao, tabela: b.tabela, editadoPor: uid, criadoEm: agora() };
      tx.create(db.doc(`_tarifaVersoesMD/${versao}`), registro);
      tx.set(md, registro);
      return { versao };
    });
  }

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
  if (!['estimar', 'estimar-md', 'aprovar', 'historico'].includes(b.acao) || !chaveOrdemValida(b.cotacao)) erro('cotacao');
  const cotacao = db.doc(`cotacoes/${b.cotacao}`);
  const estimativas = cotacao.collection('estimativas');
  if (b.acao === 'historico') {
    const proposta = await cotacao.get();
    if (!proposta.exists) erro('cotacao', 404);
    const snap = await estimativas.orderBy('criadaEm', 'desc').limit(20).get();
    const p = proposta.data();
    return { vigente: p.estimativaAprovada || null, registros: snap.docs.map(d => ({ id: d.id, ...d.data() })),
      proposta: { servico: p.servico, detalhes: p.detalhes || {} } };
  }
  if (!idValido(b.estimativa)) erro('estimativa');
  const ref = estimativas.doc(b.estimativa);
  if (b.acao === 'estimar-md') {
    return db.runTransaction(async tx => {
      const [proposta, config, anterior] = await tx.getAll(cotacao, md, ref);
      if (!proposta.exists) erro('cotacao', 404);
      if (anterior.exists) return { id: anterior.id, ...anterior.data(), repetida: true };
      const { versao, tabela } = tabelaMD(config.data());
      const d = b.dados || {};
      const dados = {
        modalidade: String(d.modalidade || ''), peso: String(d.peso ?? '0'), veiculo: String(d.veiculo || ''),
        horasExtras: Number(d.horasExtras || 0), ajudantes: Number(d.ajudantes || 0), diarias: Number(d.diarias || 1),
        fimDeSemana: d.fimDeSemana === true, mercado: d.mercado === true, rastreado: d.rastreado === true, cargaDescarga: d.cargaDescarga === true
      };
      let composicao;
      try { composicao = { ...calcularTabelaMD(tabela, dados), dados }; }
      catch { erro('medidas-ou-total'); }
      const estimativa = { modelo: 'md', servico: proposta.data().servico, versao, composicao, estado: 'estimada', criadaPor: uid, criadaEm: agora() };
      tx.create(ref, estimativa);
      return { id: ref.id, ...estimativa };
    });
  }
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
    // Só se confirma preço antes de mandar o orçamento: depois disso o cliente já recebeu um valor.
    if (d.ordemId || d.status !== 'nova' || d.servico !== e.servico) erro('cotacao-fora-da-revisao', 409);
    if ((d.estimativaAprovada || null) !== (b.vigente || null)) erro('aprovacao-desatualizada', 409);
    const total = manual ?? e.composicao.total;
    if (total !== e.composicao.total && !motivo) erro('motivo-do-ajuste');
    tx.update(ref, { estado: 'aprovada', totalAprovado: total, motivo, aprovadaPor: uid, aprovadaEm: agora() });
    // Aprovar só confirma o preço (precoConfirmado). "valor" continua sendo o preço ENVIADO ao cliente,
    // gravado quando o dono manda o orçamento; assim os números do painel não contam pedido não enviado.
    tx.update(cotacao, { estimativaAprovada: ref.id, precoConfirmado: total / 100 });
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
