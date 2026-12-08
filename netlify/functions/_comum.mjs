import { getApps, initializeApp } from 'firebase-admin/app';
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

export function validarOrigem(req, origin) {
  if (!origin || new URL(req.url).origin !== origin ||
      (req.method !== 'GET' && req.headers.get('origin') !== origin)) {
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
  if (mode === 'emulator' && projectId === 'demo-md-transportes' &&
      authHost === '127.0.0.1:9099' && dbHost === '127.0.0.1:8080') {
    options = { projectId };
  } else {
    throw new Error('Ambiente do backend não autorizado');
  }
  const app = getApps().find(a => a.name === 'md-backend') || initializeApp(options, 'md-backend');
  if (app.options.projectId !== projectId) throw new Error('Projeto inicializado divergente');
  return {
    app,
    auth: getAuth(app),
    db: getFirestore(app),
    appCheck: null,
    appId: process.env.MD_FIREBASE_APP_ID,
    origin: process.env.MD_PUBLIC_ORIGIN
  };
}

export async function chavesPush() {
  throw new Error('Web Push externo desativado neste pacote');
}
