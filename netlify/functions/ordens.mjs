import { adaptadorEvidencias, objetosConfigurados } from './_evidencias.mjs';
import { corpoJson, handler, metodo, resposta, servicos, validarOrigem, verificarDono, verificarSessao } from './_comum.mjs';
import { administrativa, operarOrdem } from './_ordens.mjs';

export function ordens(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin, app, objetos = objetosConfigurados(app) } = getServices();
    validarOrigem(req, origin);
    const sessao = await verificarSessao(req, auth);
    const dados = await corpoJson(req, 850_000);
    const gestor = administrativa(dados.acao);
    if (gestor) await verificarDono(req, auth);
    const resultado = await operarOrdem(db, { gestor, uid: sessao.uid }, dados, adaptadorEvidencias(db, objetos));
    return resposta(200, { ok: true, ...resultado });
  });
}

export default ordens();
export const config = { path: '/api/ordens' };
