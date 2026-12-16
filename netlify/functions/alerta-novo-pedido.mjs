import webpush from 'web-push';
import { chavesPush, corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem } from './_comum.mjs';
import { enviarReservado, reservarEnvio } from './_push.mjs';
import { sugerirOrcamento } from './_sugestao.mjs';

async function prepararEnvio() {
  const { subject, publicKey, privateKey } = await chavesPush();
  return (sub, payload) => webpush.sendNotification(sub, payload, {
    TTL: 900, timeout: 5000, vapidDetails: { subject, publicKey, privateKey }
  });
}

export function alertaNovoPedido(getServices = servicos, prepare = prepararEnvio, clock = Date.now) {
  return handler(async req => {
    metodo(req, 'POST');
    const { origin, appCheck, appId, db, auth } = getServices();
    validarOrigem(req, origin);
    const token = req.headers.get('x-firebase-appcheck');
    if (!appCheck || !appId || !token || token.length > 8192) throw new HttpError(401, 'app-check');
    const atestado = await appCheck.verifyToken(token).catch(() => null);
    if (atestado?.appId !== appId) throw new HttpError(401, 'app-check');
    const { id, prova } = await corpoJson(req, 512);
    const send = await prepare();
    const reserva = await reservarEnvio(db, id, prova, clock());
    if (!reserva) return resposta(200, { ok: true, duplicado: true });
    const sugestao = await sugerirOrcamento(db, id, reserva.cotacao);
    const resultado = await enviarReservado({ db, auth, send }, id, reserva, sugestao);
    return resposta(resultado.falhas ? 502 : 200, { ok: resultado.falhas === 0, ...resultado });
  });
}

export default alertaNovoPedido();
export const config = { path: '/api/alerta-novo-pedido' };
