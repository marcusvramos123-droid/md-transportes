// Chamado pelo site/app logo depois de salvar um pedido: manda a notificação para o(s) celular(es) do dono.
// Só aceita chamadas do site verdadeiro (App Check) e tem limite contra abuso.
import webpush from 'web-push';
import { verificarAppCheck, cofre, resposta, chavesPush } from './_comum.mjs';

const limpa = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, max);

export default async req => {
  if (req.method !== 'POST') return resposta(405, { erro: 'método' });
  try { await verificarAppCheck(req.headers.get('x-firebase-appcheck')); } catch { return resposta(401, { erro: 'app check' }); }
  let c; try { c = await req.json(); } catch { return resposta(400, { erro: 'json' }); }
  const id = limpa(c.id, 40);
  if (!/^[A-Za-z0-9]{20}$/.test(id)) return resposta(400, { erro: 'id' });
  const servico = limpa(c.servico, 40) || 'Pedido';
  const protocolo = 'MD-' + id.slice(-6).toUpperCase();

  // Limite: no máximo 60 alertas por hora (protege contra quem tentar encher o celular do dono)
  const loja = cofre();
  const hora = new Date().toISOString().slice(0, 13);
  const cont = (await loja.get('contador-' + hora, { type: 'json' })) || { n: 0 };
  if (cont.n >= 60) return resposta(429, { erro: 'limite' });
  await loja.setJSON('contador-' + hora, { n: cont.n + 1 });

  const k = await chavesPush();
  webpush.setVapidDetails('mailto:marcusvramos321@gmail.com', k.publicKey, k.privateKey);
  const msg = JSON.stringify({ titulo: `Novo pedido · ${servico}`, corpo: `Protocolo ${protocolo} — toque para abrir`, url: `gestao.html#p-${id}`, tag: id });
  const { blobs } = await loja.list({ prefix: 'sub-' });
  let enviados = 0;
  await Promise.all(blobs.map(async b => {
    const sub = await loja.get(b.key, { type: 'json' });
    if (!sub) return;
    try { await webpush.sendNotification(sub, msg, { TTL: 86400, urgency: 'high' }); enviados++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await loja.delete(b.key); }
  }));
  return resposta(200, { ok: true, enviados });
};
export const config = { path: '/api/alerta-novo-pedido' };
