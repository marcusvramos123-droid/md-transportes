// Mantém os apps instalados SEMPRE na versão mais nova, sem precisar reinstalar.
// Ao abrir ou voltar para o app, confere a versão publicada; se mudou, recarrega sozinho.
(function () {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    let trocou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!trocou) { trocou = true; location.reload(); } });
  }
  let versao = null;
  async function conferir() {
    try {
      const r = await fetch('versao.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()).v;
      if (versao === null) { versao = v; return; }
      if (v && v !== versao) {
        // não recarrega no meio de uma digitação
        const ae = document.activeElement;
        if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae.value) return;
        location.reload();
      }
    } catch (e) {}
  }
  conferir();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir(); });
  setInterval(conferir, 5 * 60 * 1000);
})();
