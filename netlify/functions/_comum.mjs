import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function resposta(status, corpo) {
  return Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });
}

export function handler(action) {
  return async (req, context) => {
    try {
      return await action(req, context);
    } catch (error) {
      if (error instanceof HttpError) return resposta(error.status, { erro: error.message });
      console.warn('Falha interna em função MD.');
      return resposta(503, { erro: 'indisponivel' });
    }
  };
}

export function metodo(req, ...permitidos) {
  if (!permitidos.includes(req.method)) throw new HttpError(405, 'metodo');
}

// MD_PUBLIC_ORIGIN aceita uma lista separada por vírgula (domínio próprio + endereço
// antigo da Netlify), para os apps já instalados continuarem funcionando na troca de domínio.
export function validarOrigem(req, origin) {
  const permitidas = String(origin || '').split(',').map(o => o.trim()).filter(Boolean);
  const daRequisicao = new URL(req.url).origin;
  if (!permitidas.includes(daRequisicao) ||
      (req.method !== 'GET' && req.headers.get('origin') !== daRequisicao)) {
    throw new HttpError(403, 'origem');
  }
}

export async function corpoJson(req, limite = 4096) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json' || !req.body) {
    throw new HttpError(400, 'json');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.byteLength;
    if (size > limite) throw new HttpError(413, 'limite-corpo');
    chunks.push(chunk);
  }
  let parsed;
  try { parsed = JSON.parse(Buffer.concat(chunks)); } catch { throw new HttpError(400, 'json'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'json');
  return parsed;
}

export function adminAtivo(user) {
  return user && !user.disabled && user.emailVerified === true && user.customClaims?.mdAdmin === true;
}

export async function verificarSessao(req, auth) {
  const match = /^Bearer (\S{1,8192})$/.exec(req.headers.get('authorization') || '');
  if (!match) throw new HttpError(401, 'login');
  const token = await auth.verifyIdToken(match[1], true).catch(() => null);
  if (!token?.uid) throw new HttpError(401, 'login');
  return token;
}

export async function verificarDono(req, auth) {
  const token = await verificarSessao(req, auth);
  if (token.mdAdmin !== true || token.email_verified !== true ||
      !adminAtivo(await auth.getUser(token.uid).catch(() => null))) {
    throw new HttpError(403, 'administrador');
  }
  return token;
}

export function servicos() {
  const projectId = process.env.MD_FIREBASE_PROJECT;
  const mode = process.env.MD_BACKEND_MODE;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const dbHost = process.env.FIRESTORE_EMULATOR_HOST;
  let options;
  const live = mode === 'live';
  if (mode === 'emulator' && projectId === 'demo-md-transportes' &&
      authHost === '127.0.0.1:9099' && dbHost === '127.0.0.1:8080') {
    options = { projectId };
  } else if (live && projectId === PROJETO_PRODUCAO && !authHost && !dbHost) {
    options = { projectId, credential: cert(contaDeServico(projectId)) };
  } else {
    throw new Error('Ambiente do backend não autorizado');
  }
  const app = getApps().find(a => a.name === 'md-backend') || initializeApp(options, 'md-backend');
  if (app.options.projectId !== projectId) throw new Error('Projeto inicializado divergente');
  return {
    app,
    auth: getAuth(app),
    db: getFirestore(app),
    appCheck: live ? getAppCheck(app) : null,
    appId: process.env.MD_FIREBASE_APP_ID,
    origin: process.env.MD_PUBLIC_ORIGIN,
    // Mesmo domínio que o app Equipe usa no login (o build de produção troca o do front).
    equipeDominio: live ? '@equipe.mdtransportes.com.br' : '@equipe.example.test'
  };
}

// ---------- Produção (MD_BACKEND_MODE=live) ----------
export const PROJETO_PRODUCAO = 'md-transportes-d36e1';

// Conta de serviço vinda do cofre da Netlify. Aceita o JSON inteiro (ou em base64)
// em MD_SERVICE_ACCOUNT_JSON, ou só os dois campos necessários (MD_SA_CLIENT_EMAIL e
// MD_SA_PRIVATE_KEY), que cabem no limite de tamanho das variáveis das Functions.
function contaDeServico(projectId) {
  const bruto = process.env.MD_SERVICE_ACCOUNT_JSON;
  let conta;
  if (bruto) {
    const texto = bruto.trim().startsWith('{') ? bruto : Buffer.from(bruto, 'base64').toString('utf8');
    try { conta = JSON.parse(texto); } catch { throw new Error('Conta de serviço inválida'); }
  } else {
    conta = {
      project_id: projectId,
      client_email: process.env.MD_SA_CLIENT_EMAIL,
      private_key: String(process.env.MD_SA_PRIVATE_KEY || '').replace(/\\n/g, '\n')
    };
  }
  if (conta.project_id !== projectId || !conta.client_email || !conta.private_key?.includes('PRIVATE KEY')) {
    throw new Error('Conta de serviço ausente ou de outro projeto');
  }
  return { projectId: conta.project_id, clientEmail: conta.client_email, privateKey: conta.private_key };
}

// Par VAPID do Web Push. No ar, usa MD_VAPID_PUBLIC/MD_VAPID_PRIVATE se existirem;
// senão, o mesmo par que a V1 já guardou no cofre da Netlify (Blobs md-alertas/vapid),
// para os aparelhos inscritos continuarem recebendo. Só cria um par novo se não houver nenhum.
let vapidEmCache = null;
export async function chavesPush() {
  if (process.env.MD_BACKEND_MODE !== 'live') throw new Error('Web Push externo desativado fora de produção');
  if (vapidEmCache) return vapidEmCache;
  const subject = process.env.MD_VAPID_SUBJECT || 'mailto:marcusvramos321@gmail.com';
  let publicKey = process.env.MD_VAPID_PUBLIC, privateKey = process.env.MD_VAPID_PRIVATE;
  if (!publicKey || !privateKey) {
    const { getStore } = await import('@netlify/blobs');
    const loja = getStore({ name: 'md-alertas', consistency: 'strong' });
    let par = await loja.get('vapid', { type: 'json' });
    if (!par?.publicKey || !par?.privateKey) {
      const webpush = (await import('web-push')).default;
      await loja.setJSON('vapid', webpush.generateVAPIDKeys());
      par = await loja.get('vapid', { type: 'json' });
    }
    ({ publicKey, privateKey } = par);
  }
  vapidEmCache = { subject, publicKey, privateKey };
  return vapidEmCache;
}
