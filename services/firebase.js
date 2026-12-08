import { firebaseConfig, importarFirebase, protegerApp } from '../firebase-config.js';

export function firebaseConfigurado() {
  return !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('COLE');
}

export async function iniciarFirebase({ autenticacao = false, nome } = {}) {
  const { initializeApp } = await importarFirebase('app');
  const authSDK = autenticacao ? await importarFirebase('auth') : null;
  const firestore = await importarFirebase('firestore');
  const app = nome ? initializeApp(firebaseConfig, nome) : initializeApp(firebaseConfig);
  await protegerApp(app);
  return {
    authSDK,
    auth: authSDK?.getAuth(app),
    firestore,
    db: firestore.getFirestore(app)
  };
}
