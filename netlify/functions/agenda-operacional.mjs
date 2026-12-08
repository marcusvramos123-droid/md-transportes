import webpush from 'web-push';
import { avaliarPrazos, entregarAvisos } from './_avisos-operacionais.mjs';
import { enviarParaAdmins } from './_push.mjs';
import { chavesPush, servicos } from './_comum.mjs';
import { adaptadorEvidencias, objetosConfigurados } from './_evidencias.mjs';

export default async () => {
  if (process.env.MD_AUTOMACAO_OPERACIONAL !== '1' || process.env.MD_BACKEND_MODE !== 'live') {
    return new Response(null, { status: 204 });
  }
  const { db, auth, app } = servicos();
  await avaliarPrazos(db);
  const objetos = objetosConfigurados(app);
  if (objetos) {
    const candidatos = await db.collection('_evidenciasPreparadas').where('estado', 'in', ['preparado', 'limpando'])
      .where('expiraEm', '<=', new Date())
      .limit(20).get();
    const evidencias = adaptadorEvidencias(db, objetos);
    for (const item of candidatos.docs) await evidencias.limpar(item.ref);
  }
  const vapidDetails = await chavesPush();
  const send = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 900, timeout: 5000, vapidDetails });
  await entregarAvisos(db, (payload, tipo) => enviarParaAdmins({ db, auth, send }, JSON.stringify(payload),
    async uid => ((await db.doc(`_preferenciasOperacionais/${uid}`).get()).data()?.push || []).includes(tipo)));
  return new Response(null, { status: 204 });
};
export const config = { schedule: '*/15 * * * *' };
