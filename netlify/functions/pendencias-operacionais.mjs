import { FieldValue } from 'firebase-admin/firestore';
import { avaliarPrazos, TIPOS_AVISO } from './_avisos-operacionais.mjs';
import { chaveOrdemValida } from './_ordens.mjs';
import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

const estados = ['preparada', 'enviada', 'confirmada'];

export function pendenciasOperacionais(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin } = getServices();
    validarOrigem(req, origin);
    const { uid } = await verificarDono(req, auth);
    const b = await corpoJson(req);
    const pref = db.doc(`_preferenciasOperacionais/${uid}`);
    if (b.acao === 'listar') {
      await avaliarPrazos(db);
      const [avisos, preferencias] = await Promise.all([
        db.collection('_avisosOperacionais').orderBy('criadoEm', 'desc').limit(40).get(), pref.get()
      ]);
      const registros = await Promise.all(avisos.docs.map(async doc => {
        const d = doc.data();
        const m = (await db.doc(`_whatsappOperacional/${d.ordem}`).get()).data();
        return { id: doc.id, ...d, whatsapp: m?.estado || null };
      }));
      return resposta(200, { avisos: registros, preferencias: preferencias.data()?.push || [] });
    }
    if (b.acao === 'preferencias') {
      if (!Array.isArray(b.push) || !b.push.every(t => TIPOS_AVISO.includes(t)) || b.push.length > TIPOS_AVISO.length) {
        throw new HttpError(400, 'preferencias');
      }
      await pref.set({ push: [...new Set(b.push)], atualizadaEm: FieldValue.serverTimestamp() });
      return resposta(200, { ok: true });
    }
    if (!chaveOrdemValida(b.ordem) || !estados.includes(b.acao)) throw new HttpError(400, 'mensagem');
    const vinculo = db.doc(`_whatsappOperacional/${b.ordem}`);
    const resultado = await db.runTransaction(async tx => {
      const [o, c, m] = await tx.getAll(db.doc(`ordens/${b.ordem}`), db.doc(`cotacoes/${b.ordem}`), vinculo);
      if (!o.exists || !c.exists) throw new HttpError(404, 'ordem');
      const atual = m.data();
      const ordem = o.data(), pedido = c.data();
      const antes = atual ? estados.indexOf(atual.estado) : -1;
      const apos = estados.indexOf(b.acao);
      if (apos > 0 && antes !== apos - 1 && antes !== apos) throw new HttpError(409, 'estado-mensagem');
      if (apos > 0 && atual.ordemRev !== ordem.rev) throw new HttpError(409, 'mensagem-desatualizada');
      const contato = String(pedido.contato || '').replace(/\D/g, '');
      if (apos === 0 && (contato.length < 10 || contato.length > 13)) throw new HttpError(409, 'contato-ausente');
      if (apos === 0 && antes >= 0 && atual.ordemRev === ordem.rev) {
        if (antes > 0) throw new HttpError(409, 'mensagem-ja-registrada');
      }
      if (antes !== apos || atual?.ordemRev !== ordem.rev) {
        tx.set(vinculo, { estado: b.acao, ordemRev: ordem.rev, alteradaPor: uid, alteradaEm: FieldValue.serverTimestamp() });
        tx.create(vinculo.collection('eventos').doc(), { estado: b.acao, ordemRev: ordem.rev, atorUid: uid, criadoEm: FieldValue.serverTimestamp() });
      }
      if (apos > 0) return { estado: b.acao };
      const estado = { triagem: 'programada', aprovacao: 'programada', liberada: 'atribuída', em_execucao: 'em execução',
        concluida: 'concluída', cancelada: 'cancelada' }[ordem.status];
      const texto = `Olá! Sua ordem ${pedido.protocolo || ('MD-' + b.ordem.slice(-6).toUpperCase())} está ${estado}. Prazo: ${ordem.prazo.replace('T', ' às ')} (Manaus). MD Transportes.`;
      const numero = contato.length <= 11 ? '55' + contato : contato;
      return { estado: b.acao, url: `/simular/whatsapp/${numero}?text=${encodeURIComponent(texto)}` };
    });
    return resposta(200, resultado);
  });
}
export default pendenciasOperacionais();
export const config = { path: '/api/pendencias-operacionais' };
