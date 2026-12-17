import { linkAcompanhamento } from '../services/acompanhamento.js';
import { CONFIG_PADRAO } from '../services/configuracao.js';
import { iniciarPaginaPublica } from '../services/publico.js';
import { SERVICOS_APP as SERVICOS } from '../services/catalogo-app.js';
import { porId as $, escaparHTML as esc, ativarAtalhoConteudo } from '../utils/dom.js';
import { renderizarIcones as icons } from '../components/icons.js';
import { instalarRolagem } from '../components/rolagem.js';
import { armazenamento as store } from '../utils/storage.js';

ativarAtalhoConteudo();
{
/* =====================================================================
   DADOS DA EMPRESA (podem ser alterados pelo painel admin → Informações do site)
   ===================================================================== */
const CFG = { ...CONFIG_PADRAO };

const waLink = msg => `/simular/whatsapp/${CFG.whatsapp}${msg ? '?text=' + encodeURIComponent(msg) : ''}`;
const telLink = () => '/simular/telefone/+' + CFG.whatsapp;
const mapsLink = () => '/simular/mapa?api=1&query=' + encodeURIComponent(`${CFG.endereco}, ${CFG.cidade}`);
const dataBR = iso => iso ? new Date(iso + (iso.length === 10 ? 'T12:00' : '')).toLocaleDateString('pt-BR') : '';
const svc = id => SERVICOS.find(s => s.id === id);

/* ---------- componentes visuais ---------- */
const topo = (titulo, voltar) => `
  <header class="safe-top sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-3 pb-3 text-navy-900 backdrop-blur">
    ${voltar ? `<a href="${voltar}" class="grid h-11 w-11 place-items-center rounded-xl hover:bg-slate-100" aria-label="Voltar"><i data-lucide="chevron-left" class="h-6 w-6"></i></a>` : '<span class="w-2"></span>'}
    <h1 class="flex-1 truncate text-lg font-bold">${titulo}</h1>
    <a href="${waLink('Olá, MD Transportes!')}" target="_blank" rel="noopener" class="grid h-11 w-11 place-items-center rounded-xl text-[#1faa52] hover:bg-slate-100" aria-label="WhatsApp"><i data-lucide="message-circle" class="h-6 w-6"></i></a>
  </header>`;

const tileServico = s => `
  <a href="#s-${s.id}" class="press flex flex-col items-center rounded-2xl bg-white p-4 text-center ring-1 ring-slate-200">
    <span class="grid h-12 w-12 place-items-center rounded-xl bg-sky-100 text-amber-500"><i data-lucide="${s.icon}" class="h-6 w-6"></i></span>
    <span class="mt-3 font-bold leading-tight">${esc(s.t)}</span>
    <span class="mt-1 line-clamp-2 text-xs text-slate-500">${esc(s.d)}</span>
  </a>`;

/* =====================================================================
   TELAS
   ===================================================================== */
const TELAS = {

  inicio() {
    const ultima = store.get('md_historico', [])[0];
    return `
    <section class="safe-top relative overflow-hidden bg-gradient-to-b from-sky-200 via-sky-100 to-mist px-5 pb-40 text-navy-900">
      <div class="relative z-10 flex items-center justify-between pt-1">
        <div class="flex items-center gap-3"><img src="icons/logo-md.png" alt="MD Transportes — Conectando destinos" height="48" style="height:48px;width:auto" class="h-12 w-auto"></div>
        <button id="btnInstalar" class="hidden min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-amber-600 shadow-sm"><i data-lucide="download" class="h-4 w-4"></i>Instalar</button>
      </div>
      <svg viewBox="-50 -50 100 100" class="pointer-events-none absolute right-4 top-[4.75rem] h-16 w-16" aria-hidden="true" data-rolagem-bussola>
        <circle r="46" fill="#fff" fill-opacity=".55" stroke="#1f74c0" stroke-opacity=".25" stroke-width="1.5"/>
        <circle r="38" fill="none" stroke="#1f74c0" stroke-opacity=".18" stroke-dasharray="2 4"/>
        <g fill="#55b0e3" opacity=".55"><path d="M0-26 5-5 26 0 5 5 0 26-5 5-26 0-5-5Z" transform="rotate(45)"/></g>
        <path d="M0-40 7-7 40 0 7 7 0 40-7 7-40 0-7-7Z" fill="#1f74c0"/>
        <path d="M0-40 7-7 0 0-7-7Z" fill="#e41e2c"/>
        <circle r="3.5" fill="#fff"/>
      </svg>
      <div class="relative pr-20" data-parallax-some="240">
        <h1 class="mt-7 font-display text-[1.7rem] font-bold leading-[1.18]" style="text-wrap:balance">O que você precisa transportar hoje?</h1>
        <p class="mt-2 text-slate-600">Escolha o serviço e receba sua cotação pelo WhatsApp.</p>
      </div>
      <svg viewBox="0 0 360 132" preserveAspectRatio="xMidYMax slice" class="pointer-events-none absolute inset-x-0 bottom-6 h-[8.5rem] w-full" aria-hidden="true">
        <path d="M0 80 q14-12 28-2 q10-14 26-4 q12-10 24 0 q16-15 32-3 q10-9 22 1 q14-13 30-2 q12-11 26 0 q10-10 24 1 q14-12 30-3 q12-9 24 1 q14-12 30-1 q10-8 22 2 q12-9 22-1 V92 H0Z" fill="#b9d6ec"/>
        <path d="M0 90 H180 Q196 88 206 92 T240 94 H360 V100 H0Z" fill="#d8c39b" opacity=".75"/>
        <path d="M0 90 H170 Q188 92 200 95 T236 98 L0 98Z" fill="#4a4740" opacity=".45"/>
        <rect x="0" y="100" width="360" height="32" fill="#c3cfdb"/>
        <rect x="0" y="100" width="360" height="2" fill="#aebccb"/>
        <line x1="-40" y1="118" x2="400" y2="118" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray="20 16" opacity=".9" data-rolagem-faixa/>
        <g data-rolagem-caminhao="56">
          <rect x="70" y="40" width="160" height="66" rx="6" fill="#fff" stroke="#d3dbe5" stroke-width="1.5"/>
          <image href="icons/logo-md.png" x="76" y="54" width="148" height="46"/>
          <path d="M230 56 H266 L292 86 V106 H230Z" fill="#1f74c0"/><path d="M238 64 H262 L280 86 H238Z" fill="#0c1016" opacity=".85"/>
          <rect x="286" y="96" width="8" height="4" rx="1" fill="#ffd25a"/>
          <g class="roda"><circle cx="105" cy="108" r="14" fill="#05070a"/><circle cx="105" cy="108" r="6" fill="#c7cfdd"/><path d="M105 96v24M93 108h24" stroke="#c7cfdd" stroke-width="2"/></g>
          <g class="roda"><circle cx="265" cy="108" r="14" fill="#05070a"/><circle cx="265" cy="108" r="6" fill="#c7cfdd"/><path d="M265 96v24M253 108h24" stroke="#c7cfdd" stroke-width="2"/></g>
        </g>
      </svg>
    </section>

    <section class="relative -mt-6 px-4">
      <div class="grid grid-cols-2 gap-3">
        ${SERVICOS.map(tileServico).join('')}
        <a href="#contato" class="press flex flex-col items-center justify-center gap-2 rounded-2xl bg-amber-500 p-4 text-center text-white">
          <i data-lucide="headset" class="h-7 w-7"></i>
          <span><span class="block font-bold leading-tight">Não sabe qual escolher?</span><span class="mt-1 block text-xs font-medium">Fale com a gente</span></span>
        </a>
      </div>
    </section>

    ${ultima ? `
    <section class="mt-6 px-4">
      <h2 class="mb-2 text-sm font-bold text-slate-500">Sua última cotação</h2>
      <a href="#minhas" class="press flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <span class="grid h-11 w-11 place-items-center rounded-xl bg-amber-500/15 text-amber-600"><i data-lucide="${svc(ultima.sid)?.icon || 'clipboard-list'}" class="h-5 w-5"></i></span>
        <span class="flex-1"><span class="block font-bold">${esc(ultima.servico)}</span><span class="block text-xs text-slate-500">Protocolo ${esc(ultima.protocolo)} · ${new Date(ultima.quando).toLocaleDateString('pt-BR')}</span></span>
        <i data-lucide="chevron-right" class="h-5 w-5 text-slate-400"></i>
      </a>
    </section>` : ''}

    <section class="mt-6 px-4">
      <div class="grid grid-cols-3 gap-2 rounded-2xl bg-white p-4 text-center text-navy-900 ring-1 ring-slate-200">
        <div><p class="text-xl font-extrabold text-amber-500" data-contar="4" data-prefixo="+" data-sufixo=" anos">+4 anos</p><p class="text-[11px] text-slate-500">de mercado</p></div>
        <div><p class="text-xl font-extrabold text-amber-500">R$ 1 mi</p><p class="text-[11px] text-slate-500">capital social</p></div>
        <div><p class="text-xl font-extrabold text-amber-500">Sob medida</p><p class="text-[11px] text-slate-500">hora marcada</p></div>
      </div>
    </section>

    <section class="mt-4 grid grid-cols-2 gap-3 px-4">
      <a href="${waLink('Olá, MD Transportes!')}" target="_blank" rel="noopener" class="press flex min-h-[54px] items-center justify-center gap-2 md-whatsapp rounded-2xl font-bold"><i data-lucide="message-circle" class="h-5 w-5"></i>WhatsApp</a>
      <a href="${telLink()}" class="press flex min-h-[54px] items-center justify-center gap-2 rounded-2xl bg-white font-bold ring-1 ring-slate-200"><i data-lucide="phone" class="h-5 w-5"></i>Ligar</a>
    </section>

    <p id="dicaIos" class="mx-4 mt-4 hidden rounded-2xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200">
      <strong class="text-navy-900">Instale no iPhone:</strong> toque em <i data-lucide="share" class="inline h-4 w-4"></i> Compartilhar e depois em “Adicionar à Tela de Início”.
    </p>

    <p class="mx-4 mt-4 flex items-center gap-2 text-sm text-slate-500"><i data-lucide="clock" class="h-4 w-4"></i>${esc(CFG.horario1)} · ${esc(CFG.horario2)}</p>`;
  },

  servicos() {
    return topo('Serviços') + `
    <div class="grid gap-3 p-4">
      ${SERVICOS.map(s => `
        <a href="#s-${s.id}" class="press flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <span class="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-sky-100 text-amber-500"><i data-lucide="${s.icon}" class="h-7 w-7"></i></span>
          <span class="flex-1"><span class="block font-bold">${esc(s.t)}</span><span class="mt-0.5 block text-sm text-slate-500">${esc(s.d)}</span></span>
          <i data-lucide="chevron-right" class="h-5 w-5 shrink-0 text-slate-400"></i>
        </a>`).join('')}
    </div>`;
  },

  detalhe(s) {
    return topo(esc(s.t), '#servicos') + `
    <section class="bg-gradient-to-b from-sky-100 to-mist px-5 pb-8 pt-4 text-center text-navy-900">
      <span class="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-amber-500 text-white"><i data-lucide="${s.icon}" class="h-8 w-8"></i></span>
      <h2 class="mt-4 font-display text-2xl font-bold leading-tight">${esc(s.t)}</h2>
      <p class="mt-2 text-slate-600">${esc(s.d)}</p>
    </section>

    <div class="space-y-4 p-4">
      <div class="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h3 class="font-bold">O que está incluso</h3>
        <ul class="mt-3 space-y-2.5">${s.inclui.map(i => `<li class="flex gap-2.5"><i data-lucide="circle-check" class="mt-0.5 h-5 w-5 shrink-0 text-amber-600"></i><span>${esc(i)}</span></li>`).join('')}</ul>
      </div>
      <div class="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h3 class="font-bold">Ideal para</h3>
        <div class="mt-3 flex flex-wrap gap-2">${s.ideal.map(i => `<span class="rounded-full bg-mist px-3 py-1.5 text-sm font-medium">${esc(i)}</span>`).join('')}</div>
      </div>
      <div class="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h3 class="font-bold">Como funciona</h3>
        <ol class="mt-3 space-y-3">${s.passos.map((p, i) => `<li class="flex gap-3"><span class="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-amber-500 text-sm font-bold text-white">${i + 1}</span><span class="pt-0.5">${esc(p)}</span></li>`).join('')}</ol>
      </div>
      <div class="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <h3 class="font-bold">Para a cotação, tenha em mãos</h3>
        <p class="mt-2 text-sm text-slate-600">${s.campos.filter(c => c.k !== 'obs').map(c => esc(c.l)).join(' · ')}</p>
      </div>
      <p class="px-1 text-sm text-slate-500">Dúvidas sobre este serviço? Fale direto com a equipe pelo WhatsApp ${esc(CFG.telefone)}${CFG.email ? ' ou pelo e-mail ' + esc(CFG.email) : ''}.</p>
      <div class="h-20" aria-hidden="true"></div>
    </div>

    <div class="safe-bottom fixed bottom-[66px] left-1/2 z-30 flex w-full max-w-[480px] -translate-x-1/2 gap-2 px-4 pb-2">
      <a href="#c-${s.id}" class="press flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-2xl bg-amber-500 font-bold text-white shadow-lg shadow-amber-500/30"><i data-lucide="clipboard-list" class="h-5 w-5"></i>Solicitar cotação</a>
      <a href="${waLink(`Olá! Tenho uma dúvida sobre ${s.t}.`)}" target="_blank" rel="noopener" class="press grid h-[54px] w-[54px] place-items-center rounded-2xl bg-[#25D366] text-white shadow-lg" aria-label="Dúvida no WhatsApp"><i data-lucide="message-circle" class="h-6 w-6"></i></a>
    </div>`;
  },

  cotar(s) {
    return topo('Cotação', '#s-' + s.id) + `
    <div class="px-4 pt-4">
      <div class="flex items-center gap-3">
        <span class="grid h-11 w-11 place-items-center rounded-xl bg-sky-100 text-amber-500"><i data-lucide="${s.icon}" class="h-5 w-5"></i></span>
        <div><p class="text-xs font-semibold text-slate-600" id="passoTxt" tabindex="-1"></p><p class="font-bold">${esc(s.t)}</p></div>
      </div>
      <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200"><div id="barra" class="h-full rounded-full bg-amber-500 transition-all duration-300"></div></div>
    </div>
    <form id="wiz" class="p-4" novalidate></form>`;
  },

  enviado(r) {
    const link = r.salvo && linkAcompanhamento(r.protocolo, r.token);
    return `
    <section class="safe-top flex min-h-[80dvh] flex-col items-center justify-center px-6 text-center">
      <span class="grid h-20 w-20 place-items-center rounded-full bg-emerald-100 text-emerald-600"><i data-lucide="circle-check" class="h-11 w-11"></i></span>
      <h1 class="mt-5 font-display text-2xl font-bold">${r.salvo ? 'Cotação recebida!' : 'Quase lá!'}</h1>
      <p class="mt-2 text-slate-600" role="status">${r.salvo
        ? 'Nossa equipe já recebeu seu pedido. Para agilizar, confirme também pelo WhatsApp.'
        : r.pendente
          ? 'A gravação ainda não foi confirmada. Você já pode enviar pelo WhatsApp com o mesmo protocolo.'
          : 'Toque no botão abaixo para enviar seu pedido pelo WhatsApp da MD Transportes.'}</p>
      <p class="mt-4 rounded-xl bg-white px-4 py-2 text-sm ring-1 ring-slate-200">Protocolo <strong class="font-mono">${esc(r.protocolo)}</strong></p>
      <a href="${esc(r.wa)}" target="_blank" rel="noopener" class="press mt-6 flex min-h-[56px] w-full items-center justify-center gap-2 md-whatsapp rounded-2xl font-bold"><i data-lucide="send" class="h-5 w-5"></i>${r.salvo ? 'Confirmar no WhatsApp' : 'Enviar no WhatsApp'}</a>
      ${link ? `<a href="${esc(link)}" referrerpolicy="no-referrer" class="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-white font-semibold ring-1 ring-slate-200">Acompanhar pelo link privado</a>` : ''}
      <a href="#minhas" class="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-white font-semibold ring-1 ring-slate-200">Ver minhas cotações</a>
      <a href="#inicio" class="mt-2 min-h-[44px] py-3 text-sm font-semibold text-slate-500">Voltar ao início</a>
    </section>`;
  },

  minhas() {
    const h = store.get('md_historico', []);
    return topo('Minhas cotações') + `
    <div class="p-4">
      ${!h.length ? `
        <div class="mt-8 rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center">
          <i data-lucide="clipboard-list" class="mx-auto h-10 w-10 text-slate-400"></i>
          <p class="mt-3 font-bold">Nenhuma cotação ainda</p>
          <p class="mt-1 text-sm text-slate-500">Suas cotações feitas neste aparelho aparecem aqui.</p>
          <a href="#servicos" class="press mt-5 inline-flex min-h-[48px] items-center rounded-xl bg-amber-500 px-5 font-bold text-white">Fazer uma cotação</a>
        </div>` : `
        <div class="grid gap-3">
          ${h.map((c, i) => { const link = c.salvo && linkAcompanhamento(c.protocolo, c.token); return `
          <article class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <div class="flex items-start justify-between gap-2">
              <div><p class="font-bold">${esc(c.servico)}</p><p class="text-xs text-slate-500">${new Date(c.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · Protocolo ${esc(c.protocolo)}</p></div>
              <span class="rounded-full px-2.5 py-1 text-[11px] font-bold ${c.salvo ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">${c.salvo ? 'Recebida' : c.pendente ? 'Gravação sem confirmação' : 'WhatsApp disponível'}</span>
            </div>
            ${link ? `<a href="${esc(link)}" referrerpolicy="no-referrer" class="mt-2 inline-flex min-h-[44px] items-center font-semibold text-amber-600">Acompanhar pedido</a>` : ''}
            <p class="mt-2 line-clamp-3 whitespace-pre-line text-sm text-slate-600">${esc(c.resumo)}</p>
            <div class="mt-3 flex gap-2">
              <a href="${esc(c.wa)}" target="_blank" rel="noopener" class="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#25D366] text-sm font-bold text-white"><i data-lucide="message-circle" class="h-4 w-4"></i>WhatsApp</a>
              <a href="#c-${esc(c.sid)}" class="flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-mist text-sm font-semibold">Pedir de novo</a>
              <button class="apagar grid h-11 w-11 place-items-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600" data-i="${i}" aria-label="Remover do histórico"><i data-lucide="trash-2" class="h-4 w-4"></i></button>
            </div>
          </article>`; }).join('')}
        </div>
        <p class="mt-4 text-center text-xs text-slate-400">O histórico fica salvo só neste aparelho.</p>`}
    </div>`;
  },

  contato() {
    const card = (href, icon, rotulo, valor, ext) => `
      <a href="${href}" ${ext ? 'target="_blank" rel="noopener"' : ''} class="press flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <span class="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-sky-100 text-amber-500"><i data-lucide="${icon}" class="h-5 w-5"></i></span>
        <span class="flex-1"><span class="block text-xs text-slate-500">${rotulo}</span><span class="block font-bold">${valor}</span></span>
        <i data-lucide="chevron-right" class="h-5 w-5 text-slate-400"></i>
      </a>`;
    return topo('Contato') + `
    <div class="grid gap-3 p-4">
      ${card(waLink('Olá, MD Transportes!'), 'message-circle', 'WhatsApp', esc(CFG.telefone), true)}
      ${card(telLink(), 'phone', 'Ligar', esc(CFG.telefone))}
      ${CFG.email ? card('/simular/email/' + encodeURIComponent(CFG.email) + '?subject=' + encodeURIComponent('Cotação - MD Transportes'), 'mail', 'E-mail', esc(CFG.email)) : ''}
      ${card(mapsLink(), 'map-pin', 'Endereço · abrir no mapa', esc(CFG.endereco) + '<span class="block text-sm font-medium text-slate-500">' + esc(CFG.cidade) + '</span>', true)}
      <div class="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <span class="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-sky-100 text-amber-500"><i data-lucide="clock" class="h-5 w-5"></i></span>
        <span><span class="block text-xs text-slate-500">Horário de atendimento</span><span class="block font-bold">${esc(CFG.horario1)}</span><span class="block text-sm text-slate-500">${esc(CFG.horario2)}</span></span>
      </div>
      <div class="mt-2 rounded-2xl bg-sky-100 p-5 text-sm text-slate-600 ring-1 ring-sky-200">
        <p class="font-bold text-navy-900">Empresa de demonstração (MD Transportes)</p>
        <p class="mt-1">CNPJ: <span class="whitespace-nowrap">00.000.000/0000-00</span></p>
        <p>Desde 2022 · Microempresa · Capital social de R$ 1.000.000,00</p>
        <a href="index.html" class="mt-3 inline-flex min-h-[40px] items-center gap-1.5 font-semibold text-amber-500">Visitar o site <i data-lucide="arrow-up-right" class="h-4 w-4"></i></a>
      </div>
      <a href="equipe.html" class="mt-1 flex min-h-[44px] items-center justify-center gap-1.5 text-sm font-semibold text-slate-400"><i data-lucide="lock" class="h-4 w-4"></i>Área da equipe MD</a>
    </div>`;
  }
};

/* =====================================================================
   COTAÇÃO EM ETAPAS
   ===================================================================== */
let wiz = null;   // { s, passo, dados, contato }

// Campo condicional: se: [chave, começo do valor] mostra o campo só quando a outra escolha combina.
const visivel = (c, dados) => !c.se || String(dados?.[c.se[0]] || '').startsWith(c.se[1]);
const camposVisiveis = (s, dados) => s.campos.filter(c => visivel(c, dados));

function campoHTML(c, val) {
  const id = 'f_' + c.k, req = c.req ? ' <span class="text-md-red" aria-hidden="true">*</span>' : '';
  const label = `<label for="${id}" class="mb-1.5 block text-sm font-semibold">${esc(c.l)}${req}</label>`;
  const v = esc(val || '');
  const obrigatorio = c.req ? 'required' : '';
  if (c.type === 'select') return `<div>${label}<select id="${id}" data-k="${c.k}" ${obrigatorio} class="field"><option value="">Selecione…</option>${c.opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>${c.ajuda ? `<p class="mt-1.5 text-xs leading-relaxed text-slate-500">${esc(c.ajuda)}</p>` : ''}</div>`;
  const ajuda = c.ajuda ? `<p class="mt-1.5 text-xs leading-relaxed text-slate-500">${esc(c.ajuda)}</p>` : '';
  if (c.type === 'chips') return `<div><p class="mb-1.5 text-sm font-semibold" id="${id}_rotulo">${esc(c.l)}${req}${c.req ? '<span class="sr-only"> (obrigatório)</span>' : ''}</p><div class="flex flex-wrap gap-2" id="${id}" role="group" aria-labelledby="${id}_rotulo">${c.opts.map(o => `<button type="button" class="chip min-h-[44px] rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold" data-chip="${c.k}" data-v="${esc(o)}" aria-pressed="${o === val}">${esc(o)}</button>`).join('')}</div>${ajuda}</div>`;
  if (c.type === 'textarea') return `<div>${label}<textarea id="${id}" data-k="${c.k}" ${obrigatorio} rows="3" maxlength="1000" class="field resize-y" placeholder="${esc(c.ph || '')}">${v}</textarea></div>`;
  const extra = c.type === 'number' ? 'inputmode="numeric" min="0"' : '';
  return `<div>${label}<input id="${id}" data-k="${c.k}" ${obrigatorio} type="${c.type}" ${extra} maxlength="120" class="field" value="${v}" placeholder="${esc(c.ph || '')}">${c.ajuda ? `<p class="mt-1.5 text-xs leading-relaxed text-slate-500">${esc(c.ajuda)}</p>` : ''}</div>`;
}

function desenharPasso(focarEtapa = false, rolar = true) {
  const { s, passo } = wiz;
  const titulos = ['Detalhes do serviço', 'Seus dados', 'Revise e envie'];
  $('passoTxt').textContent = `Etapa ${passo + 1} de 3 · ${titulos[passo]}`;
  $('barra').style.width = ((passo + 1) / 3 * 100) + '%';
  let corpo = '';
  if (passo === 0) corpo = camposVisiveis(s, wiz.dados).map(c => campoHTML(c, wiz.dados[c.k])).join('');
  if (passo === 1) {
    const ct = wiz.contato;
    corpo = [
      campoHTML({ k: 'nome', l: 'Nome / Empresa', type: 'text', req: true, ph: 'Como podemos te chamar?' }, ct.nome),
      campoHTML({ k: 'whats', l: 'Seu WhatsApp', type: 'tel', req: true, ph: '(92) 9____-____' }, ct.whats),
      campoHTML({ k: 'email', l: 'E-mail (opcional)', type: 'email', ph: 'voce@empresa.com' }, ct.email),
      campoHTML({ k: 'pref', l: 'Prefere retorno por', type: 'chips', opts: ['WhatsApp', 'Ligação', 'E-mail'] }, ct.pref || 'WhatsApp')
    ].join('');
  }
  if (passo === 2) {
    const linhas = linhasResumo();
    corpo = `
      <div class="rounded-2xl bg-white p-5 ring-1 ring-slate-200">
        <dl class="divide-y divide-slate-100">${linhas.map(([k, v]) => `<div class="flex justify-between gap-4 py-2.5 text-sm"><dt class="text-slate-500">${esc(k)}</dt><dd class="break-words text-right font-semibold">${esc(v)}</dd></div>`).join('')}</dl>
        <button type="button" data-ir="0" class="mt-3 min-h-[44px] text-sm font-semibold text-amber-600">Editar detalhes</button>
      </div>
      <p class="text-xs text-slate-500">Ao enviar, sua cotação vai para a equipe da MD Transportes e você poderá confirmar pelo WhatsApp.</p>`;
  }
  $('wiz').innerHTML = `
    ${passo < 2 ? '<p class="md-required mb-4">Campos marcados com <span aria-hidden="true">*</span> são obrigatórios.</p>' : ''}
    <div class="space-y-4">${corpo}</div>
    <p id="wizErro" class="md-feedback mt-4 hidden" data-estado="erro" role="alert"></p>
    ${passo === 2 ? '<p class="mt-4 text-center text-xs leading-relaxed text-slate-500">Usamos seus dados só para responder a esta cotação. <a href="privacidade.html" class="font-semibold text-amber-600 underline">Aviso de Privacidade</a></p>' : ''}
    <div class="mt-6 flex gap-2">
      ${passo > 0 ? `<button type="button" data-ir="${passo - 1}" class="min-h-[54px] rounded-2xl bg-white px-5 font-semibold ring-1 ring-slate-200">Voltar</button>` : ''}
      <button type="submit" id="btnAvancar" class="press md-button min-h-[54px] flex-1">
        ${passo < 2 ? 'Continuar <i data-lucide="chevron-right" class="h-5 w-5"></i>' : '<i data-lucide="send" class="h-5 w-5"></i> Enviar cotação'}
      </button>
    </div>`;
  icons();
  if (rolar) window.scrollTo(0, 0);
  if (focarEtapa) $('passoTxt').focus({ preventScroll: true });
}

function lerPasso() {
  const alvo = wiz.passo === 0 ? wiz.dados : wiz.contato;
  $('wiz').querySelectorAll('[data-k]').forEach(el => { alvo[el.dataset.k] = el.value.trim(); });
  if (wiz.passo === 0) store.set('md_rascunho_' + wiz.s.id, wiz.dados);
  if (wiz.passo === 1) store.set('md_contato', wiz.contato);
}

function validar() {
  const formulario = $('wiz'), aviso = $('wizErro');
  const erros = [];
  for (const campo of formulario.querySelectorAll('[aria-invalid]')) {
    campo.removeAttribute('aria-invalid');
    campo.removeAttribute('aria-describedby');
  }
  const marcar = (chave, mensagem) => {
    erros.push(mensagem);
    const campo = $('f_' + chave);
    campo.setAttribute('aria-invalid', 'true');
    campo.setAttribute('aria-describedby', aviso.id);
  };
  if (wiz.passo === 0) {
    camposVisiveis(wiz.s, wiz.dados).filter(c => c.req && !wiz.dados[c.k]).forEach(c => marcar(c.k, c.l));
  }
  if (wiz.passo === 1) {
    if (!wiz.contato.nome) marcar('nome', 'Nome / Empresa');
    if (wiz.contato.whats.replace(/\D/g, '').length < 10) marcar('whats', 'WhatsApp com DDD');
    if (wiz.contato.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wiz.contato.email)) marcar('email', 'E-mail válido');
  }
  if (erros.length) {
    aviso.textContent = 'Preencha: ' + erros.join(', ') + '.';
    aviso.classList.remove('hidden');
    const primeiro = formulario.querySelector('[aria-invalid="true"]');
    (primeiro.querySelector('button') || primeiro).focus();
  }
  return !erros.length;
}

