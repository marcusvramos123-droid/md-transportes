import { chavesPush, handler, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

export function alertaChave(getServices = servicos, keys = chavesPush) {
  return handler(async req => {
    metodo(req, 'GET');
    const { auth, origin } = getServices();
    validarOrigem(req, origin);
    await verificarDono(req, auth);
    return resposta(200, { chave: (await keys()).publicKey });
  });
}

export default alertaChave();
export const config = { path: '/api/alerta-chave' };
