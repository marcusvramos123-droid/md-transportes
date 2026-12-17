import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { calcularTabelaMD, sugestaoDaCotacao, TABELA_MD_PADRAO } from '../../utils/tarifario-md.js';

// Quando o pedido chega, o sistema já calcula o orçamento pela tabela da MD e deixa uma estimativa
// "para confirmar". O dono confere e aprova na Gestão; nada é enviado ao cliente sem essa aprovação.
export async function sugerirOrcamento(db, id, cotacao) {
  try {
    const config = (await db.doc('_tarifas/md').get()).data();
    const tabela = config?.tabela || TABELA_MD_PADRAO, versao = config?.versao || 0;
    const dados = sugestaoDaCotacao(cotacao);
    if (!dados.confiavel) return null; // A tabela não cobre este pedido: o dono calcula na Gestão.
    const { veiculoEscolhido, confiavel, ...entrada } = dados;
    const calculo = calcularTabelaMD(tabela, entrada);
    const estimativa = randomUUID();
    const ref = db.doc(`cotacoes/${id}`);
    const gravada = await db.runTransaction(async tx => {
      const atual = await tx.get(ref);
      const d = atual.data();
      if (!d || d.status !== 'nova' || d.sugestao || d.estimativaAprovada) return false;
      tx.create(ref.collection('estimativas').doc(estimativa), {
        modelo: 'md', automatica: true, servico: d.servico, versao,
        composicao: { ...calculo, dados: { ...entrada, veiculoEscolhido } },
        estado: 'estimada', criadaPor: 'sistema', criadaEm: FieldValue.serverTimestamp()
      });
      tx.update(ref, { sugestao: { estimativa, total: calculo.total, modalidade: calculo.modalidade } });
      return true;
    });
    return gravada ? calculo.total : null;
  } catch {
    return null; // Sem sugestão o alerta segue normal; o dono calcula pela Gestão.
  }
}
