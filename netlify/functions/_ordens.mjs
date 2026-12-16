import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpError } from './_comum.mjs';
import { adaptadorEvidencias, jpegValidado } from './_evidencias.mjs';
import { registrarAvisoOrdem } from './_avisos-operacionais.mjs';
import { lerChave } from '../../utils/nota.js';
import { deCampo, podeTriar } from '../../utils/papeis.js';

const agora = FieldValue.serverTimestamp;
const final = status => ['concluida', 'cancelada'].includes(status);
const texto = (value, max, min = 0) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const erro = (code, status = 400) => { throw new HttpError(status, code); };
export const chaveOrdemValida = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);
const opValida = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
const jpeg = value => jpegValidado(value) !== null;

const campos = {
  aprovar: ['modo', 'meta', 'prazo'],
  encerrar: ['nota', 'rev'],
  reabrir: ['motivo', 'rev'],
  // Fluxo de triagem: escritório confere → Gestão aprova (ou devolve) → motorista executa.
  enviar: ['itens', 'conferencia', 'rev'],
  devolver: ['motivo', 'rev'],
  liberar: ['uid', 'motivo', 'rev'],
  atribuir: ['uid', 'rev', 'regiao'],
  reagendar: ['prazo', 'rev', 'regiao'],
  cancelar: ['motivo', 'rev'],
  desvincular: ['motivo', 'rev'],
  iniciar: ['rev'],
  atualizar: ['nota', 'rev'],
  concluir: ['nota', 'rev'],
  coletar: ['chave', 'rev'],
  entregar: ['chave', 'recebedor', 'foto', 'fotoNota', 'conferencia', 'lat', 'lng', 'precisao', 'rev', 'atribuicaoRev']
};
export const administrativa = acao => ['aprovar', 'atribuir', 'reagendar', 'cancelar', 'desvincular', 'encerrar', 'reabrir',
  'devolver', 'liberar'].includes(acao);

