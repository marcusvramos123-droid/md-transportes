import { chavesPush, corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarSessao } from './_comum.mjs';
import { atualizarInscricao, docEquipe } from './_push.mjs';

// Notificação nativa do MD Equipe: o funcionário logado inscreve o próprio celular.
// GET devolve a chave pública; POST/DELETE grava ou remove o aparelho (até 3 por pessoa).
export function equipePush(getServices = servicos, keys = chavesPush) {
  return handler(async req => {
    metodo(req, 'GET', 'POST', 'DELETE');
    const { auth, origin, db } = getServices();
    validarOrigem(req, origin);
    const { uid } = await verificarSessao(req, auth);
    if (req.method !== 'DELETE') {
      const perfil = (await db.doc(`equipe/${uid}`).get()).data();
      if (perfil?.ativo !== true || perfil.provisionando === true) throw new HttpError(403, 'equipe');
    }
    if (req.method === 'GET') return resposta(200, { chave: (await keys()).publicKey });
    await atualizarInscricao(db, uid, req.method, await corpoJson(req), { doc: docEquipe(uid), limite: 3 });
    return resposta(200, { ok: true });
  });
}

export default equipePush();
export const config = { path: '/api/equipe-push' };
