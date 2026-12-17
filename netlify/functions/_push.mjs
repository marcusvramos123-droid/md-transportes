import { createHash } from 'node:crypto';
import { adminAtivo, HttpError } from './_comum.mjs';

const servicosValidos = new Set(['Coleta e Entrega', 'Armazenamento', 'Carga e Descarga', 'Mão de Obra', 'Viagem/Frete']);
const hex64 = /^[a-f0-9]{64}$/;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const docInscricoes = '_push/inscricoes';

function base64url(value, bytes) {
  return typeof value === 'string' && value.length === Math.ceil(bytes * 4 / 3)
    && Buffer.from(value, 'base64url').toString('base64url') === value;
}

function endpointValido(raw) {
  if (typeof raw !== 'string' || raw.length > 1024) return false;
  let url;
  try { url = new URL(raw); } catch { return false; }
  const { hostname, pathname } = url;
  return url.href === raw && url.protocol === 'https:' && !url.port &&
    !url.username && !url.password && !url.hash && pathname.length > 1 &&
    (hostname === 'fcm.googleapis.com' || hostname.endsWith('.push.services.mozilla.com') ||
      hostname.endsWith('.push.apple.com') || hostname.endsWith('.notify.windows.com'));
}

// Gestão: todas as inscrições num documento só. Equipe: um documento por pessoa (`_pushEquipe/{uid}`).
export const docEquipe = uid => `_pushEquipe/${uid}`;

export async function atualizarInscricao(db, uid, method, body, { doc = docInscricoes, limite = 10 } = {}) {
  const endpoint = method === 'DELETE' ? body.endpoint : body.inscricao?.endpoint;
  if (!endpointValido(endpoint)) throw new HttpError(400, 'endpoint');
  const keys = body.inscricao?.keys;
  if (method === 'POST' && (!base64url(keys?.auth, 16) || !base64url(keys?.p256dh, 65) ||
      Buffer.from(keys.p256dh, 'base64url')[0] !== 4)) throw new HttpError(400, 'chaves');
  const id = sha256(endpoint);
  const ref = db.doc(doc);
  return db.runTransaction(async tx => {
    const atuais = (await tx.get(ref)).data()?.itens || {};
    const anterior = atuais[id];
    if (method === 'DELETE') {
      if (!anterior) return;
      if (anterior.uid !== uid) throw new HttpError(403, 'inscricao');
      delete atuais[id];
    } else {
      if (!anterior && Object.keys(atuais).length >= limite) throw new HttpError(409, 'limite-aparelhos');
      atuais[id] = { uid, endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh }, versao: crypto.randomUUID() };
    }
    tx.set(ref, { itens: atuais });
  });
}

async function expirarInscricao(db, id, captured, doc = docInscricoes) {
  const ref = db.doc(doc);
  await db.runTransaction(async tx => {
    const atuais = (await tx.get(ref)).data()?.itens || {};
    if (atuais[id]?.versao !== captured.versao) return;
    delete atuais[id];
    tx.set(ref, { itens: atuais });
  });
}

export async function reservarEnvio(db, id, prova, now) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{20}$/.test(id) ||
      typeof prova !== 'string' || !hex64.test(prova)) throw new HttpError(400, 'pedido');
  const pedido = db.doc(`cotacoes/${id}`);
  const envio = db.doc(`_pushDispatches/${id}`);
  const janela = db.doc('_push/limite');
  const hora = new Date(now).toISOString().slice(0, 13);
  return db.runTransaction(async tx => {
    const [documento, recebido, limite] = await tx.getAll(pedido, envio, janela);
    const d = documento.data();
    if (!d || d.alertaHash !== sha256(prova)) throw new HttpError(404, 'pedido');
    if (recebido.exists) return null;
    const idade = now - d.createdAt?.toMillis?.();
    if (d.protocolo !== `MD-${id.slice(-6).toUpperCase()}` || d.status !== 'nova' || !['site', 'app'].includes(d.fonte) ||
        !servicosValidos.has(d.servico) || !Number.isFinite(idade) || idade < -30_000 || idade > 15 * 60_000) {
      throw new HttpError(409, 'pedido-fora-da-janela');
    }
    const anterior = limite.data();
    const n = anterior?.hora === hora ? anterior.n : 0;
    if (n >= 60 || (anterior?.hora && anterior.hora > hora)) throw new HttpError(429, 'limite');
    tx.set(janela, { hora, n: n + 1 });
    tx.create(envio, { estado: 'reservado', criadoEm: new Date(now) });
    return { servico: d.servico, envio, cotacao: d };
  });
}

