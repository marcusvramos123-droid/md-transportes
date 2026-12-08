export const firebaseConfig = Object.freeze({ apiKey: 'demo-api-key', projectId: 'demo-md-transportes' });
export const FIREBASE_SDK_VERSION = '10.12.2';

const auths = new WeakSet();
const bancos = new WeakSet();
export async function importarFirebase(modulo) {
  if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') {
    throw new Error('Execute o pacote pelo servidor local de desenvolvimento');
  }
  if (!['app', 'auth', 'firestore'].includes(modulo)) throw new Error('Módulo indisponível em desenvolvimento');
  const sdk = await import(`/__sdk/firebase-${modulo}.js`);
  if (modulo === 'app') return {
    ...sdk,
    initializeApp(config, nome) {
      if (config !== firebaseConfig) throw new Error('Configuração fora do projeto demo');
      return sdk.initializeApp(config, nome);
    }
  };
  if (modulo === 'auth') return {
    ...sdk,
    getAuth(app) {
      const auth = sdk.getAuth(app);
      if (!auths.has(auth)) {
        sdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        auths.add(auth);
      }
      return auth;
    }
  };
  return {
    ...sdk,
    getFirestore(app) {
      const banco = sdk.getFirestore(app);
      if (!bancos.has(banco)) {
        sdk.connectFirestoreEmulator(banco, '127.0.0.1', 8080);
        bancos.add(banco);
      }
      return banco;
    }
  };
}

export async function protegerApp() {}
export async function tokenAppCheck() { return 'atestado-local-sintetico'; }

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
