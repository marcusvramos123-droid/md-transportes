// Interação com a rolagem (dedo ou mouse) nas telas que o cliente vê.
// - barra de progresso no topo
// - blocos e cartões entram em cascata quando aparecem na tela
// - elementos com data-parallax andam numa velocidade diferente da página
// - data-rolagem-caminhao: o caminhão do topo "anda" conforme a pessoa rola
// - data-contar: números sobem de zero quando aparecem
// Tudo desliga com "reduzir movimento" do sistema e nada disso esconde conteúdo sem JavaScript.

const reduzido = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function instalarRolagem({ tela = null } = {}) {
  if (!('IntersectionObserver' in window)) return { atualizar() {} };
  const raiz = document.documentElement;
  raiz.classList.add('rolagem');

  const barra = document.createElement('div');
  barra.className = 'md-progresso';
  barra.setAttribute('aria-hidden', 'true');
  document.body.appendChild(barra);

  const visto = new IntersectionObserver(entradas => {
    for (const e of entradas) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('rolagem-in');
      if (e.target.dataset.contar) contar(e.target);
      visto.unobserve(e.target);
    }
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

  function contar(el) {
    const alvo = Number(el.dataset.contar), pre = el.dataset.prefixo || '', suf = el.dataset.sufixo || '';
    if (!Number.isFinite(alvo) || reduzido()) { el.textContent = pre + alvo + suf; return; }
    const ini = performance.now(), dur = 900;
    const passo = t => {
      const p = Math.min(1, (t - ini) / dur), v = Math.round(alvo * (1 - Math.pow(1 - p, 3)));
      el.textContent = pre + v + suf;
      if (p < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }

  // Marca os blocos de uma tela nova. Cartões de uma grade entram um depois do outro.
  function atualizar() {
    if (!tela) return;
    const alvos = new Set();
    tela.querySelectorAll('section, .grid > *, [data-rolagem]').forEach(el => {
      if (el.closest('[data-rolagem-ignorar]') || el.classList.contains('rolagem-alvo')) return;
      if (el.matches('section') && el.querySelector(':scope > .grid, :scope > div > .grid, .grid')) return; // a grade cuida dos filhos
      alvos.add(el);
    });
    let ordem = 0, ultimoPai = null;
    for (const el of alvos) {
      if (el.parentElement !== ultimoPai) { ordem = 0; ultimoPai = el.parentElement; }
      el.classList.add('rolagem-alvo');
      el.style.setProperty('--atraso', `${Math.min(ordem++, 8) * 60}ms`);
      visto.observe(el);
    }
    tela.querySelectorAll('[data-contar]').forEach(el => visto.observe(el));
    quadro();
  }

  let pendente = false;
  function quadro() {
    if (pendente) return;
    pendente = true;
    requestAnimationFrame(() => {
      pendente = false;
      const y = window.scrollY, max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      barra.style.transform = `scaleX(${Math.min(1, y / max)})`;
      barra.classList.toggle('ativa', y > 8);
      if (reduzido()) return;
      document.querySelectorAll('[data-parallax]').forEach(el => {
        const f = Number(el.dataset.parallax) || 0.2;
        el.style.transform = `translate3d(0, ${(y * f).toFixed(1)}px, 0)`;
      });
      document.querySelectorAll('[data-parallax-some]').forEach(el => {
        const alcance = Number(el.dataset.parallaxSome) || 220;
        const p = Math.min(1, y / alcance);
        el.style.opacity = String(1 - p * 0.85);
        el.style.transform = `translate3d(0, ${(-p * 18).toFixed(1)}px, 0) scale(${(1 - p * 0.04).toFixed(3)})`;
      });
      document.querySelectorAll('[data-rolagem-caminhao]').forEach(el => {
        const p = Math.min(1, y / 260), dist = Number(el.dataset.rolagemCaminhao) || 60;
        el.style.transform = `translate(${(p * dist).toFixed(1)}px, 0)`;
        el.style.setProperty('--giro', `${(y * 2.2).toFixed(0)}deg`);
      });
      // a faixa da estrada corre debaixo do caminhão
      document.querySelectorAll('[data-rolagem-faixa]').forEach(el => { el.style.strokeDashoffset = String(-(y * 0.9).toFixed(1)); });
      // a rosa-dos-ventos gira como uma bússola
      document.querySelectorAll('[data-rolagem-bussola]').forEach(el => { el.style.transform = `rotate(${(y * 0.35).toFixed(1)}deg)`; });
    });
  }

  window.addEventListener('scroll', quadro, { passive: true });
  window.addEventListener('resize', quadro, { passive: true });
  atualizar();
  return { atualizar };
}
