import webpush from 'web-push';
import { adaptadorEvidencias, objetosConfigurados } from './_evidencias.mjs';
import { chavesPush, corpoJson, handler, metodo, resposta, servicos, validarOrigem, verificarDono, verificarSessao } from './_comum.mjs';
import { administrativa, operarOrdem } from './_ordens.mjs';
import { enviarParaAdmins, enviarParaEquipe } from './_push.mjs';

// Aviso de ordem vale por 24 h: celular desligado ou sem sinal recebe quando voltar.
async function prepararEnvio() {
  const { subject, publicKey, privateKey } = await chavesPush();
  return (sub, payload) => webpush.sendNotification(sub, payload, {
    TTL: 86400, timeout: 5000, vapidDetails: { subject, publicKey, privateKey }
  });
}

// Ordem conferida pelo escritório: avisa a Gestão na hora (sem esperar a agenda de 15 min).
async function avisarAprovacao({ db, auth }, prepare, id) {
  try {
    const send = await prepare();
    const protocolo = 'MD-' + id.slice(-6).toUpperCase();
    await enviarParaAdmins({ db, auth, send }, JSON.stringify({
      titulo: 'Ordem conferida · aprove', corpo: `${protocolo} — toque para aprovar ou devolver`,
      url: `gestao.html#p-${id}`, tag: id
    }));
  } catch { /* O aviso fica no painel da Gestão mesmo sem push. */ }
}

// Quem passa a ter a ordem recebe notificação nativa no celular (se ativou no MD Equipe).
const avisaEquipe = ['aprovar', 'atribuir', 'liberar', 'devolver'];
async function avisarResponsavel({ db }, prepare, acao, id) {
  try {
    const o = (await db.doc(`ordens/${id}`).get()).data();
    if (!o?.responsavelUid || !['triagem', 'liberada', 'em_execucao'].includes(o.status)) return;
    const protocolo = 'MD-' + id.slice(-6).toUpperCase();
    const conferir = o.status === 'triagem';
    const titulo = acao === 'devolver' ? 'Ordem devolvida para conferência' : conferir ? 'Nova ordem para conferir' : 'Nova tarefa para você';
    const resto = acao === 'devolver' ? String(o.ultimaDevolucao?.motivo || '') : String(o.servico || '');
    const corpo = `${protocolo} · ${resto}`.slice(0, 97) + (`${protocolo} · ${resto}`.length > 97 ? '…' : '');
    const send = await prepare();
    await enviarParaEquipe({ db, send }, o.responsavelUid, JSON.stringify({ app: 'equipe', titulo, corpo, tag: id }));
  } catch { /* A tarefa continua aparecendo no app (contador e aviso) mesmo sem push. */ }
}

export function ordens(getServices = servicos, prepare = prepararEnvio) {
  return handler(async req => {
    metodo(req, 'POST');
    const { auth, db, origin, app, objetos = objetosConfigurados(app) } = getServices();
    validarOrigem(req, origin);
    const sessao = await verificarSessao(req, auth);
    const dados = await corpoJson(req, 850_000);
    const gestor = administrativa(dados.acao);
    if (gestor) await verificarDono(req, auth);
    const resultado = await operarOrdem(db, { gestor, uid: sessao.uid }, dados, adaptadorEvidencias(db, objetos));
    if (dados.acao === 'enviar' && !resultado.repetida) await avisarAprovacao({ db, auth }, prepare, dados.id);
    if (avisaEquipe.includes(dados.acao) && !resultado.repetida) await avisarResponsavel({ db }, prepare, dados.acao, resultado.id || dados.id);
    return resposta(200, { ok: true, ...resultado });
  });
}

export default ordens();
export const config = { path: '/api/ordens' };