export async function enviarParaAdmins({ db, auth, send }, payload, interessado = async () => true) {
  const itens = (await db.doc(docInscricoes).get()).data()?.itens || {};
  const resultados = await Promise.allSettled(Object.entries(itens).map(async ([key, sub]) => {
    if (!endpointValido(sub.endpoint)) return false;
    let user;
    try { user = await auth.getUser(sub.uid); } catch (e) {
      if (e.code !== 'auth/user-not-found') throw e;
    }
    if (!adminAtivo(user)) {
      await expirarInscricao(db, key, sub);
      return false;
    }
    if (!await interessado(sub.uid)) return false;
    // Verifica se a inscrição ainda estava ativa imediatamente antes do envio.
    const atuais = (await db.doc(docInscricoes).get()).data()?.itens;
    if (atuais?.[key]?.versao !== sub.versao) return false;
    try {
      await send({ endpoint: sub.endpoint, keys: sub.keys }, payload);
      return true;
    } catch (e) {
      if (e.statusCode !== 404 && e.statusCode !== 410) throw e;
      await expirarInscricao(db, key, sub);
      return false;
    }
  }));
  const enviados = resultados.filter(r => r.status === 'fulfilled' && r.value).length;
  const falhas = resultados.filter(r => r.status === 'rejected').length;
  return { enviados, falhas };
}

// Notificação nativa para uma pessoa da equipe (tarefa nova, ordem para conferir, devolução).
export async function enviarParaEquipe({ db, send }, uid, payload) {
  const doc = docEquipe(uid);
  const [inscricoes, perfil] = await Promise.all([db.doc(doc).get(), db.doc(`equipe/${uid}`).get()]);
  const itens = inscricoes.data()?.itens || {};
  const ativo = perfil.data()?.ativo === true;
  const resultados = await Promise.allSettled(Object.entries(itens).map(async ([key, sub]) => {
    if (!endpointValido(sub.endpoint) || sub.uid !== uid || !ativo) {
      await expirarInscricao(db, key, sub, doc);
      return false;
    }
    try {
      await send({ endpoint: sub.endpoint, keys: sub.keys }, payload);
      return true;
    } catch (e) {
      if (e.statusCode !== 404 && e.statusCode !== 410) throw e;
      await expirarInscricao(db, key, sub, doc);
      return false;
    }
  }));
  return {
    enviados: resultados.filter(r => r.status === 'fulfilled' && r.value).length,
    falhas: resultados.filter(r => r.status === 'rejected').length
  };
}

export async function enviarReservado({ db, auth, send }, id, reserva, sugestao = null) {
  // Reserva durável antes de efeitos externos. Uma tentativa incerta nunca é reenviada.
  const protocolo = `MD-${id.slice(-6).toUpperCase()}`;
  const valor = Number.isSafeInteger(sugestao)
    ? (sugestao / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null;
  const payload = JSON.stringify({
    titulo: valor ? `Novo pedido · confirme o preço` : `Novo pedido · ${reserva.servico}`,
    corpo: valor ? `${protocolo} · ${reserva.servico} · Sugestão ${valor} — toque para conferir e aprovar`
      : `Protocolo ${protocolo} — toque para abrir`,
    url: `gestao.html#p-${id}`,
    tag: id
  });
  const { enviados, falhas } = await enviarParaAdmins({ db, auth, send }, payload);
  await reserva.envio.update({ estado: 'finalizado', enviados, falhas });
  return { enviados, falhas };
}
