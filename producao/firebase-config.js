// =====================================================================
//  CONFIGURAÇÃO DO FIREBASE — PRODUÇÃO (projeto md-transportes-d36e1)
//  Substitui o firebase-config.js de desenvolvimento no build da Netlify
//  (producao/aplicar.mjs). Mesma API do arquivo DEV.
//  Esses dados NÃO são senha: são públicos. O banco é protegido pelas
//  regras (firestore.rules) e pelo App Check.
// =====================================================================
export const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyDs5ZkuIBsn78Ttjg5-7Pk4jNyPmWjtORo',
  authDomain: 'md-transportes-d36e1.firebaseapp.com',
  projectId: 'md-transportes-d36e1',
  storageBucket: 'md-transportes-d36e1.firebasestorage.app',
  messagingSenderId: '888788545624',
  appId: '1:888788545624:web:823219691e24e0b08a1a2d',
  measurementId: 'G-181HMLJS5E'
});
export const FIREBASE_SDK_VERSION = '10.12.2';
export const RECAPTCHA_SITE_KEY = '6LdR_kAuAAAAAHrurC27Mjpm9KQwqkPDVIB8YJRG';

const MODULOS = ['app', 'auth', 'firestore', 'app-check'];
const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/`;

export async function importarFirebase(modulo) {
  if (!MODULOS.includes(modulo)) throw new Error('Módulo Firebase indisponível');
  return import(`${base}firebase-${modulo}.js`);
}

// App Check (reCAPTCHA Enterprise): uma instância por app Firebase.
// A primeira instância criada é a usada para os tokens das APIs (/api/*).
const instancias = new WeakMap();
let principal = null;

export async function protegerApp(app) {
  if (!app || instancias.has(app)) return;
  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await importarFirebase('app-check');
    const ac = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),
      isTokenAutoRefreshEnabled: true
    });
    instancias.set(app, ac);
    principal ??= ac;
  } catch (e) {
    console.warn('App Check não iniciou.');
  }
}

async function garantirPrincipal() {
  if (principal) return principal;
  const { getApps, initializeApp } = await importarFirebase('app');
  const app = getApps().find(a => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
  await protegerApp(app);
  return principal;
}

export async function tokenAppCheck() {
  const ac = await garantirPrincipal();
  if (!ac) throw new Error('App Check indisponível');
  const { getToken } = await importarFirebase('app-check');
  return (await getToken(ac, false)).token;
}

export async function provaDoAlerta() {
  if (!globalThis.crypto?.subtle) return null;
  const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  const prova = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(prova));
  return { prova, alertaHash: hex(new Uint8Array(hash)) };
}

export async function avisarDono(id, prova) {
  if (!prova) return;
  try {
    const token = await tokenAppCheck();
    const r = await fetch('/api/alerta-novo-pedido', {
      method: 'POST', keepalive: true,
      headers: { 'content-type': 'application/json', 'x-firebase-appcheck': token },
      body: JSON.stringify({ id, prova })
    });
    if (!r.ok) console.warn('Alerta ao dono não confirmado:', r.status);
  } catch {
    console.warn('Alerta ao dono indisponível.');
  }
}

export async function persistirCotacao(id, gravar, { criarProva = provaDoAlerta, avisar = avisarDono } = {}) {
  const prova = await criarProva().catch(() => null);
  await gravar(prova ? { alertaHash: prova.alertaHash } : {});
  if (prova) void Promise.resolve().then(() => avisar(id, prova.prova)).catch(() => {});
}
