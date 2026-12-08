import { FieldValue } from 'firebase-admin/firestore';
import { chaveOrdemValida } from './_ordens.mjs';
import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

const erro = (codigo, status = 400) => { throw new HttpError(status, codigo); };

function validar({ dia, uid, regiao }) {
  if (typeof dia !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || !chaveOrdemValida(uid) ||
      typeof regiao !== 'string' || (regiao && !/^[\p{L}\p{N} .-]{1,45}$/u.test(regiao))) erro('filtro-rota');
  const data = new Date(dia + 'T00:00:00Z');
  if (!Number.isFinite(+data) || data.toISOString().slice(0, 10) !== dia) erro('dia-rota');
}

function filtrar(snap, regiao) {
  if (snap.size > 100) erro('recorte-rota-excede-limite', 409);
  return snap.docs.map(d => ({ ref: d.ref, id: d.id, ...d.data() }))
    .filter(o => ['atribuida', 'em_execucao'].includes(o.status) && (o.regiao || '') === regiao)
    .sort((a, b) => (a.rotaPosicao ?? 1001) - (b.rotaPosicao ?? 1001) ||
      a.prazo.localeCompare(b.prazo) || a.id.localeCompare(b.id));
}

export function rotas(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const { db, auth, origin } = getServices();
    validarOrigem(req, origin);
    const { uid: atorUid } = await verificarDono(req, auth);
    const dados = await corpoJson(req, 20000);
    validar(dados);
    const { dia, uid, regiao, acao, paradas } = dados;
    const consulta = db.collection('ordens').where('responsavelUid', '==', uid)
      .where('prazo', '>=', dia + 'T00:00').where('prazo', '<=', dia + 'T23:59').limit(101);
    if (acao === 'listar') {
      const ordens = filtrar(await consulta.get(), regiao);
      return resposta(200, { paradas: ordens.map(o => ({
        id: o.id, rev: o.rev, status: o.status, prazo: o.prazo, servico: o.servico,
        endereco: o.destino || o.origem || '', nome: o.responsavelNome
      })) });
    }
    if (acao !== 'salvar' || !Array.isArray(paradas) || !paradas.length || paradas.length > 100 ||
        !paradas.every(p => chaveOrdemValida(p?.id) && Number.isSafeInteger(p.rev)) ||
        new Set(paradas.map(p => p.id)).size !== paradas.length) erro('paradas');
    const total = await db.runTransaction(async tx => {
      const ordens = new Map(filtrar(await tx.get(consulta), regiao).map(o => [o.id, o]));
      if (ordens.size !== paradas.length || paradas.some(p => ordens.get(p.id)?.rev !== p.rev)) erro('rota-desatualizada', 409);
      paradas.forEach((p, i) => {
        const ordem = ordens.get(p.id);
        if (ordem.rotaPosicao === i) return;
        const rev = ordem.rev + 1;
        tx.update(ordem.ref, { rotaPosicao: i, rev, atualizadaEm: FieldValue.serverTimestamp() });
        tx.create(ordem.ref.collection('eventos').doc(), {
          tipo: 'reordenar-rota', atorUid, rev, posicao: i, criadoEm: FieldValue.serverTimestamp()
        });
      });
      return paradas.length;
    });
    return resposta(200, { total });
  });
}
export default rotas();
export const config = { path: '/api/rotas' };