function linhasResumo() {
  const r = [['Serviço', wiz.s.t]];
  camposVisiveis(wiz.s, wiz.dados).forEach(c => {
    let v = wiz.dados[c.k];
    if (!v) return;
    if (c.type === 'date') v = dataBR(v);
    r.push([c.l, v]);
  });
  r.push(['Nome / Empresa', wiz.contato.nome], ['WhatsApp', wiz.contato.whats]);
  if (wiz.contato.email) r.push(['E-mail', wiz.contato.email]);
  r.push(['Retorno por', wiz.contato.pref || 'WhatsApp']);
  return r;
}

function enviar() {
  const btn = $('btnAvancar');
  btn.disabled = true; btn.textContent = 'Enviando…';
  const s = wiz.s, d = wiz.dados, ct = wiz.contato;
  const detalhes = {};
  camposVisiveis(s, d).forEach(c => { if (d[c.k] && c.k !== 'obs') detalhes[c.l] = c.type === 'date' ? dataBR(d[c.k]) : d[c.k]; });
  detalhes['Retorno por'] = ct.pref || 'WhatsApp';
  const resumo = Object.entries(detalhes).filter(([k]) => k !== 'Retorno por').map(([k, v]) => `${k}: ${v}`).join('\n');

  // O protocolo é criado antes do envio: o mesmo número aparece no WhatsApp, no histórico do cliente e no app do dono
  const novo = window.MD_novoProtocolo ? window.MD_novoProtocolo() : null;
  const protocolo = novo ? novo.codigo : 'MD-' + Date.now().toString(36).slice(-6).toUpperCase();
  const gravar = novo && window.MD_salvarCotacao;
  const pendente = !!gravar;
  try { window.MD_evento && window.MD_evento('generate_lead', { servico: s.opt }); } catch {}
  const dados = {
    nome: ct.nome, contato: ct.whats, email: ct.email || '', servico: s.opt,
    origem: d.origem || d.local || '', destino: d.destino || '',
    descricao: ((d.obs ? d.obs + '\n\n' : '') + resumo).trim() || s.t, detalhes
  };

  const msg = [
    `*Pedido de Cotação — App MD Transportes*`, `Protocolo: ${protocolo}`, '',
    `*Serviço:* ${s.t}`,
    ...linhasResumo().slice(1).map(([k, v]) => `*${k}:* ${v}`),
    ...(d.obs ? ['', `*Observações:* ${d.obs}`] : [])
  ].join('\n');
  const wa = waLink(msg);

  const envioId = novo?.ref.id || protocolo;
  const hist = store.get('md_historico', []);
  hist.unshift({ envioId, sid: s.id, servico: s.t, protocolo, quando: Date.now(), resumo, wa, salvo: false, pendente });
  store.set('md_historico', hist.slice(0, 30));
  try { localStorage.removeItem('md_rascunho_' + s.id); } catch {}

  ultimoEnvio = { envioId, protocolo, wa, salvo: false, pendente };
  wiz = null;
  location.hash = 'enviado';
  if (gravar) {
    const confirmar = salvo => {
      const atual = store.get('md_historico', []);
      const item = atual.find(x => x.envioId === envioId);
      if (item) { Object.assign(item, { salvo, pendente: false, token: salvo ? novo?.token : undefined }); store.set('md_historico', atual); }
      if (ultimoEnvio?.envioId === envioId) Object.assign(ultimoEnvio, { salvo, pendente: false, token: salvo ? novo?.token : undefined });
      if (['#enviado', '#minhas'].includes(location.hash)) rota();
    };
    void gravar(dados, novo).then(() => confirmar(true), () => confirmar(false));
  }
}
let ultimoEnvio = null;

