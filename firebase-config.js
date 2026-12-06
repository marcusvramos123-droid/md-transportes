// =====================================================================
//  CONFIGURAÇÃO DO FIREBASE — MD Transportes (projeto md-transportes-d36e1)
//  Esses dados NÃO são senha: podem ficar públicos no site.
//  Quem protege o banco são as regras do arquivo firestore.rules.
// =====================================================================
export const firebaseConfig = {
  apiKey: "AIzaSyDs5ZkuIBsn78Ttjg5-7Pk4jNyPmWjtORo",
  authDomain: "md-transportes-d36e1.firebaseapp.com",
  projectId: "md-transportes-d36e1",
  storageBucket: "md-transportes-d36e1.firebasestorage.app",
  messagingSenderId: "888788545624",
  appId: "1:888788545624:web:823219691e24e0b08a1a2d",
  measurementId: "G-181HMLJS5E"
};

// E-mails de quem é dono/administrador (entram no MD Gestão). Os mesmos estão no firestore.rules.
export const ADMINS = ['marcusvramos321@gmail.com'];

// App Check (Google reCAPTCHA): só o app verdadeiro consegue falar com o banco de dados.
export const RECAPTCHA_SITE_KEY = '6LdR_kAuAAAAAHrurC27Mjpm9KQwqkPDVIB8YJRG';
let appCheck = null, getTokenAC = null;
export async function protegerApp(app) {
  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js');
    appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
    getTokenAC = getToken;
  } catch (e) { console.warn('App Check não iniciou:', e); }
}

// Alerta grátis no celular do dono (Web Push pelas funções da Netlify), mesmo com o app fechado.
export async function avisarDono(id, servico) {
  try {
    if (!appCheck) return;
    const { token } = await getTokenAC(appCheck);
    await fetch('/api/alerta-novo-pedido', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-firebase-appcheck': token }, body: JSON.stringify({ id, servico }) });
  } catch (e) { console.warn('Alerta ao dono não enviado:', e); }
}
