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