/* =====================================================================
   NAVEGAÇÃO (rotas por # — o botão voltar do Android funciona)
   ===================================================================== */
const rolagem = instalarRolagem({ tela: $('tela') });
function rota() {
  const r = location.hash.slice(1) || 'inicio';
  let html = '', aba = 'inicio';
  if (r.startsWith('s-') && svc(r.slice(2))) { html = TELAS.detalhe(svc(r.slice(2))); aba = 'servicos'; }
  else if (r.startsWith('c-') && svc(r.slice(2))) { html = TELAS.cotar(svc(r.slice(2))); aba = 'servicos'; }
  else if (r === 'enviado' && ultimoEnvio) { html = TELAS.enviado(ultimoEnvio); aba = 'minhas'; }
  else if (TELAS[r] && !['detalhe', 'cotar', 'enviado'].includes(r)) { html = TELAS[r](); aba = r; }
  else { html = TELAS.inicio(); }

  const tela = $('tela');
  tela.innerHTML = `<div class="screen">${html}</div>`;
  document.querySelectorAll('.tabbtn').forEach(t => { if (t.dataset.tab === aba) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });

  if (r.startsWith('c-') && svc(r.slice(2))) {
    const s = svc(r.slice(2));
    wiz = { s, passo: 0, dados: store.get('md_rascunho_' + s.id, {}), contato: store.get('md_contato', {}) };
    desenharPasso();
  }
  if (r === 'inicio' || !r) prepararInstalacao();
  icons();
  window.scrollTo(0, 0);
  rolagem.atualizar();
}

