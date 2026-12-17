import { linkAcompanhamento } from '../services/acompanhamento.js';
import { CONFIG_PADRAO } from '../services/configuracao.js';
import { iniciarPaginaPublica } from '../services/publico.js';
import { renderizarIcones as icons } from '../components/icons.js';
import { CATALOGO } from '../services/catalogo.js';
import { escaparHTML as esc } from '../utils/dom.js';
import { instalarRolagem } from '../components/rolagem.js';
{
  const WA = CONFIG_PADRAO.whatsapp;

  const servicos = CATALOGO;

  // Layout 3 + 2 no desktop (grid de 6 colunas: cada card ocupa 2; os dois últimos ocupam 3)
  function renderServicos(lista, jaVisivel) {
    document.getElementById('svcGrid').innerHTML = lista.map((s, i) => `
      <article class="svc reveal ${jaVisivel ? 'in' : ''} flex flex-col items-center text-center rounded-2xl border border-slate-200 bg-white p-7 ${i < 3 ? 'lg:col-span-2' : 'lg:col-span-3'}">
        <span class="svc-ico grid h-14 w-14 place-items-center rounded-2xl bg-sky-100 text-amber-500 transition-colors"><i data-lucide="${s.icon}" class="h-7 w-7"></i></span>
        <h3 class="mt-5 text-xl font-bold">${esc(s.t)}</h3>
        <p class="mt-2 flex-1 text-slate-600">${esc(s.d)}</p>
        <button type="button" data-opt="${s.opt}" class="pick mt-6 inline-flex min-h-[44px] items-center gap-2 self-center font-bold text-amber-600 hover:text-navy-900">
          Solicitar cotação <i data-lucide="arrow-right" class="h-4 w-4"></i>
        </button>
      </article>`).join('');
  }
  renderServicos(servicos, false);

  /* ---------- Diferenciais ---------- */
  const difs = [
    { icon: 'shield-check', t: 'Segurança e cuidado com a carga', d: 'Manuseio atento do início ao fim, para sua mercadoria chegar inteira.' },
    { icon: 'users', t: 'Equipe treinada', d: 'Profissionais preparados para carga, descarga e movimentação.' },
    { icon: 'calendar-clock', t: 'Flexibilidade de horários', d: 'Atendimento com hora marcada de segunda a sábado.' },
    { icon: 'message-square-text', t: 'Atendimento direto', d: 'Fale com quem resolve, sem burocracia, pelo WhatsApp.' }
  ];
  document.getElementById('difGrid').innerHTML = difs.map(f => `
    <div class="reveal flex flex-col items-center gap-3 text-center">
      <span class="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-amber-500 text-white"><i data-lucide="${f.icon}" class="h-6 w-6"></i></span>
      <div><h3 class="font-bold text-navy-900">${f.t}</h3><p class="mt-1 text-sm text-slate-600">${f.d}</p></div>
    </div>`).join('');

  /* ---------- Ícones Lucide ---------- */
  try { icons(); } catch (e) {}
  instalarRolagem();

  /* ---------- Header: fundo ao rolar ---------- */
  const header = document.getElementById('header');
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 20);
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

  /* ---------- Menu mobile ---------- */
  const menuBtn = document.getElementById('menuBtn'), mobileNav = document.getElementById('mobileNav');
  menuBtn.addEventListener('click', () => {
    const open = mobileNav.classList.toggle('hidden') === false;
    menuBtn.setAttribute('aria-expanded', open);
  });
  mobileNav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => { mobileNav.classList.add('hidden'); menuBtn.setAttribute('aria-expanded', 'false'); }));

  /* ---------- Animação de entrada ---------- */
  const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));

  /* ---------- Card de serviço → preenche o select e rola para o formulário ---------- */
  // (delegação de evento: continua funcionando quando os cards são redesenhados com dados do banco)
  const sel = document.getElementById('servico');
  document.getElementById('svcGrid').addEventListener('click', ev => {
    const b = ev.target.closest('.pick'); if (!b) return;
    sel.value = b.dataset.opt;
    document.getElementById('contato').scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => document.getElementById('nome').focus({ preventScroll: true }), 600);
  });

  /* ---------- Informações editáveis pelo painel (telefone, horários, endereço, serviços) ---------- */
  let WA_ATUAL = WA;
  document.getElementById('qrBox')?.remove();

  window.MD_aplicarConfig = cfg => {
    if (!cfg) return;
    document.querySelectorAll('[data-cfg]').forEach(el => {
      const v = cfg[el.dataset.cfg];
      if (typeof v === 'string' && v.trim()) el.textContent = v;
    });
    const novoWa = String(cfg.whatsapp || '').replace(/\D/g, '');
    if (novoWa.length >= 12) {
      document.querySelectorAll('a[href*="simular/whatsapp/"]').forEach(a => { a.href = a.href.replace(/simular\/whatsapp\/\d+/, 'simular/whatsapp/' + novoWa); });
      WA_ATUAL = novoWa;
    }
    if (cfg.endereco) {
      document.getElementById('mapsLink').href = '/simular/mapa?api=1&query=' + encodeURIComponent(`${cfg.endereco}, ${cfg.cidade || 'Manaus - AM'}`);
    }
    if (Array.isArray(cfg.servicos) && cfg.servicos.length === servicos.length) {
      renderServicos(servicos.map((s, i) => ({ ...s, t: cfg.servicos[i]?.t || s.t, d: cfg.servicos[i]?.d || s.d })), true);
      try { icons(); } catch (e) {}
    }
  };

  /* ---------- Formulário → mensagem formatada no WhatsApp ---------- */
  const form = document.getElementById('quoteForm'), err = document.getElementById('formError'), ok = document.getElementById('formOk');
  let ultimoPedido;
  form.addEventListener('submit', ev => {
    ev.preventDefault();
    const v = id => document.getElementById(id).value.trim();
    const faltando = [['nome', 'Nome / Empresa'], ['servico', 'Tipo de Serviço'], ['descricao', 'Descrição']].filter(([id]) => !v(id));
    const invalidos = new Set(faltando.map(([id]) => id));
    for (const campo of form.querySelectorAll('[required]')) {
      if (invalidos.has(campo.id)) {
        campo.setAttribute('aria-invalid', 'true');
        campo.setAttribute('aria-describedby', err.id);
      } else {
        campo.removeAttribute('aria-invalid');
        campo.removeAttribute('aria-describedby');
      }
    }
    if (faltando.length) {
      err.textContent = 'Preencha: ' + faltando.map(f => f[1]).join(', ') + '.';
      err.classList.remove('hidden'); ok.classList.add('hidden');
      document.getElementById(faltando[0][0]).focus();
      return;
    }
    err.classList.add('hidden');

    const dados = { nome: v('nome'), contato: v('whats'), servico: v('servico'), origem: v('origem'), destino: v('destino'), descricao: v('descricao') };

    const assinatura = JSON.stringify(dados);
    const robo = !!document.getElementById('empresaSite')?.value;
    if (ultimoPedido?.assinatura !== assinatura || (!ultimoPedido.protocolo && window.MD_novoProtocolo && !robo)) {
      const protocolo = !robo && window.MD_novoProtocolo ? window.MD_novoProtocolo() : null;
      const pedido = { assinatura, protocolo, estado: protocolo ? 'gravando' : 'whatsapp' };
      ultimoPedido = pedido;
      try { window.MD_evento && window.MD_evento('generate_lead', { servico: dados.servico }); } catch {}
      if (protocolo) {
        const atualizar = estado => {
          pedido.estado = estado;
          if (ultimoPedido === pedido) mostrarProtocolo(pedido);
        };
        void window.MD_salvarCotacao(dados, protocolo).then(() => atualizar('recebido'), () => atualizar('whatsapp'));
      }
    }
    const { protocolo } = ultimoPedido;

    // 2) Abre o WhatsApp com a mensagem formatada
    const msg = [
      '*Pedido de Cotação — Site MD Transportes*',
      ...(protocolo ? [`Protocolo: ${protocolo.codigo}`] : []),
      '',
      `*Nome/Empresa:* ${v('nome')}`,
      ...(v('whats') ? [`*WhatsApp:* ${v('whats')}`] : []),
      `*Serviço:* ${v('servico')}`,
      `*Origem:* ${v('origem') || 'Não informado'}`,
      `*Destino:* ${v('destino') || 'Não informado'}`,
      `*Descrição:* ${v('descricao')}`
    ].join('\n');
    const url = `/simular/whatsapp/${WA_ATUAL}?text=${encodeURIComponent(msg)}`;

    document.getElementById('waFallback').href = url;
    mostrarProtocolo(ultimoPedido);
    ok.classList.remove('hidden');
    // O link permanece acessível na mesma página se o navegador bloquear a nova aba.
    try { window.open(url, '_blank', 'noopener'); } catch {}
  });

  function mostrarProtocolo({ protocolo, estado }) {
    ok.dataset.estado = estado === 'recebido' ? 'confirmado' : 'pendente';
    const mensagem = estado === 'recebido' ? ' Cotação recebida.' :
      estado === 'gravando' ? ' Gravação aguardando confirmação.' : ' Envie pelo WhatsApp.';
    const rastreio = document.getElementById('rastreioSite');
    const link = estado === 'recebido' && protocolo ? linkAcompanhamento(protocolo.codigo, protocolo.token) : '';
    rastreio.classList.toggle('hidden', !link);
    if (link) rastreio.href = link;
    else rastreio.removeAttribute('href');
    document.getElementById('protoTxt').textContent = `${protocolo ? ' Protocolo ' + protocolo.codigo + '.' : ''}${mensagem} `;
  }

  document.getElementById('year').textContent = new Date().getFullYear();
}

void iniciarPaginaPublica('site', config => window.MD_aplicarConfig(config));
