import webpush from 'web-push';
import { adaptadorEvidencias, objetosConfigurados } from './_evidencias.mjs';
import { chavesPush, corpoJson, handler, metodo, resposta, servicos, validarOrigem, verificarDono, verificarSessao } from './_comum.mjs';
import { administrativa, operarOrdem } from './_ordens.mjs';
import { enviarParaAdmins } from './_push.mjs';

async function prepararEnvio() {
  const { subject, publicKey, privateKey } = await chavesPush();
  return (sub, payload) => webpush.sendNotification(sub, payload, {
    TTL: 3600, timeout: 5000, vapidDetails: { subject, publicKey, privateKey }
  });
}

// Ordem conferida pelo escritório: avisa a Gestão na hora (sem esperar a agenda de 15 min).
async function avisarAprovacao({ db, auth }, prepare, id) {
  try {
    const send = await prepare();
    const protocolo = 'MD-' + id.slice(-6).toUpperCase();
    await enviarParaAdmins({ db, auth, send }, JSON.stringify({
      titulo: 'Ordem conferida · aprove', corpo: `${protocolo} — toque para aprovar ou devolver`,
      url: `gestao.html#p-${id}`, tag: id
    }));
  } catch { /* O aviso fica no painel da Gestão mesmo sem push. */ }
}

export function ordens(getServices = servicos, prepare = prepararEnvio) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin, app, objetos = objetosConfigurados(app) } = getServices();
    validarOrigem(req, origin);
    const sessao = await verificarSessao(req, auth);
    const dados = await corpoJson(req, 850_000);
    const gestor = administrativa(dados.acao);
    if (gestor) await verificarDono(req, auth);
    const resultado = await operarOrdem(db, { gestor, uid: sessao.uid }, dados, adaptadorEvidencias(db, objetos));
    if (dados.acao === 'enviar' && !resultado.repetida) await avisarAprovacao({ db, auth }, prepare, dados.id);
    return resposta(200, { ok: true, ...resultado });
  });
}

export default ordens();
export const config = { path: '/api/ordens' };
