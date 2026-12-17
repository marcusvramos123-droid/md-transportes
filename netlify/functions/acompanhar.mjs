import { createHash } from 'node:crypto';
import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem } from './_comum.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
// Triagem e aprovação são internas: o cliente vê "Ordem programada" (triagem) e depois o serviço atribuído.
const estadosOrdem = ['triagem', 'liberada', 'em_execucao', 'concluida', 'cancelada'];
const servicosPublicos = ['Coleta e Entrega', 'Armazenamento', 'Carga e Descarga', 'Mão de Obra', 'Viagem/Frete'];
const estadosCotacao = ['nova', 'orcamento', 'agendado', 'andamento', 'concluida', 'cancelada'];

async function limitar(db, ip, agora) {
  const janela = Math.floor(agora / 300_000);
  const local = db.doc(`_rastreioLimites/${janela}-${digest(ip || 'sem-ip')}`);
  const global = db.doc(`_rastreioLimites/${janela}-global`);
  await db.runTransaction(async tx => {
    const [porIp, total] = await tx.getAll(local, global);
    const n = porIp.data()?.n || 0, g = total.data()?.n || 0;
    if (n >= 20 || g >= 600) throw new HttpError(429, 'limite-rastreio');
    const expiraEm = new Date((janela + 2) * 300_000);
    tx.set(local, { n: n + 1, expiraEm });
    tx.set(global, { n: g + 1, expiraEm });
  });
}

const dataPublica = ts => ts?.toDate?.()?.toISOString() || null;

export function acompanhar(getServices = servicos, clock = Date.now) {
  return handler(async (req, context) => {
    metodo(req, 'POST');
    const { db, origin, appCheck, appId } = getServices();
    validarOrigem(req, origin);
    const atestado = req.headers.get('x-firebase-appcheck');
    if (!appCheck || !appId || !atestado || atestado.length > 8192 ||
        (await appCheck.verifyToken(atestado).catch(() => null))?.appId !== appId) {
      throw new HttpError(401, 'app-check');
    }
    const { protocolo, token } = await corpoJson(req, 512);
    if (typeof protocolo !== 'string' || !/^MD-[A-Z0-9]{6}$/.test(protocolo) ||
        typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(404, 'acompanhamento');
    await limitar(db, context?.ip, clock());

    const cotacoes = await db.collection('cotacoes').where('rastreioHash', '==', digest(token)).limit(2).get();
    if (cotacoes.size !== 1 || cotacoes.docs[0].data().protocolo !== protocolo) throw new HttpError(404, 'acompanhamento');
    const pedido = cotacoes.docs[0].data();
    const etapas = [{ status: 'nova', data: dataPublica(pedido.createdAt) }];
    let status = estadosCotacao.includes(pedido.status) ? pedido.status : 'nova';
    let progresso = null;
    if (pedido.ordemId === cotacoes.docs[0].id) {
      const ordem = db.doc(`ordens/${pedido.ordemId}`);
      // As leituras do estado e de seus marcos têm o mesmo snapshot.
      const operacao = await db.runTransaction(async tx => {
        const documento = await tx.get(ordem);
        if (!documento.exists) return null;
        const eventos = await tx.get(ordem.collection('eventos').where('statusPublico', 'in', estadosOrdem).limit(8));
        return { atual: documento.data(), marcos: eventos.docs.map(evento => evento.data()).sort((a, b) => a.rev - b.rev) };
      }, { readOnly: true });
      if (!operacao) throw new HttpError(503, 'acompanhamento-indisponivel');
      const atual = operacao.atual.status === 'aprovacao' ? 'triagem' : operacao.atual.status;
      if (estadosOrdem.includes(atual)) status = atual;
      const { entregues, meta } = operacao.atual;
      if (operacao.atual.modo === 'entregas' && Number.isInteger(entregues) && Number.isInteger(meta) &&
          entregues >= 0 && entregues <= meta && meta >= 1 && meta <= 20) progresso = { entregues, total: meta };
      etapas.push(...operacao.marcos.map(evento => ({ status: evento.statusPublico, data: dataPublica(evento.criadoEm) })));
    } else if (status !== 'nova') {
      if (status === 'orcamento' && pedido.estimativaAprovada) status = 'orcamento_aprovado';
      etapas.push({ status, data: dataPublica(pedido.etapaEm) });
    }
    const servico = servicosPublicos.includes(pedido.servico) ? pedido.servico : 'Serviço solicitado';
    return resposta(200, { protocolo, servico, status, etapas, progresso });
  });
}

export default acompanhar();
export const config = { path: '/api/acompanhar' };
