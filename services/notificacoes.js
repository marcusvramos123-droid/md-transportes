import { apiAdministrativa } from '../operacao.js';
import { armazenamento as store } from '../utils/storage.js';

export function notificacoesDaGestao(auth, alertasLigados) {
  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  let filaPush = Promise.resolve();
  function serializarPush(acao) {
    const operacao = filaPush.then(acao);
    filaPush = operacao.catch(() => {});
    return operacao;
  }
  function inscreverPush() {
    return serializarPush(async () => {
      try {
        const user = auth.currentUser;
        if (!alertasLigados() || !('serviceWorker' in navigator) || !('PushManager' in window) ||
            !('Notification' in window) || Notification.permission !== 'granted' || !user) return false;
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg?.active) return false;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          const resposta = await apiAdministrativa(user, '/api/alerta-chave', 'GET');
          if (!resposta.ok) throw new Error('Chave de push indisponível');
          const { chave } = await resposta.json();
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(chave) });
        }
        store.set('md_push_endpoint', sub.endpoint);
        const r = await apiAdministrativa(user, '/api/alerta-inscrever', 'POST', { inscricao: sub.toJSON() });
        store.set('md_push', r.ok);
        return r.ok;
      } catch {
        store.set('md_push', false);
        return false;
      }
    });
  }
  async function desligarAlertas() {
    store.set('md_alertas', false);
    store.set('md_push', false);
    const user = auth.currentUser;
    return serializarPush(async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      const endpoint = sub?.endpoint || store.get('md_push_endpoint', '');
      if (!endpoint) return;
      try {
        const r = await apiAdministrativa(user, '/api/alerta-inscrever', 'DELETE', { endpoint });
        if (!r.ok) throw new Error('Inscrição remota pendente');
        store.set('md_push_endpoint', '');
      } finally {
        await sub?.unsubscribe();
      }
    });
  }
  return { inscreverPush, desligarAlertas };
}

// MD Equipe: notificação nativa de tarefa nova / ordem para conferir, no celular do próprio funcionário.
// Ao sair, o aparelho é retirado do cadastro (celular compartilhado não recebe aviso de outra pessoa).
export function notificacoesDaEquipe(auth) {
  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const suportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const iPhoneSemInstalar = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) &&
    !(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);
  function estado(uid) {
    if (iPhoneSemInstalar()) return 'instalar';
    if (!suportado()) return 'indisponivel';
    if (Notification.permission === 'denied') return 'negado';
    return Notification.permission === 'granted' && store.get('md_equipe_push', '') === uid ? 'ativo' : 'desligado';
  }
  async function inscrever(user) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const r = await apiAdministrativa(user, '/api/equipe-push', 'GET');
      if (!r.ok) throw new Error('chave');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64((await r.json()).chave) });
    }
    const r = await apiAdministrativa(user, '/api/equipe-push', 'POST', { inscricao: sub.toJSON() });
    if (!r.ok) throw new Error('inscricao');
    store.set('md_equipe_push', user.uid);
    store.set('md_equipe_push_endpoint', sub.endpoint);
  }
  async function ativar() {
    const user = auth.currentUser;
    if (!user || !suportado()) return false;
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return false;
    try { await inscrever(user); return true; } catch { return false; }
  }
  // Ao abrir o app: renova a inscrição de quem já tinha ativado (as inscrições expiram às vezes).
  async function renovar() {
    const user = auth.currentUser;
    if (!user || estado(user.uid) !== 'ativo') return;
    try { await inscrever(user); } catch { /* tenta de novo na próxima abertura */ }
  }
  async function sairDoAparelho() {
    const user = auth.currentUser;
    const endpoint = store.get('md_equipe_push_endpoint', '');
    store.set('md_equipe_push', '');
    if (!user || !endpoint) return;
    try { await apiAdministrativa(user, '/api/equipe-push', 'DELETE', { endpoint }); } catch { /* o servidor expira quando a pessoa sai da equipe */ }
  }
  return { estado, ativar, renovar, sairDoAparelho };
}