function prazoValido(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const date = new Date(value + ':00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 16) === value;
}

function gps(d) {
  if (!['lat', 'lng', 'precisao'].some(key => Object.hasOwn(d, key))) return {};
  if (![d.lat, d.lng, d.precisao].every(Number.isFinite) ||
      Math.abs(d.lat) > 90 || Math.abs(d.lng) > 180 || d.precisao < 0 || d.precisao >= 100000) erro('gps');
  return { lat: d.lat, lng: d.lng, precisao: d.precisao };
}

function validar(b) {
  const { id, operacao, acao } = b;
  if (!chaveOrdemValida(id) || !opValida(operacao) || typeof acao !== 'string' || !Object.hasOwn(campos, acao) ||
      !Object.keys(b).every(key => ['id', 'operacao', 'acao', ...campos[acao]].includes(key))) erro('dados-ordem');
  if (acao !== 'aprovar' && (!Number.isSafeInteger(b.rev) || b.rev < 1)) erro('revisao');
  if (['aprovar', 'reagendar'].includes(acao) && !prazoValido(b.prazo)) erro('prazo-manaus');
  if (acao === 'aprovar' && !((b.modo === 'servico' && b.meta === 0) ||
      (b.modo === 'entregas' && Number.isInteger(b.meta) && b.meta >= 1 && b.meta <= 20))) erro('meta-entregas');
  if (Object.hasOwn(b, 'regiao') && (typeof b.regiao !== 'string' ||
      (b.regiao !== '' && !/^[\p{L}\p{N} .-]{1,45}$/u.test(b.regiao)))) erro('regiao');
  if (Object.hasOwn(b, 'atribuicaoRev') &&
      (!Number.isSafeInteger(b.atribuicaoRev) || b.atribuicaoRev < 0)) erro('revisao-atribuicao');
  if (['atribuir', 'liberar'].includes(acao) && !chaveOrdemValida(b.uid)) erro('responsavel');
  if (['cancelar', 'desvincular', 'reabrir', 'devolver'].includes(acao) && !texto(b.motivo, 500, 1)) erro('motivo');
  if (acao === 'liberar' && Object.hasOwn(b, 'motivo') && !texto(b.motivo, 500)) erro('motivo');
  if (acao === 'enviar') {
    const c = b.conferencia;
    if (!c || typeof c !== 'object' || Object.keys(c).sort().join() !== 'cliente,itens,rota' ||
        !Object.values(c).every(v => v === true)) erro('conferencia');
    if (!Array.isArray(b.itens) || b.itens.length > 20 || new Set(b.itens).size !== b.itens.length ||
        !b.itens.every(ch => typeof ch === 'string' && /^\d{44}$/.test(ch) && lerChave(ch))) erro('itens');
  }
  if (['atualizar', 'concluir', 'encerrar'].includes(acao) && !texto(b.nota, 500, 1)) erro('nota-operacional');
  if (['coletar', 'entregar'].includes(acao) &&
      (typeof b.chave !== 'string' || !/^\d{44}$/.test(b.chave) || !lerChave(b.chave))) erro('nota-fiscal');
  if (acao === 'entregar') {
    if (!texto(b.recebedor, 80, 1) || !jpeg(b.foto) || !['digitada', 'camera'].includes(b.conferencia) ||
        (b.conferencia === 'camera' && !jpeg(b.fotoNota)) || (Object.hasOwn(b, 'fotoNota') && !jpeg(b.fotoNota))) erro('comprovante');
    gps(b);
  }
}

function diaManaus() {
  return new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
}

const statusCotacao = {
  triagem: 'agendado', aprovacao: 'agendado', liberada: 'agendado', em_execucao: 'andamento',
  concluida: 'concluida', cancelada: 'cancelada'
};
// Passos internos (conferência e devolução) não aparecem no acompanhamento do cliente.
const internas = ['enviar', 'devolver'];

function projetarCotacao(tx, ref, antes, depois, id) {
  const status = statusCotacao[depois.status];
  const patch = { ordemId: id, status, agendadoPara: depois.prazo };
  if (status !== antes.status) patch.etapaEm = agora();
  tx.update(ref, patch);
}

export async function operarOrdem(db, ator, b, evidencias = adaptadorEvidencias(db)) {
  validar(b);
  const { id, acao } = b;
  if (administrativa(acao) !== ator.gestor) erro('papel', 403);

  const cotacaoRef = db.doc(`cotacoes/${id}`);
  const ordemRef = db.doc(`ordens/${id}`);
  const eventoRef = ordemRef.collection('eventos').doc(b.operacao);
  const assinatura = createHash('sha256').update(JSON.stringify(Object.entries(b).sort(([a], [z]) => a.localeCompare(z)))).digest('hex');

  let reservado;
  if (acao === 'entregar' && evidencias.usaObjetos) {
    const [ordem, membro, operacao] = await db.getAll(ordemRef, db.doc(`equipe/${ator.uid}`), eventoRef);
    if (ordem.data()?.responsavelUid !== ator.uid || membro.data()?.ativo !== true) erro('tarefa', 403);
    if (!operacao.exists) reservado = await evidencias.reservar(b, id, b.operacao);
  }

  return db.runTransaction(async tx => {
    const [ordemDoc, eventoDoc, cotacaoDoc] = await tx.getAll(ordemRef, eventoRef, cotacaoRef);
    const ordem = ordemDoc.data();
    const anterior = cotacaoDoc.data();
    let membro;
    if (!ator.gestor) {
      membro = (await tx.get(db.doc(`equipe/${ator.uid}`))).data();
      if (membro?.ativo !== true || ordem?.responsavelUid !== ator.uid) erro('tarefa', 403);
    }
    if (eventoDoc.exists) {
      const evento = eventoDoc.data();
      if (evento.atorUid !== ator.uid || evento.assinatura !== assinatura) erro('operacao-em-uso', 409);
      return { id, rev: ordem.rev, status: ordem.status, repetida: true };
    }

    const registrar = (estado, extra = {}) => tx.create(eventoRef, {
      tipo: acao, atorUid: ator.uid, assinatura, rev: estado.rev, criadoEm: agora(),
      statusAnterior: ordem?.status ?? null, statusPosterior: estado.status,
      resultado: 'confirmado', ...extra
    });
    if (acao === 'aprovar') {
      if (!anterior) erro('cotacao', 404);
      if (ordem && anterior.ordemId === id) {
        if (ordem.modo !== b.modo || ordem.meta !== b.meta) erro('ordem-ja-configurada', 409);
        return { id, rev: ordem.rev, status: ordem.status, repetida: true };
      }
      if ((ordem && !ordem.revertida) || anterior.ordemId ||
          !['orcamento', 'agendado'].includes(anterior.status)) erro('cotacao-nao-aprovavel', 409);
      const migracao = anterior.status === 'agendado' && !anterior.rastreioHash
        ? { prazoOriginal: anterior.agendadoPara ?? null } : null;
      // Toda ordem nasce na triagem, com quem do escritório tem a menor fila de conferência.
      const pessoas = (await tx.get(db.collection('equipe').where('ativo', '==', true))).docs
        .map(d => ({ id: d.id, ...d.data() })).filter(podeTriar);
      let triagista = null;
      if (pessoas.length) {
        const fila = (await tx.get(db.collection('ordens').where('status', '==', 'triagem'))).docs.map(d => d.data().responsavelUid);
        const carga = uid => fila.filter(x => x === uid).length;
        triagista = pessoas.sort((a, z) => carga(a.id) - carga(z.id) ||
          String(a.nome || '').localeCompare(String(z.nome || ''), 'pt-BR'))[0];
      }
      const detalhes = anterior.detalhes && typeof anterior.detalhes === 'object' ? anterior.detalhes : {};
      const nova = {
        status: 'triagem', rev: (ordem?.rev || 0) + 1, prazo: b.prazo, modo: b.modo, meta: b.meta,
        coletadas: 0, entregues: 0,
        responsavelUid: triagista?.id || null, responsavelNome: triagista?.nome || '',
        triagistaUid: triagista?.id || null, triagistaNome: triagista?.nome || '',
        motoristaUid: null, motoristaNome: '',
        servico: anterior.servico, origem: anterior.origem || '', destino: anterior.destino || '',
        descricao: anterior.descricao || '', detalhes,
        cliente: { nome: String(anterior.nome || ''), contato: String(anterior.contato || '') },
        itensPrevistos: [], devolucoes: 0, override: false,
        marcos: { criadaEm: agora(), criadaPor: ator.uid },
        criadaEm: ordem?.criadaEm || agora(), atualizadaEm: agora(),
        ...(migracao ? { migracao } : {})
      };
      if (ordem) tx.set(ordemRef, nova);
      else tx.create(ordemRef, nova);
      projetarCotacao(tx, cotacaoRef, anterior, nova, id);
      registrar(nova, { statusPublico: nova.status, ...(triagista ? { paraUid: triagista.id } : {}) });
      registrarAvisoOrdem(tx, db, id, null, nova, acao);
      return { id, rev: nova.rev, status: nova.status };
    }

    if (!ordem || !anterior || anterior.ordemId !== id) erro('ordem', 404);
    if (Object.hasOwn(b, 'atribuicaoRev') && b.atribuicaoRev !== (ordem.atribuicaoRev || 0)) erro('atribuicao-alterada', 409);
    const entregaEnfileirada = acao === 'entregar' && Object.hasOwn(b, 'atribuicaoRev') && b.rev <= ordem.rev;
    if (ordem.rev !== b.rev && !entregaEnfileirada) erro('revisao-desatualizada', 409);
    if (acao === 'reabrir') {
      // Ordem cancelada por engano: o pedido volta para "Orçamento enviado" e pode ganhar uma ordem nova.
      if (ordem.status !== 'cancelada' || ordem.revertida) erro('ordem-nao-cancelada', 409);
      if (ordem.coletadas) erro('ordem-com-notas', 409);
      const reaberta = { ...ordem, rev: ordem.rev + 1, revertida: true, atualizadaEm: agora() };
      tx.set(ordemRef, reaberta);
      tx.update(cotacaoRef, { ordemId: FieldValue.delete(), status: 'orcamento', etapaEm: agora() });
      registrar(reaberta, { nota: b.motivo.trim() });
      return { id, rev: reaberta.rev, status: reaberta.status };
    }
    if (final(ordem.status)) erro('ordem-encerrada', 409);

    const nova = { ...ordem, rev: ordem.rev + 1, atualizadaEm: agora() };
    const evento = {};
    switch (acao) {
      case 'atribuir': {
        // Na triagem troca quem confere; liberada/em execução troca quem executa. Na aprovação a ordem é da Gestão.
        if (ordem.status === 'aprovacao') erro('ordem-na-aprovacao', 409);
        const pessoa = (await tx.get(db.doc(`equipe/${b.uid}`))).data();
        if (pessoa?.ativo !== true || pessoa.provisionando === true) erro('responsavel-inativo', 409);
        if (ordem.status === 'triagem' ? !podeTriar(pessoa) : !deCampo(pessoa)) erro('responsavel-funcao', 409);
        if (b.uid === ordem.responsavelUid) erro('responsavel-ja-atribuido', 409);
        if (ordem.coletadas) {
          const notas = await tx.get(db.collection('entregas').where('ordemId', '==', id).limit(21));
          if (notas.size !== ordem.coletadas) erro('vinculos-inconsistentes', 409);
          for (const nota of notas.docs) tx.update(nota.ref, { uid: b.uid, nome: pessoa.nome || '' });
        }
        nova.responsavelUid = b.uid;
        nova.responsavelNome = pessoa.nome || '';
        if (ordem.status === 'triagem') Object.assign(nova, { triagistaUid: b.uid, triagistaNome: pessoa.nome || '' });
        else {
          Object.assign(nova, { motoristaUid: b.uid, motoristaNome: pessoa.nome || '' });
          nova.atribuicaoRev = nova.rev;
          nova.rotaPosicao = null;
        }
        if (b.regiao !== undefined) nova.regiao = b.regiao.trim();
        Object.assign(evento, { deUid: ordem.responsavelUid, paraUid: b.uid });
        break;
      }
      case 'enviar': {
        // Escritório conferiu cliente, rota e a lista de notas: vai para a aprovação da Gestão.
        if (ordem.status !== 'triagem') erro('ordem-fora-da-triagem', 409);
        if (!podeTriar(membro)) erro('tarefa', 403);
        if (ordem.modo === 'entregas' && !b.itens.length) erro('itens');
        nova.itensPrevistos = b.itens.map(chave => ({ chave, numero: lerChave(chave).numero }));
        if (ordem.modo === 'entregas') nova.meta = b.itens.length;
        nova.conferencia = { cliente: true, rota: true, itens: true };
        Object.assign(nova, { status: 'aprovacao', responsavelUid: null, responsavelNome: '',
          triagistaUid: ator.uid, triagistaNome: membro.nome || '' });
        nova.marcos = { ...(ordem.marcos || {}), triadaEm: agora(), triadaPor: ator.uid };
        evento.itens = nova.itensPrevistos.length;
        break;
      }
      case 'devolver': {
        // Gestão devolve com o motivo; volta para quem conferiu (se ainda puder conferir).
        if (ordem.status !== 'aprovacao') erro('ordem-fora-da-aprovacao', 409);
        const quem = ordem.triagistaUid ? (await tx.get(db.doc(`equipe/${ordem.triagistaUid}`))).data() : null;
        const volta = podeTriar(quem) ? ordem.triagistaUid : null;
        const motivo = b.motivo.trim();
        Object.assign(nova, { status: 'triagem', responsavelUid: volta, responsavelNome: volta ? quem.nome || '' : '',
          devolucoes: (ordem.devolucoes || 0) + 1, ultimaDevolucao: { motivo, porUid: ator.uid, em: agora() } });
        nova.marcos = { ...(ordem.marcos || {}), devolvidaEm: agora() };
        evento.nota = motivo;
        if (volta) evento.paraUid = volta;
        break;
      }
      case 'liberar': {
        // Aprovação da Gestão. Direto da triagem é o override de urgência (motivo obrigatório).
        if (!['triagem', 'aprovacao'].includes(ordem.status)) erro('ordem-ja-liberada', 409);
        const override = ordem.status === 'triagem';
        const motivo = String(b.motivo || '').trim();
        if (override && !motivo) erro('motivo');
        const pessoa = (await tx.get(db.doc(`equipe/${b.uid}`))).data();
        if (!deCampo(pessoa)) erro('responsavel-funcao', 409);
        Object.assign(nova, {
          status: 'liberada', responsavelUid: b.uid, responsavelNome: pessoa.nome || '',
          motoristaUid: b.uid, motoristaNome: pessoa.nome || '', atribuicaoRev: nova.rev, rotaPosicao: null,
          override, overrideMotivo: override ? motivo : ''
        });
        nova.marcos = { ...(ordem.marcos || {}), aprovadaEm: agora(), aprovadaPor: ator.uid, liberadaEm: agora() };
        Object.assign(evento, { paraUid: b.uid, override, ...(motivo ? { nota: motivo } : {}) });
        break;
      }
      case 'reagendar':
        Object.assign(evento, { prazoAnterior: ordem.prazo, prazo: b.prazo });
        nova.prazo = b.prazo;
        nova.rotaPosicao = null;
        if (b.regiao !== undefined) nova.regiao = b.regiao.trim();
        break;
      case 'desvincular':
        if (!ordem.migracao || ordem.coletadas !== 0 ||
            !['triagem', 'aprovacao', 'liberada'].includes(ordem.status)) erro('migracao-em-execucao', 409);
        evento.nota = b.motivo.trim();
        nova.status = 'cancelada';
        nova.revertida = true;
        nova.responsavelUid = null;
        nova.responsavelNome = '';
        break;
      case 'cancelar': {
        if (ordem.coletadas) {
          const notas = await tx.get(db.collection('entregas').where('ordemId', '==', id).limit(21));
          if (notas.size !== ordem.coletadas) erro('vinculos-inconsistentes', 409);
          for (const nota of notas.docs) if (nota.data().status === 'rota') tx.update(nota.ref, { status: 'cancelada' });
        }
        evento.nota = b.motivo.trim();
        nova.status = 'cancelada';
        break;
      }
      case 'encerrar': {
        // O dono encerra a ordem quando o serviço terminou mas ela não fechou sozinha
        // (menos notas que o previsto, funcionário esqueceu de concluir).
        if (ordem.coletadas) {
          const notas = await tx.get(db.collection('entregas').where('ordemId', '==', id).limit(21));
          if (notas.size !== ordem.coletadas) erro('vinculos-inconsistentes', 409);
          for (const nota of notas.docs) if (nota.data().status === 'rota') tx.update(nota.ref, { status: 'cancelada' });
        }
        evento.nota = b.nota.trim();
        nova.ultimaNota = evento.nota;
        nova.status = 'concluida';
        break;
      }
      case 'iniciar':
        if (ordem.status !== 'liberada') erro('ordem-nao-atribuida', 409);
        nova.status = 'em_execucao';
        nova.marcos = { ...(ordem.marcos || {}), iniciadaEm: agora() };
        break;
      case 'atualizar':
      case 'concluir':
        if (ordem.status !== 'em_execucao') erro('ordem-fora-de-execucao', 409);
        if (acao === 'concluir') {
          if (ordem.modo !== 'servico') erro('entregas-pendentes', 409);
          nova.status = 'concluida';
        }
        evento.nota = b.nota.trim();
        nova.ultimaNota = evento.nota;
        break;
      case 'coletar':
      case 'entregar': {
        if (ordem.status !== 'em_execucao' || ordem.modo !== 'entregas') erro('ordem-sem-entregas-ativas', 409);
        const ref = db.doc(`entregas/${b.chave}`);
        const nota = await tx.get(ref);
        evento.chave = b.chave;
        if (acao === 'coletar') {
          if (nota.exists) erro('nota-ja-registrada', 409);
          if (ordem.coletadas >= ordem.meta) erro('meta-de-notas-atingida', 409);
          // A lista conferida na triagem é o que o motorista bipa.
          if (ordem.itensPrevistos?.length && !ordem.itensPrevistos.some(i => i.chave === b.chave)) erro('nota-fora-da-lista', 409);
          tx.create(ref, {
            ...lerChave(b.chave), ordemId: id, uid: ator.uid, nome: membro.nome || '',
            coletadaPorUid: ator.uid, status: 'rota', dia: diaManaus(), coletadaEm: agora()
          });
          nova.coletadas++;
        } else {
          const d = nota.data();
          if (!d || d.ordemId !== id || d.uid !== ator.uid || d.status !== 'rota' ||
              ordem.entregues >= ordem.coletadas || ordem.entregues >= ordem.meta) erro('entrega-indisponivel', 409);
          const provas = await evidencias.preparar(tx, b, reservado);
          tx.update(ref, {
            status: 'entregue', ...provas, recebedor: b.recebedor.trim(), entreguePorUid: ator.uid,
            conferencia: b.conferencia,
            ...gps(b), diaEntrega: diaManaus(), entregueEm: agora()
          });
          nova.entregues++;
          if (nova.entregues === ordem.meta) nova.status = 'concluida';
        }
        break;
      }
    }
    if (nova.status !== ordem.status) {
      if (!internas.includes(acao)) evento.statusPublico = nova.status;
      if (final(nova.status)) {
        nova.encerradaEm = agora();
        nova.marcos = { ...(nova.marcos || {}), [nova.status === 'concluida' ? 'concluidaEm' : 'canceladaEm']: agora() };
      }
    }
    tx.set(ordemRef, nova);
    if (acao === 'desvincular') tx.update(cotacaoRef, {
      ordemId: FieldValue.delete(), status: 'agendado',
      agendadoPara: ordem.migracao.prazoOriginal ?? FieldValue.delete()
    });
    else projetarCotacao(tx, cotacaoRef, anterior, nova, id);
    registrar(nova, evento);
    registrarAvisoOrdem(tx, db, id, ordem, nova, acao);
    return { id, rev: nova.rev, status: nova.status };
  });
}
