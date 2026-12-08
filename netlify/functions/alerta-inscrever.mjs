import { corpoJson, handler, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';
import { atualizarInscricao } from './_push.mjs';

export function alertaInscrever(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST', 'DELETE');
    const { auth, origin, db } = getServices();
    validarOrigem(req, origin);
    const { uid } = await verificarDono(req, auth);
    await atualizarInscricao(db, uid, req.method, await corpoJson(req));
    return resposta(200, { ok: true });
  });
}

export default alertaInscrever();
export const config = { path: '/api/alerta-inscrever' };