/* ---------- eventos (delegação) ---------- */
document.addEventListener('click', ev => {
  const chip = ev.target.closest('[data-chip]');
  if (chip) {
    const k = chip.dataset.chip;
    chip.parentElement.querySelectorAll('[data-chip]').forEach(b => b.setAttribute('aria-pressed', b === chip));
    if (wiz) (wiz.passo === 0 ? wiz.dados : wiz.contato)[k] = chip.dataset.v;
    // Uma escolha que mostra ou esconde outros campos redesenha a etapa, sem perder o que já foi digitado.
    if (wiz?.passo === 0 && wiz.s.campos.some(c => c.se?.[0] === k)) {
      lerPasso();
      wiz.dados[k] = chip.dataset.v;
      desenharPasso(false, false);
      $('f_' + k)?.querySelector(`[data-v="${CSS.escape(chip.dataset.v)}"]`)?.focus();
    }
    return;
  }
  const ir = ev.target.closest('[data-ir]');
  if (ir && wiz) { if (wiz.passo < 2) lerPasso(); wiz.passo = +ir.dataset.ir; desenharPasso(true); return; }
  const apagar = ev.target.closest('.apagar');
  if (apagar) { const h = store.get('md_historico', []); h.splice(+apagar.dataset.i, 1); store.set('md_historico', h); rota(); }
});
document.addEventListener('submit', ev => {
  if (ev.target.id !== 'wiz' || !wiz) return;
  ev.preventDefault();
  if (wiz.passo < 2) {
    lerPasso();
    if (!validar()) return;
    wiz.passo++; desenharPasso(true);
  } else enviar();
});
window.addEventListener('hashchange', rota);

