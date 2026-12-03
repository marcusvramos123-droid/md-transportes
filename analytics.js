// =====================================================================
//  MEDIÇÃO (Google Analytics) — MD Transportes
//  Liga sozinho quando o firebase-config.js tiver o "measurementId" (G-XXXX).
//  Mede: visitas, cliques no WhatsApp, pedidos enviados e instalação do app.
//  Não envia nome, telefone nem endereço do cliente.
// =====================================================================
import { firebaseConfig } from './firebase-config.js';

const id = firebaseConfig.measurementId;
window.MD_evento = () => {};

if (id && /^G-[A-Z0-9]+$/.test(id)) {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', id, { anonymize_ip: true });
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
  document.head.appendChild(s);

  const pagina = location.pathname.includes('app') ? 'app' : 'site';
  window.MD_evento = (nome, dados = {}) => { try { gtag('event', nome, { origem: pagina, ...dados }); } catch (e) {} };

  // Qualquer clique em link do WhatsApp
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href*="wa.me"], a[href*="whatsapp.com"]');
    if (a) window.MD_evento('contato_whatsapp', { local: a.getAttribute('aria-label') || a.textContent.trim().slice(0, 40) });
    const t = e.target.closest && e.target.closest('a[href^="tel:"]');
    if (t) window.MD_evento('contato_telefone');
  }, true);

  // App instalado na tela inicial
  window.addEventListener('appinstalled', () => window.MD_evento('app_instalado'));
}
