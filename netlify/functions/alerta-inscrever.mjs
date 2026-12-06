// O dono liga o "alerta com o app fechado" no MD Gestão: guarda a inscrição de notificação do celular dele.
import { verificarDono, cofre, resposta } from './_comum.mjs';
import { createHash } from 'node:crypto';

export default async req => {
  if (req.method !== 'POST' && req.method !== 'DELETE') return resposta(405, { erro: 'método' });
  let corpo; try { corpo = await req.json(); } catch { return resposta(400, { erro: 'json' }); }
  try { await verificarDono(corpo.idToken); } catch { return resposta(401, { erro: 'login' }); }
  const sub = corpo.inscricao;
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000 || !sub.keys?.p256dh || !sub.keys?.auth) return resposta(400, { erro: 'inscrição' });
  const chave = 'sub-' + createHash('sha256').update(sub.endpoint).digest('hex').slice(0, 32);
  const loja = cofre();
  if (req.method === 'DELETE') { await loja.delete(chave); return resposta(200, { ok: true }); }
  const { blobs } = await loja.list({ prefix: 'sub-' });
  if (blobs.length >= 10 && !blobs.some(b => b.key === chave)) return resposta(400, { erro: 'limite de aparelhos' });
  await loja.setJSON(chave, { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, desde: Date.now() });
  return resposta(200, { ok: true, aparelhos: blobs.length + (blobs.some(b => b.key === chave) ? 0 : 1) });
};
export const config = { path: '/api/alerta-inscrever' };