/* ---------- instalar o app ---------- */
let pedidoInstalacao = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalacao = e; prepararInstalacao(); });
function prepararInstalacao() {
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (instalado) return;
  const btn = $('btnInstalar');
  if (btn && pedidoInstalacao) {
    btn.classList.remove('hidden'); btn.classList.add('inline-flex');
    btn.onclick = async () => { pedidoInstalacao.prompt(); await pedidoInstalacao.userChoice; pedidoInstalacao = null; btn.classList.add('hidden'); };
  }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (ios && $('dicaIos')) $('dicaIos').classList.remove('hidden');
}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ---------- informações vindas do painel (Firebase) ---------- */
window.MD_aplicarConfig = cfg => {
  if (!cfg) return;
  ['telefone', 'email', 'endereco', 'cidade', 'horario1', 'horario2'].forEach(k => { if (typeof cfg[k] === 'string' && cfg[k].trim()) CFG[k] = cfg[k].trim(); });
  const w = String(cfg.whatsapp || '').replace(/\D/g, '');
  if (w.length >= 12) CFG.whatsapp = w;
  if (Array.isArray(cfg.servicos) && cfg.servicos.length === SERVICOS.length) {
    SERVICOS.forEach((s, i) => { if (cfg.servicos[i]?.t) s.t = cfg.servicos[i].t; if (cfg.servicos[i]?.d) s.d = cfg.servicos[i].d; });
  }
  if (!wiz) rota();
};

rota();
}

void iniciarPaginaPublica('app', config => window.MD_aplicarConfig(config));
