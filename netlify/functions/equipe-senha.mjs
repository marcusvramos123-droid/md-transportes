import { corpoJson, handler, HttpError, metodo, resposta, servicos, validarOrigem, verificarDono } from './_comum.mjs';

// O dono define uma nova senha para alguém da equipe. Também corrige o e-mail de login
// para o domínio que o app Equipe usa, e encerra as sessões abertas com a senha antiga.
const DOMINIOS = ['@equipe.mdtransportes.com.br', '@equipe.example.test'];

function validar(body) {
  const { uid, senha } = body || {};
  if (!body || !Object.keys(body).every(k => ['uid', 'senha'].includes(k)) ||
      typeof uid !== 'string' || !/^[A-Za-z0-9_-]{6,128}$/.test(uid) ||
      typeof senha !== 'string' || senha.length < 6 || Buffer.byteLength(senha) > 128) {
    throw new HttpError(400, 'dados-senha');
  }
  return { uid, senha };
}

export async function trocarSenha({ db, auth, equipeDominio = '@equipe.example.test' }, body) {
  const { uid, senha } = validar(body);
  const perfil = await db.doc(`equipe/${uid}`).get();
  const usuario = perfil.data()?.usuario;
  if (!perfil.exists || perfil.data().provisionando === true || typeof usuario !== 'string' ||
      !/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new HttpError(404, 'pessoa');
  const user = await auth.getUser(uid).catch(() => null);
  // Nunca mexe em conta de administrador nem em conta fora da equipe.
  if (!user || Object.keys(user.customClaims || {}).length ||
      !DOMINIOS.some(d => String(user.email || '').endsWith(d))) throw new HttpError(409, 'conta-fora-da-equipe');
  await auth.updateUser(uid, { email: usuario + equipeDominio, password: senha });
  await auth.revokeRefreshTokens(uid);
  return { uid, usuario };
}

export function equipeSenha(getServices = servicos) {
  return handler(async req => {
    metodo(req, 'POST');
    const services = getServices();
    validarOrigem(req, services.origin);
    await verificarDono(req, services.auth);
    return resposta(200, await trocarSenha(services, await corpoJson(req)));
  });
}

export default equipeSenha();
export const config = { path: '/api/equipe-senha' };
