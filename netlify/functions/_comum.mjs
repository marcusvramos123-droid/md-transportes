// Funções compartilhadas pelos alertas (verificação de login e do App Check, e o "cofre" de inscrições)
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getStore } from '@netlify/blobs';

export const PROJETO_ID = 'md-transportes-d36e1';
export const PROJETO_NUM = '888788545624';
export const ADMINS = ['marcusvramos321@gmail.com'];
const LOGIN_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const APPCHECK_JWKS = createRemoteJWKSet(new URL('https://firebaseappcheck.googleapis.com/v1/jwks'));

export const resposta = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// Token de login do Firebase: tem que ser de um administrador
export async function verificarDono(idToken) {
  const { payload } = await jwtVerify(String(idToken || ''), LOGIN_JWKS, { issuer: `https://securetoken.google.com/${PROJETO_ID}`, audience: PROJETO_ID });
  if (!ADMINS.includes(String(payload.email || '').toLowerCase())) throw new Error('não é administrador');
  return payload;
}
// Token do App Check: prova que o pedido veio do site/app verdadeiro
export async function verificarAppCheck(token) {
  const { payload } = await jwtVerify(String(token || ''), APPCHECK_JWKS, { issuer: `https://firebaseappcheck.googleapis.com/${PROJETO_NUM}` });
  const aud = [].concat(payload.aud || []);
  if (!aud.includes(`projects/${PROJETO_NUM}`) && !aud.includes(`projects/${PROJETO_ID}`)) throw new Error('App Check de outro projeto');
  return payload;
}
export const cofre = () => getStore({ name: 'md-alertas', consistency: 'strong' });

// Chaves do Web Push: criadas aqui mesmo na primeira vez e guardadas no cofre da Netlify.
// A chave secreta nunca sai do servidor e ninguém precisa copiá-la.
export async function chavesPush() {
  const loja = cofre();
  let k = await loja.get('vapid', { type: 'json' });
  if (!k) {
    const webpush = (await import('web-push')).default;
    const novas = webpush.generateVAPIDKeys();
    await loja.setJSON('vapid', novas);
    k = await loja.get('vapid', { type: 'json' });
  }
  return k;
}
