import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';
import { podeTriar } from '../../utils/papeis.js';

// O dono liga ou desliga a conferência de ordens (triagem) para alguém da equipe.
// Por padrão o escritório confere; este ajuste vale para qualquer função.
export async function definirTriagem({ db }, body) {
  const { uid, podeTriar: valor } = body || {};
  if (!body || !Object.keys(body).every(k => ['uid', 'podeTriar'].includes(k)) ||
      typeof uid !== 'string' || !/^[A-Za-z0-9_-]{6,128}$/.test(uid) || typeof valor !== 'boolean') {
    throw new HttpError(400, 'dados-triagem');
  }
  const ref = db.doc(`equipe/${uid}`);
  return db.runTransaction(async tx => {
    const perfil = (await tx.get(ref)).data();
    if (!perfil || perfil.provisionando === true) throw new HttpError(404, 'pessoa');
    tx.update(ref, { podeTriar: valor });
    return { uid, podeTriar: podeTriar({ ...perfil, podeTriar: valor }) };
  });
}

export function equipeTriagem(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const services = getServices();
    validarOrigem(req, services.origin);
    await verificarDono(req, services.auth);
    return resposta(200, await definirTriagem(services, await corpoJson(req)));
  });
}

export default equipeTriagem();
export const config = { path: '/api/equipe-triagem' };
