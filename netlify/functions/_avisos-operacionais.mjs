import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';

const agora = FieldValue.serverTimestamp;
export const TIPOS_AVISO = ['atribuicao', 'status', 'prazo', 'atraso', 'conclusao'];
const titulos = {
  atribuicao: 'Tarefa atribuída', status: 'Ordem atualizada', prazo: 'Prazo próximo',
  atraso: 'Ordem em atraso', conclusao: 'Ordem concluída',
  triagem: 'Nova ordem para conferir', aprovacao: 'Ordem conferida · aguardando aprovação',
  devolucao: 'Ordem devolvida para conferência'
};
const ABERTAS = ['triagem', 'aprovacao', 'liberada', 'em_execucao'];
const hash = value => createHash('sha256').update(value).digest('hex');
const etiqueta = id => 'MD-' + id.slice(-6).toUpperCase();
const caixa = (uid, id) => `avisosEquipe/${uid}/ordens/${id}`;

function escrever(tx, db, id, ordem, tipo, dedupe, destino) {
  const evento = {
    ordem: id, tipo, titulo: titulos[tipo], prazo: ordem.prazo, responsavelUid: ordem.responsavelUid || '',
    criadoEm: agora(), estado: 'pendente'
  };
  const ref = destino || db.doc(`_avisosOperacionais/${hash(dedupe)}`);
  tx.create(ref, evento);
  if (ordem.responsavelUid) tx.set(db.doc(caixa(ordem.responsavelUid, id)), {
    ordem: id, tipo, titulo: evento.titulo, prazo: ordem.prazo, criadoEm: agora()
  });
}

export function registrarAvisoOrdem(tx, db, id, antes, depois, acao) {
  if (antes?.responsavelUid && antes.responsavelUid !== depois.responsavelUid) {
    tx.delete(db.doc(caixa(antes.responsavelUid, id)));
  }
  const tipo = acao === 'atribuir' || acao === 'liberar' ? 'atribuicao'
    : acao === 'aprovar' && depois.responsavelUid ? 'triagem'
    : acao === 'enviar' ? 'aprovacao'
    : acao === 'devolver' ? 'devolucao'
    : depois.status === 'concluida' && antes?.status !== depois.status ? 'conclusao'
    : antes?.status !== depois.status || acao === 'reagendar' ? 'status' : null;
  if (tipo) escrever(tx, db, id, depois, tipo, `${id}/revisao/${depois.rev}`);
}

const horario = ms => new Date(ms - 4 * 3600000).toISOString().slice(0, 16);

export async function avaliarPrazos(db, ms = Date.now()) {
  const recentes = await db.collection('ordens')
    .where('status', 'in', ABERTAS)
    .where('prazo', '>=', horario(ms - 7 * 86400000))
    .where('prazo', '<=', horario(ms + 3600000)).orderBy('prazo', 'desc').limit(50).get();
  let criados = 0;
  // Uma transação por ordem evita relacionar um alarme ao prazo de uma revisão antiga.
  for (const item of recentes.docs) {
    const criado = await db.runTransaction(async tx => {
      const ordem = (await tx.get(item.ref)).data();
      if (!ordem || !ABERTAS.includes(ordem.status)) return false;
      const vencimento = Date.parse(ordem.prazo + ':00-04:00');
      if (!Number.isFinite(vencimento) || vencimento > ms + 3600000 || vencimento < ms - 7 * 86400000) return false;
      const tipo = vencimento <= ms ? 'atraso' : 'prazo';
      const ref = db.doc(`_avisosOperacionais/${hash(`${item.id}/${tipo}/${ordem.prazo}/${ordem.responsavelUid}`)}`);
      if ((await tx.get(ref)).exists) return false;
      escrever(tx, db, item.id, ordem, tipo, '', ref);
      return true;
    });
    if (criado) criados++;
  }
  return criados;
}

export async function entregarAvisos(db, enviar) {
  const fila = await db.collection('_avisosOperacionais').where('estado', '==', 'pendente').limit(20).get();
  let processados = 0;
  for (const item of fila.docs) {
    const evento = await db.runTransaction(async tx => {
      const atual = (await tx.get(item.ref)).data();
      if (atual?.estado !== 'pendente') return null;
      tx.update(item.ref, { estado: 'reservado', reservadoEm: agora() });
      return atual;
    });
    if (!evento) continue;
    // Assim como no push de cotações, entrega de resultado incerto não é repetida.
    let resultado;
    try {
      const elegivel = /^[A-Za-z0-9]{20}$/.test(evento.ordem);
      resultado = elegivel ? await enviar({
        titulo: evento.titulo, corpo: `Ordem ${etiqueta(evento.ordem)} — abra a Gestão`,
        url: `gestao.html#p-${evento.ordem}`, tag: evento.ordem
      }, evento.tipo) : { enviados: 0, falhas: 0 };
    } catch { resultado = { enviados: 0, falhas: 1 }; }
    await item.ref.update({ estado: 'processado', ...resultado, processadoEm: agora() });
    processados++;
  }
  return processados;
}
