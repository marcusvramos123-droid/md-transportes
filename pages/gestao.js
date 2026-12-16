import { instalarAutomacao, botoesAutomacao, botaoEstimativa } from '../components/automacao.js';
import { instalarOrdens, botaoOrdem, botaoOrdens } from '../components/ordens.js';
import { CAMPOS_CONFIG as CAMPOS, CONFIG_PADRAO, repositorioConfiguracao } from '../services/configuracao.js';
import { CATALOGO, SERVICOS_PADRAO as SVC_PADRAO, iconeDoServico as iconeServico } from '../services/catalogo.js';
import { protocoloDaCotacao as protocolo, somenteDigitos as soNum, diaOperacional as diaHoje, doisDigitos as zz, fmtCnpj, fusoOperacional } from '../utils/format.js';
import { notificacoesDaGestao } from '../services/notificacoes.js';
import { repositorioEquipe, usuarioEquipe } from '../services/equipe.js';
import { iniciarFirebase, firebaseConfigurado } from '../services/firebase.js';
import { repositorioCotacoes } from '../services/cotacoes.js';
import { vincularLogin } from '../components/login.js';
import { criarBloqueio } from '../components/bloqueio.js';
import { porId as $, escaparHTML as esc, alternarTelas, ativarAtalhoConteudo } from '../utils/dom.js';
import { renderizarIcones as icons } from '../components/icons.js';
import { armazenamento as store } from '../utils/storage.js';
import { STATUS_COTACAO as STATUS, administrador, apiAdministrativa, etapasDaCotacao, dadosExportados } from '../operacao.js';
import { podeTriar } from '../utils/papeis.js';

ativarAtalhoConteudo();

/* ---------------- utilidades ---------------- */
const show = v => alternarTelas(['vSetup', 'vLogin', 'vApp'], v, 'vApp');

// Pipeline do pedido: do pedido novo até o pós-venda
const ETAPAS = ['nova', 'orcamento', 'agendado', 'andamento', 'concluida'];
const CURTA = { nova: 'Novo', orcamento: 'Orçamento', agendado: 'Agenda', andamento: 'Execução', concluida: 'Entregue' };
const fmtR = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHoraBR = v => v ? new Date(v).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const quando = p => p.createdAt?.toDate ? p.createdAt.toDate() : new Date();
const relativo = d => {
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'agora'; if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `há ${h} h`;
  if (h < 48) return 'ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};
const waCliente = p => {
  let n = soNum(p.contato); if (n.length < 10) return '';
  if (!n.startsWith('55')) n = '55' + n;
  return `/simular/whatsapp/${n}?text=${encodeURIComponent(`Olá, ${p.nome}! Aqui é da MD Transportes, sobre a sua cotação ${protocolo(p)} de ${p.servico}.`)}`;
};
const badge = s => `<span class="md-badge" data-estado="${esc(s === 'concluida' ? 'confirmado' : s)}">${STATUS[s] || esc(s)}</span>`;

if (!firebaseConfigurado()) {
  show('vSetup');
} else {
  const cliente = await iniciarFirebase({ autenticacao: true });
  const { auth, authSDK } = cliente;
  const { onIdTokenChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } = authSDK;
  const cotacao = repositorioCotacoes(cliente);
  const configuracao = repositorioConfiguracao(cliente);
  const { db, firestore } = cliente;
  const { collection, query, orderBy, limit, onSnapshot, serverTimestamp, where, getDocs } = firestore;
  const equipe = repositorioEquipe(cliente);
  const ordens = instalarOrdens(cliente, { gestor: true });
  const automacao = instalarAutomacao(cliente, async () => {
    const dados = await getDocs(query(collection(db, 'equipe'), where('ativo', '==', true)));
    return dados.docs.map(d => ({ id: d.id, ...d.data() }));
  });

  let pedidos = [], conhecidos = null, parar = null, filtro = 'todos', busca = '', confirmar = null;
  let ordensAprovacao = [], pararOrdens = null;   // ordens conferidas pelo escritório, esperando a Gestão
  const rascunho = {};   // anotações digitadas e ainda não salvas, por pedido
  const pf = {};         // campos do pipeline (valor, data, equipe) digitados e ainda não enviados
  const campo = (p, k) => pf[p.id]?.[k] ?? (k === 'valor' && p.status === 'nova' && p.precoConfirmado != null ? p.precoConfirmado : p[k]) ?? '';
  // Tempo decorrido em texto curto ("3 h", "2 dias") para frases como "Sem resposta há…".
  const decorrido = p => { const h = horas(p); return h < 1 ? 'menos de 1 h' : h < 24 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} ${Math.floor(h / 24) === 1 ? 'dia' : 'dias'}`; };
  const desde = p => p.etapaEm?.toDate ? p.etapaEm.toDate() : quando(p);
  const horas = p => (Date.now() - desde(p)) / 36e5;

  /* ---------------- login ---------------- */
  const msg = (t, ok) => { const e = $('loginMsg'); e.textContent = t; e.className = 'rounded-lg px-3 py-2 text-sm ' + (ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'); };
  const bloqueio = criarBloqueio({ uid: () => uidGestao, nome: () => 'Gestão', sair: () => { void signOut(auth); } });
  vincularLogin($('loginForm'),
    () => { bloqueio.confiarProximoLogin(); return signInWithEmailAndPassword(auth, $('email').value.trim(), $('senha').value); },
    () => { bloqueio.aoSair(); msg('E-mail ou senha incorretos.'); });
  $('btnReset').addEventListener('click', async () => {
    const e = $('email').value.trim(); if (!e) return msg('Digite seu e-mail acima e toque de novo.');
    try { await sendPasswordResetEmail(auth, e); msg('Enviamos um link para criar uma nova senha.', true); } catch (er) { msg('Não foi possível enviar. Confira o e-mail.'); }
  });

  let sessao = 0;
  let uidGestao = null;
  onIdTokenChanged(auth, async user => {
    const ciclo = ++sessao;
    const acesso = await administrador(user).catch(() => false);
    if (ciclo !== sessao) return;
    if (!acesso || uidGestao !== user?.uid) {
      ordens.limpar(); automacao.limpar();
      parar?.(); parar = null; pararOrdens?.(); pararOrdens = null; ordensAprovacao = [];
      eqParadas.forEach(f => f()); eqParadas = []; eqDiaOuvido = null;
      pedidos = []; eqPontos = []; eqEntregas = []; eqPessoas = [];
      uidGestao = null;
      bloqueio.aoSair();
      $('tela').replaceChildren();
      try { localStorage.removeItem('md_dono'); } catch {}
    }
    if (!acesso) {
      show('vLogin');
      if (user) {
        msg('Use uma conta administrativa com e-mail verificado. Para acesso de funcionário, abra o MD Equipe.');
        await signOut(auth);
      }
      return;
    }
    if (uidGestao === user.uid) return;
    uidGestao = user.uid;
    try { localStorage.setItem('md_dono', '1'); } catch {}
    show('vApp'); conhecidos = null; ouvir(); rota(); icons();
    bloqueio.aoEntrar();
    if (alertasLigados()) inscreverPush().then(() => { if (location.hash === '#ajustes') rota(true); });
  });

  /* ---------------- pedidos em tempo real ---------------- */
  function ouvir() {
    $('sinal').textContent = 'Conectando…';
    pararOrdens?.();
    pararOrdens = onSnapshot(query(collection(db, 'ordens'), where('status', '==', 'aprovacao'), limit(100)), s => {
      ordensAprovacao = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => o.status === 'aprovacao');
      if (location.hash === '' || location.hash === '#inicio') rota(true);
    }, e => console.warn(e));
    parar = cotacao.observar(400, registros => {
      pedidos = registros;
      const ids = new Set(pedidos.map(p => p.id));
      if (conhecidos) {
        const novos = pedidos.filter(p => !conhecidos.has(p.id));
        if (novos.length) alertar(novos);
      }
      conhecidos = ids;
      $('sinal').innerHTML = '<span class="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500 align-middle"></span>Ao vivo · recebendo pedidos';
      atualizarBadge();
      const ae = document.activeElement;
      const digitando = ae && ae.id !== 'busca' && ae.closest?.('#tela') && /INPUT|TEXTAREA|SELECT/.test(ae.tagName);
      if (location.hash !== '#ajustes' && !digitando) rota(true);
    }, err => {
      $('sinal').textContent = err.code === 'permission-denied' ? 'Sem permissão administrativa.' : 'Sem conexão. Tentando de novo…';
    });
  }

  function atualizarBadge() {
    const n = pedidos.filter(p => p.status === 'nova').length;
    $('badge').textContent = n; $('badge').classList.toggle('hidden', !n);
    document.title = n ? `(${n}) MD Gestão` : 'MD Gestão';
    try { n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.(); } catch (e) {}
  }

  /* ---------------- alertas de novo pedido ---------------- */
  let audio = null;
  const alertasLigados = () => store.get('md_alertas', false);
  function bip() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, .18].forEach((t, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = i ? 1046 : 784; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(.0001, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(.25, audio.currentTime + t + .02);
        g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + t + .16);
        o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .18);
      });
    } catch (e) {}
  }
  let toastTimer = null;
  function alertar(novos) {
    const p = novos[0];
    $('toastTxt').textContent = `${p.servico} · ${p.nome}`;
    $('toast').querySelector('.text-md-red').textContent = 'Novo pedido';
    $('toastSub').textContent = `${protocolo(p)}${novos.length > 1 ? ` e mais ${novos.length - 1}` : ''} · toque para abrir`;
    $('toast').dataset.id = p.id;
    $('toast').classList.remove('off');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('off'), 7000);
    if (!alertasLigados()) return;
    bip(); try { navigator.vibrate?.([200, 100, 200]); } catch (e) {}
    if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible' && !store.get('md_push', false)) {
      navigator.serviceWorker?.getRegistration().then(reg => reg?.showNotification(`Novo pedido · ${p.servico}`, {
        body: `${p.nome} — ${protocolo(p)}`, tag: p.id, icon: 'icons/gestao-192.png', badge: 'icons/gestao-192.png', data: { url: `gestao.html#p-${p.id}` }
      }));
    }
  }
  $('toast').addEventListener('click', () => { $('toast').classList.add('off'); location.hash = $('toast').dataset.id ? 'p-' + $('toast').dataset.id : 'ajustes'; });
  // Alerta com o app FECHADO: inscreve este celular no Web Push (grátis, pelas funções da Netlify)
  const { inscreverPush, desligarAlertas } = notificacoesDaGestao(auth, alertasLigados);
  async function ligarAlertas() {
    store.set('md_alertas', true); bip();
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) {} }
    await inscreverPush();
    rota(true);
  }
  $('btnAlertas').addEventListener('click', () => { if (!alertasLigados()) { ligarAlertas(); return; } filtro = 'nova'; if (location.hash === '#pedidos') rota(true); else location.hash = 'pedidos'; });

  /* ---------------- backup grátis ---------------- */
  async function fazerBackup() {
    const msg = $('bkMsg'), fotos = $('bkFotos')?.checked;
    msg.textContent = 'Juntando os dados…';
    try {
      const pega = async nome => (await getDocs(collection(db, nome))).docs.map(d =>
        dadosExportados(d.id, d.data(), fotos));
      const dados = { geradoEm: new Date().toISOString(), sistema: 'MD Transportes', fotosIncluidas: !!fotos };
      for (const c of ['cotacoes', 'ordens', 'equipe', 'ponto', 'entregas', 'config']) dados[c] = await pega(c);
      const blob = new Blob([JSON.stringify(dados, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `backup-MD-${new Date().toISOString().slice(0, 10)}${fotos ? '-com-fotos' : ''}.json`; a.click();
      store.set('md_backup', Date.now());
      msg.textContent = `✓ Backup baixado: ${dados.cotacoes.length} pedidos, ${dados.ordens.length} ordens, ${dados.ponto.length} pontos, ${dados.entregas.length} entregas.`;
    } catch (e) { msg.textContent = 'Não foi possível: ' + (e.code || e.message); }
  }
  // Lembrete semanal de backup
  setTimeout(() => { const u = store.get('md_backup', 0); if (auth.currentUser && Date.now() - u > 7 * 864e5) { $('toastSub').textContent = 'Ajustes → Baixar backup agora'; $('toastTxt').textContent = 'Lembrete: faça o backup da semana'; $('toast').querySelector('.text-md-red').textContent = 'Backup'; $('toast').dataset.id = ''; $('toast').classList.remove('off'); setTimeout(() => $('toast').classList.add('off'), 8000); } }, 8000);

  /* ---------------- telas ---------------- */
  const cardPedido = p => `
    <a href="#p-${esc(p.id)}" class="press flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ${p.status === 'nova' ? 'ring-md-red/40' : 'ring-slate-200'}">
      <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl ${p.status === 'nova' ? 'bg-md-red/10 text-md-red' : 'bg-sky-100 text-amber-500'}"><i data-lucide="${iconeServico(p.servico)}" class="h-5 w-5"></i></span>
      <span class="flex-1">
        <span class="flex items-start justify-between gap-2"><span class="font-bold leading-tight">${esc(p.nome)}</span>${badge(p.status)}</span>
        <span class="mt-0.5 block text-sm text-slate-600">${esc(p.servico)}${p.origem || p.destino ? ' · ' + [p.origem, p.destino].filter(Boolean).map(esc).join(' → ') : ''}</span>
        <span class="mt-1 block text-xs text-slate-500">${esc(protocolo(p))} · ${relativo(quando(p))} · ${p.fonte === 'app' ? 'App' : 'Site'}${p.valor ? ' · <b class="text-navy-900">' + fmtR(p.valor) + '</b>' : ''}</span>
        ${p.status === 'agendado' && p.agendadoPara ? `<span class="mt-1 flex items-center gap-1 text-xs font-semibold text-[#5b3fb8]"><i data-lucide="calendar-clock" class="h-3.5 w-3.5"></i>${esc(dataHoraBR(p.agendadoPara))}${p.equipe ? ' · ' + esc(p.equipe) : ''}</span>` : ''}
      </span>
    </a>`;

  // Pedido que chegou com orçamento calculado pela tabela e ainda espera a confirmação do dono.
  const precisaConfirmarPreco = p => !!p.sugestao && Number.isFinite(p.sugestao.total) && !p.estimativaAprovada &&
    !p.ordemId && p.status === 'nova';
  function precisaAtencao() {
    const lista = [];
    const agora = Date.now();
    pedidos.forEach(p => {
      if (precisaConfirmarPreco(p)) lista.push([p, `Confirme o preço sugerido: ${fmtR(p.sugestao.total / 100)}`]);
      else if (p.status === 'nova' && horas(p) > 2) lista.push([p, `Sem resposta há ${decorrido(p)}`]);
      if (p.status === 'orcamento' && horas(p) > 48) lista.push([p, 'Orçamento sem retorno há mais de 2 dias: lembre o cliente']);
      if (p.status === 'agendado' && p.agendadoPara && new Date(p.agendadoPara) < agora - 3 * 36e5) lista.push([p, p.ordemId
        ? 'A data da ordem já passou e o serviço não começou: confira com o funcionário ou reagende'
        : 'A data agendada já passou: inicie ou remarque']);
      if (p.status === 'concluida' && !p.posVenda && horas(p) > 24 && horas(p) < 24 * 30) lista.push([p, 'Falta o pós-venda (pedir avaliação)']);
    });
    return lista;
  }
  function telaInicio() {
    const agora = new Date();
    const doMes = d => d.getMonth() === agora.getMonth() && d.getFullYear() === agora.getFullYear();
    const n = s => pedidos.filter(p => p.status === s).length;
    const ult30 = pedidos.filter(p => Date.now() - quando(p) < 30 * 864e5);
    const porServ = CATALOGO.map(({ opt: s, icon: ic }) => [s, ic, ult30.filter(p => p.servico === s).length]);
    const max = Math.max(1, ...porServ.map(x => x[2]));
    const app = ult30.filter(p => p.fonte === 'app').length, site = ult30.length - app;
    const pctApp = ult30.length ? Math.round(app / ult30.length * 100) : 0;
    const atencao = precisaAtencao();
    const novos = n('nova');
    const faturado = pedidos.filter(p => p.status === 'concluida' && doMes(desde(p))).reduce((t, p) => t + Number(p.valor || 0), 0);
    const aberto = pedidos.filter(p => ['orcamento', 'agendado', 'andamento'].includes(p.status)).reduce((t, p) => t + Number(p.valor || 0), 0);
    const hojeS = agora.toDateString(), amanhaS = new Date(Date.now() + 864e5).toDateString();
    const agenda = pedidos.filter(p => p.status === 'agendado' && p.agendadoPara && [hojeS, amanhaS].includes(new Date(p.agendadoPara).toDateString()))
      .sort((a, b) => new Date(a.agendadoPara) - new Date(b.agendadoPara));
    const funil = ETAPAS.map(s => [s, s === 'concluida' ? pedidos.filter(p => p.status === s && doMes(desde(p))).length : n(s)]);
    const fmax = Math.max(1, ...funil.map(x => x[1]));
    // Resultados dos últimos 30 dias: conversão, ticket médio e faturamento por serviço
    const orc30 = pedidos.filter(p => Number(p.valor) > 0 && Date.now() - desde(p) < 30 * 864e5);
    const fechados = orc30.filter(p => ['agendado', 'andamento', 'concluida'].includes(p.status));
    const perdidos = orc30.filter(p => p.status === 'cancelada');
    const decididos = fechados.length + perdidos.length;
    const conversao = decididos ? Math.round(fechados.length / decididos * 100) : null;
    const entregues30 = pedidos.filter(p => p.status === 'concluida' && Number(p.valor) > 0 && Date.now() - desde(p) < 30 * 864e5);
    const ticket = entregues30.length ? entregues30.reduce((t, p) => t + Number(p.valor), 0) / entregues30.length : 0;
    const fatServ = CATALOGO.map(({ opt: s, icon: ic }) => [s, ic, entregues30.filter(p => p.servico === s).reduce((t, p) => t + Number(p.valor), 0)]).filter(x => x[2] > 0).sort((a, b) => b[2] - a[2]);
    const fsMax = Math.max(1, ...fatServ.map(x => x[2]));
    const hora = agora.getHours(), saud = hora < 5 || hora >= 18 ? 'Boa noite' : hora < 12 ? 'Bom dia' : 'Boa tarde';
    const nAtencao = new Set(atencao.map(([p]) => p.id)).size;
    const titulo = nAtencao ? `${nAtencao} ${nAtencao > 1 ? 'pedidos precisam' : 'pedido precisa'} de atenção`
      : novos ? `${novos} ${novos > 1 ? 'pedidos novos' : 'pedido novo'} para orçar` : 'Tudo em dia por aqui';
    return `
    <section class="bg-gradient-to-b from-sky-100 to-mist px-4 pb-2 pt-5">
      <p class="text-sm font-semibold text-slate-500">${saud}!</p>
      <h1 class="font-display text-[1.6rem] font-bold leading-tight">${titulo}</h1>
      ${(!alertasLigados() || !store.get('md_push', false)) && !('Notification' in window && Notification.permission === 'denied') ? `<button id="btnLigarAlertas" class="press mt-4 flex w-full items-center gap-3 rounded-2xl bg-amber-500 p-4 text-left text-white">
        <i data-lucide="bell-ring" class="h-6 w-6 shrink-0"></i><span><span class="block font-bold">${alertasLigados() ? 'Receber avisos com o app fechado' : 'Ativar avisos no celular'}</span><span class="block text-sm text-white">Pedido novo e preço para confirmar, mesmo com o app fechado</span></span></button>` : ''}
    </section>

    ${ordensAprovacao.length ? `<section class="mx-4 mt-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300">
      <p class="font-bold">${ordensAprovacao.length === 1 ? '1 ordem conferida aguardando sua aprovação' : `${ordensAprovacao.length} ordens conferidas aguardando sua aprovação`}</p>
      <p class="mt-1 text-sm text-slate-600">O escritório conferiu cliente, rota e notas. Aprove para liberar ao motorista, ou devolva com o motivo.</p>
      <button type="button" data-lista-ordens data-filtro-inicial="aprovacao" class="md-button mt-3 w-full">Ver e aprovar</button></section>` : ''}
    ${atencao.length ? `<section class="mx-4 mt-3 rounded-2xl bg-white p-4 ring-1 ring-md-red/40">
      <h2 class="flex items-center gap-2 font-bold text-md-red"><i data-lucide="alert-triangle" class="h-5 w-5"></i>Precisa de atenção</h2>
      <div class="mt-2 divide-y divide-slate-100">${atencao.slice(0, 6).map(([p, m]) => `<a href="#p-${esc(p.id)}" class="flex items-center gap-3 py-2.5"><span class="flex-1"><span class="block text-sm font-bold">${esc(p.nome)} · ${esc(protocolo(p))}</span><span class="block text-xs text-slate-600">${esc(m)}</span></span><i data-lucide="chevron-right" class="h-4 w-4 text-slate-400"></i></a>`).join('')}</div>
    </section>` : ''}

    <section class="mx-4 mt-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h2 class="font-bold">Funil de pedidos</h2>
      <div class="mt-3 space-y-2">${funil.map(([s, c]) => `
        <a href="#pedidos" data-f="${s}" class="block"><div class="flex items-center justify-between text-sm"><span class="font-semibold">${s === 'concluida' ? 'Entregues no mês' : STATUS[s]}</span><span class="font-bold tabular-nums">${c}</span></div>
        <div class="mt-1 h-2.5 overflow-hidden rounded-full bg-sky-100"><div class="h-full rounded-full ${s === 'nova' ? 'bg-md-red' : s === 'concluida' ? 'bg-emerald-600' : 'bg-amber-500'}" style="width:${c / fmax * 100}%"></div></div></a>`).join('')}
      </div>
    </section>

    <section class="grid grid-cols-2 gap-3 px-4 pt-3">
      <div class="rounded-2xl bg-white p-4 ring-1 ring-slate-200"><p class="text-sm text-slate-500">Faturado no mês</p><p class="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">${fmtR(faturado)}</p><p class="text-xs text-slate-500">pedidos entregues</p></div>
      <div class="rounded-2xl bg-white p-4 ring-1 ring-slate-200"><p class="text-sm text-slate-500">Em aberto</p><p class="mt-1 text-2xl font-extrabold text-amber-600 tabular-nums">${fmtR(aberto)}</p><p class="text-xs text-slate-500">orçados e agendados</p></div>
    </section>

    <section class="mx-4 mt-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h2 class="font-bold">Resultados</h2><p class="text-xs text-slate-500">Últimos 30 dias</p>
      <div class="mt-3 grid grid-cols-2 gap-3">
        <div class="rounded-xl bg-mist p-3"><p class="text-xs text-slate-600">Taxa de conversão</p><p class="mt-0.5 text-2xl font-extrabold tabular-nums text-navy-900">${conversao === null ? '—' : conversao + '%'}</p><p class="text-[11px] text-slate-600">${fechados.length} fechados · ${perdidos.length} perdidos</p></div>
        <div class="rounded-xl bg-mist p-3"><p class="text-xs text-slate-600">Ticket médio</p><p class="mt-0.5 text-2xl font-extrabold tabular-nums text-navy-900">${entregues30.length ? fmtR(ticket) : '—'}</p><p class="text-[11px] text-slate-600">${entregues30.length} ${entregues30.length === 1 ? 'serviço entregue' : 'serviços entregues'}</p></div>
      </div>
      <p class="mt-4 text-sm font-semibold">Faturamento por serviço</p>
      ${fatServ.length ? `<div class="mt-2 space-y-3">${fatServ.map(([s, ic, val]) => `
        <div><div class="flex items-center justify-between text-sm"><span class="flex items-center gap-2 font-semibold"><i data-lucide="${ic}" class="h-4 w-4 text-emerald-600"></i>${esc(s)}</span><span class="font-bold tabular-nums">${fmtR(val)}</span></div>
        <div class="mt-1 h-2.5 overflow-hidden rounded-full bg-sky-100"><div class="h-full rounded-full bg-emerald-600" style="width:${val / fsMax * 100}%"></div></div></div>`).join('')}</div>`
        : '<p class="mt-1 text-sm text-slate-500">Aparece aqui quando houver serviços entregues com valor.</p>'}
    </section>

    <section class="mx-4 mt-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h2 class="flex items-center gap-2 font-bold"><i data-lucide="calendar-clock" class="h-5 w-5 text-[#5b3fb8]"></i>Agenda de hoje e amanhã</h2>
      ${agenda.length ? `<div class="mt-2 divide-y divide-slate-100">${agenda.map(p => `<a href="#p-${esc(p.id)}" class="flex items-center gap-3 py-2.5"><span class="w-20 shrink-0 text-sm font-bold text-[#5b3fb8]">${new Date(p.agendadoPara).toDateString() === hojeS ? 'Hoje' : 'Amanhã'}<br>${new Date(p.agendadoPara).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span><span class="flex-1"><span class="block text-sm font-bold">${esc(p.nome)}</span><span class="block text-xs text-slate-600">${esc(p.servico)}${p.equipe ? ' · ' + esc(p.equipe) : ''}</span></span></a>`).join('')}</div>`
        : '<p class="mt-2 text-sm text-slate-500">Nenhum serviço agendado para hoje ou amanhã.</p>'}
    </section>

    <section class="mx-4 mt-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h2 class="font-bold">Pedidos por serviço</h2><p class="text-xs text-slate-500">Últimos 30 dias · ${ult30.length} no total</p>
      <div class="mt-3 space-y-3">${porServ.map(([s, ic, c]) => `
        <div><div class="flex items-center justify-between text-sm"><span class="flex items-center gap-2 font-semibold"><i data-lucide="${ic}" class="h-4 w-4 text-amber-500"></i>${esc(s)}</span><span class="font-bold tabular-nums">${c}</span></div>
        <div class="mt-1 h-2.5 overflow-hidden rounded-full bg-sky-100"><div class="h-full rounded-full bg-amber-500" style="width:${c / max * 100}%"></div></div></div>`).join('')}
      </div>
      <div class="mt-4 flex h-3 overflow-hidden rounded-full bg-sky-200"><div class="h-full bg-amber-500" style="width:${pctApp}%"></div></div>
      <div class="mt-2 flex justify-between text-sm"><span><b class="tabular-nums">${app}</b> pelo aplicativo</span><span><b class="tabular-nums">${site}</b> pelo site</span></div>
    </section>

    <section class="mt-5 px-4">
      <div class="mb-2 flex items-center justify-between"><h2 class="font-bold">Últimos pedidos</h2><a href="#pedidos" data-f="todos" class="min-h-[40px] py-2 text-sm font-semibold text-amber-600">Ver todos</a></div>
      <div class="grid gap-2.5">${pedidos.slice(0, 5).map(cardPedido).join('') || vazio()}</div>
    </section>`;
  }
  const vazio = () => `<div class="rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center text-slate-500"><i data-lucide="inbox" class="mx-auto h-9 w-9"></i><p class="mt-2 font-semibold">Nenhum pedido ainda</p><p class="text-sm">Quando um cliente pedir cotação pelo site ou pelo app, ele aparece aqui na hora.</p></div>`;

  function telaPedidos() {
    const conta = s => s === 'todos' ? pedidos.length : pedidos.filter(p => p.status === s).length;
    const t = busca.toLowerCase();
    const lista = pedidos.filter(p => (filtro === 'todos' || p.status === filtro) &&
      (!t || [p.nome, p.servico, p.origem, p.destino, p.contato, protocolo(p), p.descricao].join(' ').toLowerCase().includes(t)));
    return `
    <section class="sticky top-[69px] z-20 bg-mist/95 px-4 pb-3 pt-4 backdrop-blur">
      <input id="busca" type="search" class="field" placeholder="Buscar nome, protocolo, bairro…" value="${esc(busca)}" aria-label="Buscar pedidos">
      <div class="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
        ${[['todos', 'Todos'], ['nova', 'Novos'], ['orcamento', 'Orçamento'], ['agendado', 'Agendados'], ['andamento', 'Em execução'], ['concluida', 'Entregues'], ['cancelada', 'Cancelados']].map(([k, l]) =>
          `<button class="chipf min-h-[40px] shrink-0 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold" data-filtro="${k}" aria-pressed="${filtro === k}">${l} <span class="tabular-nums opacity-70">${conta(k)}</span></button>`).join('')}
      </div>
    </section>
    <div class="grid gap-2.5 px-4">${lista.map(cardPedido).join('') || (pedidos.length ? '<p class="rounded-2xl bg-white p-6 text-center text-slate-500 ring-1 ring-slate-200">Nada encontrado com esse filtro.</p>' : vazio())}</div>`;
  }

  /* ---------- Pipeline: o próximo passo de cada pedido ---------- */
  const lbl = (t, id) => `<label for="${id}" class="mb-1 mt-3 block text-sm font-semibold">${t}</label>`;
  function cardEtapa(p) {
    const i = ETAPAS.indexOf(p.status), cancel = p.status === 'cancelada';
    const temWa = soNum(p.contato).length >= 10;
    const trilha = `<div class="flex gap-1.5">${ETAPAS.map((s, k) => `<div class="flex-1"><div class="h-1.5 rounded-full ${cancel ? 'bg-slate-200' : k <= i ? 'bg-amber-500' : 'bg-sky-100'}"></div><p class="mt-1 text-[10px] font-semibold ${k === i ? 'text-amber-600' : 'text-slate-400'}">${CURTA[s]}</p></div>`).join('')}</div>`;
    const bt = (acao, txt) => `<button data-acao="${acao}" class="press mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl ${temWa ? 'bg-[#25D366]' : 'bg-amber-500'} px-4 font-bold leading-tight text-white"><i data-lucide="${temWa ? 'message-circle' : 'check'}" class="h-5 w-5 shrink-0"></i><span class="text-center">${txt}</span></button>`;
    const sec = (acao, txt) => `<button data-acao="${acao}" class="min-h-[44px] flex-1 rounded-xl text-sm font-semibold text-slate-600 ring-1 ring-slate-300">${txt}</button>`;
    const inp = (k, tipo, extra = '') => `<input id="pf_${k}" data-pf="${k}" type="${tipo}" class="field" value="${esc(campo(p, k))}" ${extra}>`;
    const w = temWa ? ' no WhatsApp' : '';
    let corpo = '';
    if (p.status === 'nova') corpo = `
      <p class="mt-3 font-bold">Próximo passo: enviar o orçamento</p>
      ${p.precoConfirmado != null ? `<p class="mt-1 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Preço confirmado: <b>${fmtR(p.precoConfirmado)}</b>. ${temWa
        ? 'O cliente só recebe quando você tocar no botão abaixo.' : 'O pedido está sem WhatsApp: passe o valor ao cliente por ligação ou e-mail e toque em "Enviar orçamento" para registrar.'}</p>` : ''}
      ${lbl('Valor do orçamento (R$)', 'pf_valor')}${inp('valor', 'number', 'inputmode="decimal" min="0" step="0.01" placeholder="0,00"')}
      ${lbl('Condições (opcional, vai na mensagem)', 'pf_cond')}${inp('cond', 'text', 'maxlength="200" placeholder="Ex.: inclui 2 ajudantes · válido por 7 dias"')}
      ${bt('orcar', 'Enviar orçamento' + w)}
      <div class="mt-2 flex gap-2">${sec('cancelar', 'Cancelar pedido')}</div>`;
    if (p.status === 'orcamento' && p.rastreioHash) corpo = `
      <p class="mt-3 text-sm text-slate-600">Orçamento de <b class="text-navy-900">${fmtR(p.valor)}</b> enviado há ${decorrido(p)}. Cliente aceitou? Toque em <b>Aprovar e criar ordem</b> acima.</p>
      <div class="mt-2 flex gap-2">${temWa ? sec('lembrar', 'Lembrar o cliente') : ''}${sec('recusou', 'Cliente recusou')}</div>`;
    if (p.status === 'orcamento' && !p.rastreioHash) corpo = `
      <p class="mt-3 text-sm text-slate-600">Orçamento de <b class="text-navy-900">${fmtR(p.valor)}</b> enviado ${relativo(desde(p))}.</p>
      <p class="mt-3 font-bold">Cliente aprovou? Agende o serviço</p>
      ${lbl('Data e hora', 'pf_agendadoPara')}${inp('agendadoPara', 'datetime-local')}
      ${lbl('Equipe / veículo (opcional)', 'pf_equipe')}${inp('equipe', 'text', 'maxlength="120" placeholder="Ex.: Caminhão baú · João e Pedro"')}
      ${bt('agendar', 'Confirmar agendamento' + w)}
      <div class="mt-2 flex gap-2">${temWa ? sec('lembrar', 'Lembrar o cliente') : ''}${sec('recusou', 'Cliente recusou')}</div>`;
    if (p.status === 'agendado') corpo = `
      <p class="mt-3 rounded-xl bg-[#ede9fe] p-3 text-sm text-[#5b3fb8]"><b>${esc(dataHoraBR(p.agendadoPara))}</b>${p.equipe ? '<br>' + esc(p.equipe) : ''}</p>
      ${bt('iniciar', temWa ? 'Avisar: equipe a caminho' : 'Iniciar serviço')}
      <details class="mt-2"><summary class="cursor-pointer py-2 text-sm font-semibold text-slate-500">Remarcar</summary>
        ${lbl('Nova data e hora', 'pf_agendadoPara')}${inp('agendadoPara', 'datetime-local')}
        ${lbl('Equipe / veículo', 'pf_equipe')}${inp('equipe', 'text', 'maxlength="120"')}
        <div class="mt-2 flex gap-2">${sec('remarcar', 'Salvar e avisar' + w)}</div>
      </details>`;
    if (p.status === 'andamento') corpo = `
      <p class="mt-3 text-sm text-slate-600">Serviço em execução há ${decorrido(p)}.</p>
      ${lbl('Valor final cobrado (R$)', 'pf_valor')}${inp('valor', 'number', 'inputmode="decimal" min="0" step="0.01" placeholder="0,00"')}
      <p class="mt-1 text-xs text-slate-500">Já vem com o valor do orçamento. Mude se o cliente pagou outro valor.</p>
      ${bt('concluir', temWa ? 'Concluir e avisar o cliente' : 'Concluir serviço')}`;
    if (p.status === 'concluida') corpo = p.posVenda
      ? `<p class="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"><i data-lucide="check-circle-2" class="h-5 w-5"></i>Pedido entregue e pós-venda feito.</p>`
      : `<p class="mt-3 font-bold">Último passo: pós-venda</p><p class="text-sm text-slate-600">Peça a avaliação e lembre do app para o próximo pedido.</p>${bt('posvenda', 'Pedir avaliação' + w)}`;
    if (p.status === 'concluida' && p.ordemId) corpo += `
      <details class="mt-3"><summary class="cursor-pointer text-sm font-semibold text-slate-500">Valor cobrado: ${p.valor ? fmtR(p.valor) : 'não informado'} · corrigir</summary>
        ${lbl('Valor final cobrado (R$)', 'pf_valor')}${inp('valor', 'number', 'inputmode="decimal" min="0" step="0.01" placeholder="0,00"')}
        <div class="mt-2 flex gap-2">${sec('valorfinal', 'Salvar valor')}</div></details>`;
    if (cancel) corpo = `<p class="mt-3 text-sm text-slate-600">Pedido cancelado.</p><div class="mt-2 flex gap-2">${sec('reabrir', 'Reabrir pedido')}</div>`;
    return `<p class="flex items-center justify-between font-bold"><span>Etapa do pedido</span>${badge(p.status)}</p><div class="mt-3">${trilha}</div>${corpo}
      ${!temWa && !cancel ? '<p class="mt-2 text-xs text-slate-500">O cliente não deixou WhatsApp: os botões só avançam a etapa.</p>' : ''}`;
  }
  function mensagem(acao, p, v) {
    const pr = protocolo(p), oi = `Olá, ${p.nome}! Aqui é da MD Transportes.`;
    return {
      orcar: `${oi}\nSegue o orçamento do seu pedido ${pr} (${p.servico}): *${fmtR(v.valor)}*.${v.cond ? '\n' + v.cond : ''}\nPodemos agendar? É só responder por aqui.`,
      lembrar: `${oi}\nPassando para saber se ficou alguma dúvida sobre o orçamento ${pr} de ${fmtR(p.valor)}. Temos horários disponíveis, é só responder por aqui.`,
      agendar: `${oi}\nSeu serviço ${pr} (${p.servico}) está confirmado para *${dataHoraBR(v.agendadoPara)}*.${v.equipe ? '\nEquipe/veículo: ' + v.equipe + '.' : ''}\nQualquer dúvida, é só chamar.`,
      remarcar: `${oi}\nSeu serviço ${pr} foi remarcado para *${dataHoraBR(v.agendadoPara)}*.${v.equipe ? '\nEquipe/veículo: ' + v.equipe + '.' : ''}`,
      iniciar: `${oi}\nNossa equipe está a caminho para o serviço ${pr}.`,
      concluir: `${oi}\nO serviço ${pr} foi concluído. Obrigado por escolher a MD Transportes!`,
      posvenda: `${oi}\nComo foi o nosso serviço? Sua opinião nos ajuda muito.\nQuando precisar de novo, é só chamar aqui ou pedir pelo nosso app: ${new URL('app.html', location.href).href}`
    }[acao];
  }
  async function executar(acao, p) {
    const v = { valor: campo(p, 'valor'), cond: campo(p, 'cond'), agendadoPara: campo(p, 'agendadoPara'), equipe: String(campo(p, 'equipe')).trim() };
    const erroEl = $('erroAcao'), avisa = t => { erroEl.textContent = t; erroEl.classList.remove('hidden'); };
    if (acao === 'orcar' && !(Number(v.valor) > 0)) return avisa('Digite o valor do orçamento.');
    if (acao === 'valorfinal' && !(Number(v.valor) >= 0 && String(v.valor) !== '')) return avisa('Digite o valor cobrado.');
    if ((acao === 'agendar' || acao === 'remarcar') && !v.agendadoPara) return avisa('Escolha a data e a hora.');
    const etapa = s => ({ status: s, etapaEm: serverTimestamp() });
    const mud = {
      orcar: { ...etapa('orcamento'), valor: Math.round(Number(v.valor) * 100) / 100 },
      agendar: { ...etapa('agendado'), agendadoPara: v.agendadoPara, equipe: v.equipe },
      remarcar: { agendadoPara: v.agendadoPara, equipe: v.equipe },
      iniciar: etapa('andamento'),
      concluir: { ...etapa('concluida'), ...(Number(v.valor) >= 0 && v.valor !== '' && v.valor != null ? { valor: Math.round(Number(v.valor) * 100) / 100 } : {}) },
      posvenda: { posVenda: true },
      valorfinal: { valor: Math.round(Number(v.valor) * 100) / 100 },
      cancelar: etapa('cancelada'), recusou: etapa('cancelada'), reabrir: etapa('nova'), lembrar: null
    }[acao];
    // Reserva a aba no gesto e só abre a conversa depois de salvar a etapa.
    const texto = mensagem(acao, p, v), wa = waCliente(p);
    let url = null, jan = null;
    if (texto && wa) {
      url = wa.split('?')[0] + '?text=' + encodeURIComponent(texto);
      try { jan = window.open('about:blank', '_blank'); if (jan) jan.opener = null; } catch {}
    }
    if (mud) {
      try { await cotacao.atualizar(p.id, mud); delete pf[p.id]; }
      catch (e) {
        jan?.close();
        avisa('Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão ou etapa já alterada.' : e.message));
        return;
      }
    }
    if (url) {
      if (jan) jan.location.href = url;
      else location.href = url;
    }
  }

  function telaPedido(p) {
    if (!p) return `<div class="p-6 text-center text-slate-500">Pedido não encontrado. <a href="#pedidos" class="font-semibold text-amber-600">Voltar</a></div>`;
    const wa = waCliente(p);
    const det = p.detalhes && Object.keys(p.detalhes).length ? Object.entries(p.detalhes) : [['Origem', p.origem], ['Destino', p.destino]].filter(x => x[1]);
    const obs = p.detalhes && p.descricao?.includes('\n\n') ? p.descricao.split('\n\n')[0] : (!p.detalhes ? p.descricao : '');
    return `
    <div class="flex items-center gap-2 px-2 pt-2"><a href="#pedidos" class="grid h-11 w-11 place-items-center rounded-xl hover:bg-white" aria-label="Voltar"><i data-lucide="chevron-left" class="h-6 w-6"></i></a><p class="font-semibold text-slate-500">${esc(protocolo(p))}</p></div>
    <section class="px-4">
      <div class="flex items-start justify-between gap-3"><h1 class="font-display text-[1.5rem] font-bold leading-tight">${esc(p.nome)}</h1>${badge(p.status)}</div>
      <p class="mt-1 text-sm text-slate-500">${quando(p).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · pelo ${p.fonte === 'app' ? 'aplicativo' : 'site'}</p>

      <div class="mt-4 grid grid-cols-3 gap-2">
        ${wa ? `<a href="${esc(wa)}" target="_blank" rel="noopener" class="press flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl bg-[#25D366] text-sm font-bold text-white"><i data-lucide="message-circle" class="h-5 w-5"></i>WhatsApp</a>` : `<span class="flex min-h-[64px] flex-col items-center justify-center rounded-2xl bg-white text-center text-xs text-slate-400 ring-1 ring-slate-200">Sem número</span>`}
        ${soNum(p.contato).length >= 10 ? `<a href="/simular/telefone/+55${soNum(p.contato).replace(/^55/, '')}" class="press flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl bg-white text-sm font-bold ring-1 ring-slate-200"><i data-lucide="phone" class="h-5 w-5 text-amber-500"></i>Ligar</a>` : `<span class="rounded-2xl bg-white ring-1 ring-slate-200"></span>`}
        ${p.email ? `<a href="/simular/email/${esc(p.email)}?subject=${encodeURIComponent('Cotação ' + protocolo(p) + ' - MD Transportes')}" class="press flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl bg-white text-sm font-bold ring-1 ring-slate-200"><i data-lucide="mail" class="h-5 w-5 text-amber-500"></i>E-mail</a>` : `<span class="rounded-2xl bg-white ring-1 ring-slate-200"></span>`}
      </div>

      <div class="mt-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <p class="flex items-center gap-2 font-bold"><i data-lucide="${iconeServico(p.servico)}" class="h-5 w-5 text-amber-500"></i>${esc(p.servico)}</p>
        <dl class="mt-2 divide-y divide-slate-100">${det.map(([k, v]) => `<div class="flex justify-between gap-4 py-2 text-sm"><dt class="text-slate-500">${esc(k)}</dt><dd class="text-right font-semibold">${esc(v)}</dd></div>`).join('')}</dl>
        ${obs ? `<p class="mt-2 whitespace-pre-line rounded-xl bg-sky-50 p-3 text-sm"><span class="font-semibold">Observações:</span> ${esc(obs)}</p>` : ''}
        <p class="mt-3 text-sm"><span class="text-slate-500">Contato:</span> <b class="whitespace-nowrap">${esc(p.contato || '—')}</b>${p.email ? ` · <span class="break-all">${esc(p.email)}</span>` : ''}</p>
      </div>

      <div class="mt-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        ${p.ordemId ? `<p class="mb-2 text-sm text-slate-600">${p.status === 'cancelada'
            ? 'A ordem deste pedido foi cancelada. Para refazer, abra a ordem e toque em <b>Reabrir pedido</b>.'
            : 'A etapa acompanha a ordem vinculada.'}</p>${botaoOrdem(p)}${p.status === 'concluida' ? cardEtapa(p) : ''}`
          : `${precisaConfirmarPreco(p) ? `<div class="mb-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300">
              <p class="text-sm font-semibold text-amber-800">Preço sugerido pela tabela da MD</p>
              <p class="font-display text-3xl font-bold">${fmtR(p.sugestao.total / 100)}</p>
              <p class="mt-1 text-sm text-slate-600">Calculado sozinho quando o pedido chegou. Confira se bate e aprove antes de enviar ao cliente.</p>
              <button type="button" data-automacao="estimativa" data-cotacao="${esc(p.id)}" class="md-button mt-3 w-full">Conferir e confirmar preço</button>
            </div>` : ''}<div class="mb-2">${botaoOrdem(p)} ${botaoEstimativa(p)}</div>${cardEtapa(p)}`}
        ${!p.ordemId ? `<details class="mt-4 border-t border-slate-100 pt-3"><summary class="cursor-pointer text-sm font-semibold text-slate-500">Mudar a etapa manualmente</summary>
          <div class="mt-2 grid grid-cols-2 gap-2">${etapasDaCotacao(p.status).filter(k => !(p.rastreioHash && k === 'agendado' && k !== p.status))
            // Sem valor, "Orçamento enviado" deixaria o pedido sem preço para sempre (a ordem trava o valor).
            .filter(k => !(k === 'orcamento' && p.status !== 'orcamento' && !(Number(p.valor) > 0))).map(k => `<button class="st min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-semibold" data-status="${k}" aria-pressed="${p.status === k}" ${p.status === k ? 'disabled' : ''}>${esc(STATUS[k] || k)}</button>`).join('')}</div>
        </details>` : ''}
        <label for="notas" class="mt-4 block font-bold">Anotações internas</label>
        <textarea id="notas" rows="3" maxlength="2000" class="field mt-2 text-sm" placeholder="Valor passado, data combinada, placa do caminhão…">${esc(rascunho[p.id] ?? p.notas ?? '')}</textarea>
        <div class="mt-2 flex items-center gap-3"><button id="salvarNotas" class="press min-h-[46px] rounded-xl bg-amber-500 px-5 text-sm font-bold text-white">Salvar anotação</button><span id="notaMsg" class="text-sm font-semibold text-emerald-700" role="status"></span></div>
      </div>

      <button id="copiarClaude" class="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold ring-1 ring-slate-300"><i data-lucide="sparkles" class="h-4 w-4 text-amber-500"></i>Copiar pedido para o Claude (Pipeline MD)</button>
      ${!p.ordemId ? `<button id="excluir" class="md-button mt-3 w-full text-sm ${confirmar === p.id ? 'md-button--danger-solid' : 'md-button--danger'}">${confirmar === p.id ? 'Toque de novo para excluir de vez' : 'Excluir pedido'}</button>` : ''}
      <p id="erroAcao" class="mt-3 hidden rounded-xl bg-red-50 p-3 text-sm text-red-700" role="alert"></p>
    </section>`;
  }

  function telaAjustes() {
    const perm = 'Notification' in window ? Notification.permission : 'indisponível';
    return `
    <section class="space-y-4 p-4">
      <div class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <p class="font-bold">Avisos no celular</p>
        <p class="mt-1 text-sm text-slate-600">Pedido novo e preço sugerido para você confirmar.</p>
        <p class="mt-1 text-sm text-slate-600">${alertasLigados() ? (store.get('md_push', false) ? 'Ligados: o aviso chega neste celular mesmo com o app fechado.' : 'Ligados com o app aberto. Para receber com o app fechado, permita as notificações (no iPhone, o app precisa estar instalado na tela inicial).') : 'Desligados.'}${perm === 'granted' ? ' Notificações do celular permitidas.' : perm === 'denied' ? ' As notificações estão bloqueadas nas configurações do celular.' : ''}</p>
        <div class="mt-3 flex gap-2">
          ${alertasLigados() || store.get('md_push_endpoint', '') ? `${alertasLigados() && !store.get('md_push', false) && perm !== 'denied' ? '<button id="btnLigarAlertas" class="min-h-[44px] rounded-xl bg-amber-500 px-4 text-sm font-bold text-white">Receber com o app fechado</button>' : ''}<button id="testarAlerta" class="min-h-[44px] rounded-xl bg-sky-100 px-4 text-sm font-semibold text-amber-600">Testar som</button><button id="desligarAlertas" class="min-h-[44px] rounded-xl px-4 text-sm font-semibold text-slate-500 ring-1 ring-slate-300">Desligar</button>`
            : `<button id="btnLigarAlertas" class="min-h-[44px] rounded-xl bg-amber-500 px-4 text-sm font-bold text-white">Ativar alertas</button>`}
        </div>
      </div>

      <div class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <p class="font-bold">Backup (cópia de segurança)</p>
        <p class="mt-1 text-sm text-slate-600">Baixa uma cópia de tudo: pedidos, equipe, ponto e entregas. Guarde no Google Drive ou no computador. ${(() => { const u = store.get('md_backup', 0); return u ? 'Último backup: ' + new Date(u).toLocaleDateString('pt-BR') + '.' : '<b class="text-md-red">Nenhum backup feito ainda.</b>'; })()}</p>
        <label class="mt-3 flex min-h-[44px] items-center gap-2 text-sm"><input id="bkFotos" type="checkbox" class="h-5 w-5"> Incluir fotos (arquivo bem maior)</label>
        <button id="btnBackup" class="mt-2 min-h-[44px] w-full rounded-xl bg-amber-500 px-4 text-sm font-bold text-white">Baixar backup agora</button>
        <p id="bkMsg" class="mt-2 text-sm font-semibold" role="status"></p>
      </div>

      <form id="formCfg" class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <p class="font-bold">Informações do site e do app</p>
        <p class="mt-1 text-sm text-slate-600">O que você salvar aqui muda no site e no app dos clientes na hora.</p>
        <div id="cfgCampos" class="mt-3 space-y-3"><p class="text-sm text-slate-400">Carregando…</p></div>
        <div class="mt-4 flex flex-wrap items-center gap-3"><button class="press min-h-[48px] rounded-xl bg-amber-500 px-5 font-bold text-white">Salvar</button><span id="cfgMsg" class="text-sm font-semibold" role="status"></span></div>
      </form>

      <div class="rounded-2xl bg-white p-4 text-sm ring-1 ring-slate-200">
        <p><span class="text-slate-500">Conectado como</span> <b class="break-all">${esc(auth.currentUser?.email || '')}</b></p>
        <a href="admin.html" class="mt-3 flex min-h-[44px] items-center gap-2 font-semibold text-amber-600"><i data-lucide="monitor" class="h-4 w-4"></i>Abrir o painel no computador</a>
        <a href="app.html?cliente=1" class="flex min-h-[44px] items-center gap-2 font-semibold text-amber-600"><i data-lucide="smartphone" class="h-4 w-4"></i>Ver o app como o cliente vê</a>
        <button id="bloqueioGestao" class="mt-2 flex min-h-[44px] w-full items-center gap-2 font-semibold text-amber-600">🔒 Bloqueio com Face ID / digital ${bloqueio.ativo() ? '(ativado)' : ''}</button>
        <button id="sair" class="mt-2 min-h-[44px] w-full rounded-xl font-semibold text-red-600 ring-1 ring-red-200">Sair</button>
      </div>
    </section>`;
  }
  async function carregarCfg() {
    let cfg = { ...CONFIG_PADRAO };
    try { const dados = await configuracao.ler(); if (dados) cfg = { ...cfg, ...dados }; } catch {}
    const svcs = Array.isArray(cfg.servicos) && cfg.servicos.length === 5 ? cfg.servicos : SVC_PADRAO;
    const el = $('cfgCampos'); if (!el) return;
    el.innerHTML = CAMPOS.map(([k, l]) => `<div><label for="c_${k}" class="mb-1 block text-sm font-semibold">${l}</label><input id="c_${k}" class="field" value="${esc(cfg[k] || '')}"></div>`).join('') +
      '<p class="pt-2 font-semibold">Textos dos serviços</p>' +
      svcs.map((s, i) => `<div class="space-y-2 rounded-xl bg-sky-50 p-3"><input class="field svcT" value="${esc(s.t)}" aria-label="Título do serviço ${i + 1}"><textarea class="field svcD text-sm" rows="2" aria-label="Descrição do serviço ${i + 1}">${esc(s.d)}</textarea></div>`).join('');
  }

  /* ---------------- navegação ---------------- */
  /* =================== EQUIPE: ponto, entregas e pessoas =================== */
  const hh = t => { const d = t?.toDate ? t.toDate() : null; return d ? d.toLocaleTimeString('pt-BR', { timeZone: fusoOperacional, hour: '2-digit', minute: '2-digit' }) : '—'; };
  const ms = t => t?.toMillis ? t.toMillis() : Date.now();
  const mapa = x => x.lat ? `<a href="/simular/mapa?q=${Number(x.lat)},${Number(x.lng)}" target="_blank" rel="noopener" class="font-semibold text-amber-600 underline">ver no mapa</a>` : '<span class="text-slate-400">sem localização</span>';
  const diaRelativo = n => { const d = new Date(diaHoje() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  let eqDia = diaHoje(), eqPontos = [], eqEntregas = [], eqPessoas = [], eqFiltro = 'rota', eqParadas = [], eqDiaOuvido = null, eqMsg = '', eqSenhaUid = null;
  function ouvirEquipe() {
    if (eqDiaOuvido === eqDia) return;
    eqDiaOuvido = eqDia; eqParadas.forEach(f => f()); eqParadas = [];
    // Não redesenha enquanto o dono preenche cadastro ou senha (o ponto de alguém chegando apagaria os campos).
    const digitando = () => !!document.activeElement?.closest?.('#formPessoa,#formSenha') ||
      ['pNome', 'pUsuario', 'pSenha', 'pNovaSenha'].some(id => $(id)?.value);
    const re = () => {
      if (location.hash.startsWith('#equipe') && !(cadastrando && location.hash === '#equipe-pessoas') && !digitando()) rota(true);
    };
    eqParadas.push(onSnapshot(query(collection(db, 'ponto'), where('dia', '==', eqDia), limit(400)), s => { eqPontos = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a.createdAt) - ms(b.createdAt)); re(); }, e => console.warn(e)));
    eqParadas.push(onSnapshot(query(collection(db, 'entregas'), orderBy('coletadaEm', 'desc'), limit(80)), s => { eqEntregas = s.docs.map(d => ({ id: d.id, ...d.data() })); re(); }, e => console.warn(e)));
    eqParadas.push(onSnapshot(collection(db, 'equipe'), s => { eqPessoas = s.docs.map(d => ({ uid: d.id, ...d.data() })).sort((a, b) => String(a.nome).localeCompare(String(b.nome))); re(); }, e => console.warn(e)));
  }
  const horasDe = lista => {           // soma entrada → saída
    let tot = 0, ini = null;
    lista.forEach(p => { if (p.tipo === 'entrada') ini = ms(p.createdAt); else if (ini) { tot += ms(p.createdAt) - ini; ini = null; } });
    return { tot: tot + (ini !== null && eqDia === diaHoje() ? Date.now() - ini : 0), aberto: ini !== null };
  };
  const fmtH = m => { const t = Math.round(m / 60000); return `${Math.floor(t / 60)}h${zz(t % 60)}`; };
  function telaEquipe(sub) {
    const abas = [['equipe', 'Ponto', 'clock'], ['equipe-entregas', 'Entregas', 'package-check'], ['equipe-pessoas', 'Pessoas', 'users']];
    const topo = `<div class="grid grid-cols-3 gap-2 px-4 pt-4">${abas.map(([h, t, ic]) => `<a href="#${h}" class="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold ${sub === h ? 'bg-amber-500 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'}"><i data-lucide="${ic}" class="h-4 w-4"></i>${t}</a>`).join('')}</div>`;
    if (sub === 'equipe-entregas') {
      const lista = eqEntregas.filter(n => n.status === eqFiltro);
      const nRota = eqEntregas.filter(n => n.status === 'rota').length;
      return topo + `<section class="p-4">
        <div class="grid grid-cols-2 gap-2">${[['rota', `Em rota (${nRota})`], ['entregue', 'Entregues']].map(([k, t]) => `<button data-eqf="${k}" class="min-h-[44px] rounded-xl text-sm font-bold ${eqFiltro === k ? 'bg-navy-900 text-white' : 'bg-white ring-1 ring-slate-200'}">${t}</button>`).join('')}</div>
        ${lista.length ? `<ul class="mt-3 space-y-3">${lista.map(n => `
          <li class="rounded-2xl bg-white p-4 ring-1 ring-slate-200"><div class="flex items-start gap-3">
            <div class="flex-1"><p class="font-bold">NF ${esc(n.numero)}${n.serie ? ' · série ' + esc(n.serie) : ''}</p>
            <p class="text-xs text-slate-500">Emitente ${esc(fmtCnpj(n.cnpj))}</p>
            <p class="mt-1 text-sm">Motorista: <b>${esc(n.nome)}</b></p>
            <p class="text-xs text-slate-500">Coletada ${n.coletadaEm?.toDate ? n.coletadaEm.toDate().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}${n.entregueEm?.toDate ? ' · entregue ' + n.entregueEm.toDate().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</p>
            ${n.status === 'entregue' ? `<p class="text-xs text-slate-500">Recebido por ${esc(n.recebedor || '—')} · ${mapa(n)}</p>${n.endereco ? `<p class="text-xs text-slate-500">${esc(n.endereco)}</p>` : ''}<p class="mt-1 text-xs font-semibold ${n.conferencia === 'camera' ? 'text-emerald-700' : 'text-amber-700'}">${n.conferencia === 'camera' ? '✓ Nota conferida pela câmera' : n.conferencia === 'digitada' ? 'Chave digitada à mão (sem câmera)' : 'Sem conferência'}</p>` : ''}
            <p class="mt-1 break-all font-mono text-[10px] text-slate-400">${esc(n.chave)}</p></div>
            <div class="flex shrink-0 flex-col gap-2">${n.foto ? `<button data-ver="${esc(n.id)}" data-col="e" aria-label="Ver canhoto"><img src="${esc(n.foto)}" alt="Canhoto" class="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200"></button>` : ''}${n.fotoNota ? `<button data-ver="${esc(n.id)}" data-col="e" data-campo="fotoNota" aria-label="Ver a nota conferida"><img src="${esc(n.fotoNota)}" alt="Nota conferida" class="h-16 w-16 rounded-lg object-cover ring-1 ring-emerald-300"></button>` : ''}</div>
          </div></li>`).join('')}</ul>` : `<p class="mt-4 text-sm text-slate-500">${eqFiltro === 'rota' ? 'Nenhuma nota em rota agora.' : 'Nenhuma entrega registrada ainda.'}</p>`}
      <p class="mt-4 rounded-xl bg-sky-50 p-3 text-sm text-slate-600">Aqui aparecem só as <b>notas fiscais</b> bipadas pela equipe. Serviços sem nota (mão de obra, carga e descarga, viagens) ficam em <button type="button" data-lista-ordens class="font-bold text-amber-600 underline">Ordens de serviço</button>, com o status de cada um.</p>
      </section>`;
    }
    if (sub === 'equipe-pessoas') {
      return topo + `<section class="p-4">
        <form id="formPessoa" class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p class="font-bold">Cadastrar funcionário</p>
          <p class="mt-1 text-sm text-slate-600">Ele entra no app da MD em Contato → Área da equipe MD, com o usuário e a senha que você criar aqui.</p>
          <div class="mt-3 space-y-3">
            <div><label class="mb-1 block text-sm font-semibold" for="pNome">Nome</label><input id="pNome" class="field" maxlength="60" required></div>
            <div><label class="mb-1 block text-sm font-semibold" for="pFuncao">Função</label><select id="pFuncao" class="field"><option>Motorista de carro leve</option><option>Motorista de caminhão truck</option><option>Ajudante</option><option>Auxiliar administrativo</option><option>Assistente administrativo</option><option>Outro</option></select></div>
            <div><label class="mb-1 block text-sm font-semibold" for="pUsuario">Usuário (sem espaço)</label><input id="pUsuario" class="field" maxlength="30" autocapitalize="none" spellcheck="false" placeholder="ex.: joao" required></div>
            <div><label class="mb-1 block text-sm font-semibold" for="pSenha">Senha (mínimo 6)</label><input id="pSenha" type="password" autocomplete="new-password" class="field" minlength="6" maxlength="40" required></div>
          </div>
          <button class="press mt-4 min-h-[48px] w-full rounded-xl bg-amber-500 font-bold text-white">Cadastrar</button>
          <p id="pMsg" class="mt-2 text-sm font-semibold" role="status">${esc(eqMsg)}</p>
        </form>
        <h2 class="mt-6 font-bold">Equipe (${eqPessoas.length})</h2>
        <p class="mt-1 text-sm text-slate-600"><b>Conferência ligada</b>: a pessoa recebe as ordens novas para conferir (cliente, rota e notas) antes da sua aprovação. Por padrão vale para o escritório.</p>
        ${eqPessoas.length ? `<ul class="mt-2 space-y-2">${eqPessoas.map(p => `
          <li class="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
            <div class="flex-1"><p class="font-bold ${p.ativo === false ? 'text-slate-400 line-through' : ''}">${esc(p.nome)}</p><p class="text-xs text-slate-500">${esc(p.funcao || '')} · usuário <b>${esc(p.usuario || '')}</b></p></div>
            ${p.provisionando ? '' : `<button data-senha="${esc(p.uid)}" class="min-h-[40px] rounded-lg px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200">Senha</button>`}
            ${p.provisionando || p.ativo === false ? '' : `<button data-triagem="${esc(p.uid)}" data-v="${podeTriar(p) ? '0' : '1'}" aria-pressed="${podeTriar(p)}" class="min-h-[40px] rounded-lg px-3 text-sm font-semibold ${podeTriar(p) ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300' : 'text-slate-500 ring-1 ring-slate-200'}">Conferência: ${podeTriar(p) ? 'ligada' : 'desligada'}</button>`}
            ${p.provisionando ? '<span class="text-xs font-semibold text-slate-500">Cadastro pendente</span>' : `<button data-ativo="${esc(p.uid)}" data-v="${p.ativo === false ? '1' : '0'}" class="min-h-[40px] rounded-lg px-3 text-sm font-semibold ${p.ativo === false ? 'text-emerald-700 ring-1 ring-emerald-200' : 'text-red-600 ring-1 ring-red-200'}">${p.ativo === false ? 'Liberar' : 'Bloquear'}</button>`}
            ${eqSenhaUid === p.uid ? `<form id="formSenha" data-uid="${esc(p.uid)}" class="flex w-full flex-wrap items-end gap-2">
              <div class="min-w-[180px] flex-1"><label class="mb-1 block text-sm font-semibold" for="pNovaSenha">Nova senha de ${esc(p.nome)}</label><input id="pNovaSenha" type="password" autocomplete="new-password" class="field" minlength="6" maxlength="40" required></div>
              <button class="press min-h-[48px] rounded-xl bg-amber-500 px-4 font-bold text-white">Salvar senha</button>
              <button type="button" data-senha-cancelar class="min-h-[48px] rounded-xl px-3 font-semibold text-slate-600">Cancelar</button>
              <p id="pSenhaMsg" class="w-full text-sm font-semibold" role="status"></p>
            </form>` : ''}
          </li>`).join('')}</ul>` : '<p class="mt-2 text-sm text-slate-500">Ninguém cadastrado ainda.</p>'}
      </section>`;
    }
    // Ponto do dia, por pessoa
    const porPessoa = {};
    eqPontos.forEach(p => { (porPessoa[p.uid] = porPessoa[p.uid] || { nome: p.nome, lista: [] }).lista.push(p); });
    const grupos = Object.values(porPessoa).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
    const faltam = eqPessoas.filter(p => p.ativo !== false && !porPessoa[p.uid]);
    return topo + `<section class="p-4">
      <div class="flex items-end gap-2">
        <div class="flex-1"><label for="eqDia" class="mb-1 block text-sm font-semibold">Dia</label><input id="eqDia" type="date" class="field" value="${esc(eqDia)}"></div>
        <div class="flex shrink-0 gap-1">
          <button type="button" data-eq-dia="0" class="min-h-[50px] rounded-xl px-3 text-sm font-bold ${eqDia === diaHoje() ? 'bg-amber-500 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}">Hoje</button>
          <button type="button" data-eq-dia="-1" class="min-h-[50px] rounded-xl px-3 text-sm font-bold ${eqDia === diaRelativo(-1) ? 'bg-amber-500 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}">Ontem</button>
        </div>
        <button id="eqCsv" class="min-h-[50px] shrink-0 rounded-xl bg-white px-3 text-sm font-bold text-amber-600 ring-1 ring-slate-200"><i data-lucide="download" class="mr-1 inline h-4 w-4"></i>Mês (planilha)</button>
      </div>
      ${grupos.length ? grupos.map(g => { const h = horasDe(g.lista); return `
        <div class="mt-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <div class="flex items-center justify-between"><p class="font-bold">${esc(g.nome)}</p><p class="text-sm font-bold tabular-nums">${fmtH(h.tot)}${h.aberto ? ' <span class="font-semibold text-emerald-700">· trabalhando</span>' : ''}</p></div>
          <ul class="mt-2 space-y-2">${g.lista.map(p => `
            <li class="flex items-center gap-3">
              <button data-ver="${esc(p.id)}" data-col="p" aria-label="Ver foto"><img src="${esc(p.foto)}" alt="" class="h-12 w-12 rounded-xl object-cover ring-1 ring-slate-200"></button>
              <div class="flex-1 text-sm"><p class="font-bold ${p.tipo === 'entrada' ? 'text-emerald-700' : 'text-md-red'}">${p.tipo === 'entrada' ? 'Entrada' : 'Saída'} · ${hh(p.createdAt)}</p>
              <p class="text-xs text-slate-500">${p.endereco ? esc(p.endereco) + ' · ' : ''}${p.obs ? esc(p.obs) + ' · ' : ''}${mapa(p)}${p.precisao ? ' · ±' + Number(p.precisao) + ' m' : ''}</p></div>
            </li>`).join('')}</ul>
        </div>`; }).join('') : `<p class="mt-4 text-sm text-slate-500">Nenhum ponto registrado ${eqDia === diaHoje() ? 'hoje ainda' : 'neste dia'}.${eqDia === diaHoje() ? ' <button type="button" data-eq-dia="-1" class="font-bold text-amber-600 underline">Ver ontem</button>' : ''}</p>`}
      ${faltam.length && eqDia === diaHoje() ? `<p class="mt-4 text-sm text-slate-500">Sem registro hoje: ${faltam.map(p => esc(p.nome)).join(', ')}</p>` : ''}
    </section>`;
  }
  function verFoto(src) {
    const o = document.createElement('div');
    o.className = 'fixed inset-0 z-[70] grid place-items-center bg-black/90 p-4';
    o.innerHTML = `<img src="${esc(src)}" alt="" class="max-h-full max-w-full rounded-xl"><p class="absolute bottom-6 left-0 right-0 text-center text-sm font-semibold text-white">Toque para fechar</p>`;
    o.addEventListener('click', () => o.remove());
    document.body.appendChild(o);
  }
  async function baixarMes() {
    const [a, m] = eqDia.split('-');
    const fim = new Date(Number(a), Number(m), 0).getDate();
    const s = await getDocs(query(collection(db, 'ponto'), where('dia', '>=', `${a}-${m}-01`), where('dia', '<=', `${a}-${m}-${zz(fim)}`)));
    const regs = s.docs.map(d => d.data()).sort((x, y) => String(x.nome).localeCompare(String(y.nome)) || ms(x.createdAt) - ms(y.createdAt));
    const cel = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    const linhas = [['Data', 'Funcionário', 'Tipo', 'Hora', 'Endereço (GPS)', 'Local informado', 'Horas (na saída)', 'Mapa'].map(cel).join(';')];
    let ini = {};
    regs.forEach(r => {
      let horasTxt = '';
      const chave = r.uid + r.dia;
      if (r.tipo === 'entrada') ini[chave] = ms(r.createdAt);
      else if (ini[chave]) { horasTxt = fmtH(ms(r.createdAt) - ini[chave]); delete ini[chave]; }
      linhas.push([r.dia.split('-').reverse().join('/'), r.nome, r.tipo === 'entrada' ? 'Entrada' : 'Saída', hh(r.createdAt), r.endereco || '', r.obs || '', horasTxt, r.lat ? `/simular/mapa?q=${r.lat},${r.lng}` : ''].map(cel).join(';'));
    });
    const blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `ponto-MD-${a}-${m}.csv`; link.click();
  }
  let cadastrando = false;
  async function cadastrarPessoa() {
    if (cadastrando) return;
    const nome = $('pNome').value.trim(), funcao = $('pFuncao').value;
    const usuario = usuarioEquipe($('pUsuario').value);
    const senha = $('pSenha').value, mensagem = $('pMsg');
    if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) {
      mensagem.textContent = 'Usuário: use letras, números ou ponto (3 a 30).';
      return;
    }
    const chave = 'md_cadastro_' + usuario;
    const operacao = store.get(chave, null) || crypto.randomUUID();
    store.set(chave, operacao);
    cadastrando = true;
    mensagem.textContent = 'Cadastrando…';
    try {
      const r = await apiAdministrativa(auth.currentUser, '/api/equipe-cadastrar', 'POST', { nome, funcao, usuario, senha, operacao });
      if (!r.ok) {
        if (r.status === 400) throw new Error('Confira os campos do cadastro.');
        if (r.status === 409) throw new Error('Usuário existente ou cadastro pendente com outros dados.');
        throw new Error('Tente novamente com os mesmos dados para retomar.');
      }
      store.set(chave, null);
      eqMsg = `✓ ${nome} cadastrado. Usuário: ${usuario}`;
      rota(true);
    } catch (e) {
      mensagem.textContent = 'Não foi possível cadastrar. ' + e.message;
    } finally {
      cadastrando = false;
    }
  }
  document.addEventListener('click', async ev => {
    const t = ev.target;
    const f = t.closest('[data-eqf]'); if (f) { eqFiltro = f.dataset.eqf; rota(true); return; }
    const v = t.closest('[data-ver]');
    if (v) { const x = (v.dataset.col === 'p' ? eqPontos : eqEntregas).find(y => y.id === v.dataset.ver); const src = x?.[v.dataset.campo || 'foto']; if (src) verFoto(src); return; }
    if (t.closest('#eqCsv')) { try { await baixarMes(); } catch (e) { alert('Não foi possível gerar a planilha: ' + (e.code || e.message)); } return; }
    const sn = t.closest('[data-senha]');
    if (sn) { eqSenhaUid = eqSenhaUid === sn.dataset.senha ? null : sn.dataset.senha; rota(true); setTimeout(() => $('pNovaSenha')?.focus(), 0); return; }
    if (t.closest('[data-senha-cancelar]')) { eqSenhaUid = null; rota(true); return; }
    const tg = t.closest('[data-triagem]');
    if (tg) {
      tg.disabled = true;
      try {
        const r = await apiAdministrativa(auth.currentUser, '/api/equipe-triagem', 'POST', { uid: tg.dataset.triagem, podeTriar: tg.dataset.v === '1' });
        if (!r.ok) throw new Error('triagem');
      } catch (e) { alert('Não foi possível salvar a conferência.'); tg.disabled = false; }
      return;
    }
    const at = t.closest('[data-ativo]');
    if (at) { try { await equipe.alterarAcesso(at.dataset.ativo, at.dataset.v === '1'); } catch (e) { alert('Não foi possível salvar.'); } }
  });
  document.addEventListener('change', ev => { if (ev.target.id === 'eqDia' && ev.target.value) { eqDia = ev.target.value; ouvirEquipe(); rota(true); } });
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('[data-eq-dia]');
    if (!b) return;
    eqDia = diaRelativo(Number(b.dataset.eqDia)); ouvirEquipe(); rota(true);
  });
  document.addEventListener('submit', ev => { if (ev.target.id === 'formPessoa') { ev.preventDefault(); cadastrarPessoa(); } });
  let trocandoSenha = false;
  async function salvarSenha(form) {
    if (trocandoSenha) return;
    const uid = form.dataset.uid, senha = $('pNovaSenha').value, mensagem = $('pSenhaMsg');
    const pessoa = eqPessoas.find(p => p.uid === uid);
    trocandoSenha = true;
    mensagem.textContent = 'Salvando…';
    try {
      const r = await apiAdministrativa(auth.currentUser, '/api/equipe-senha', 'POST', { uid, senha });
      if (!r.ok) throw new Error(r.status === 400 ? 'A senha precisa ter de 6 a 40 caracteres.'
        : r.status === 404 ? 'Cadastro não encontrado ou ainda sendo criado. Atualize a página.'
          : r.status === 409 ? 'Esta conta não é de funcionário (ex.: administrador). Troque a senha pelo "Esqueci minha senha".'
            : 'Não foi possível salvar agora. Tente novamente.');
      eqSenhaUid = null;
      eqMsg = `✓ Senha de ${pessoa?.nome || 'funcionário'} trocada. Usuário: ${pessoa?.usuario || ''}`;
      rota(true);
    } catch (e) {
      mensagem.textContent = 'Não foi possível trocar a senha. ' + e.message;
    } finally {
      trocandoSenha = false;
    }
  }
  document.addEventListener('submit', ev => { if (ev.target.id === 'formSenha') { ev.preventDefault(); salvarSenha(ev.target); } });

  function rota(silencioso) {
    if (!uidGestao) return;
    const r = location.hash.slice(1) || 'inicio';
    let html, aba = 'inicio';
    if (r.startsWith('p-')) { html = telaPedido(pedidos.find(p => p.id === r.slice(2))); aba = 'pedidos'; }
    else if (r === 'pedidos') { html = telaPedidos(); aba = 'pedidos'; }
    else if (r === 'ajustes') { html = telaAjustes(); aba = 'ajustes'; }
    else if (r.startsWith('equipe')) { ouvirEquipe(); html = telaEquipe(r); aba = 'equipe'; }
    else html = telaInicio();
    const foco = document.activeElement?.id === 'busca' ? $('busca').selectionStart : null;
    const barraOrdens = ['inicio', 'pedidos'].includes(r) ? `<div class="md-toolbar px-4 pt-3">${botaoOrdens} ${botoesAutomacao}</div>` : '';
    $('tela').innerHTML = `<div class="${silencioso ? '' : 'screen'}">${barraOrdens}${html}</div>`;
    document.querySelectorAll('.tabbtn').forEach(t => t.dataset.tab === aba ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'));
    if (r === 'ajustes') carregarCfg();
    if (foco !== null && $('busca')) { $('busca').focus(); $('busca').setSelectionRange(foco, foco); }
    icons();
    if (!silencioso) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { confirmar = null; rota(); });

  /* ---------------- ações (delegação) ---------------- */
  document.addEventListener('click', async ev => {
    const t = ev.target;
    const f = t.closest('[data-f]'); if (f) filtro = f.dataset.f;
    const fb = t.closest('[data-filtro]'); if (fb) { filtro = fb.dataset.filtro; rota(true); return; }
    if (t.closest('#btnLigarAlertas')) return ligarAlertas();
    if (t.closest('#testarAlerta')) return bip();
    if (t.closest('#btnBackup')) return fazerBackup();
    if (t.closest('#desligarAlertas')) {
      try { await desligarAlertas(); }
      catch { alert('Não foi possível confirmar a remoção no servidor. Tente desligar novamente.'); }
      return rota(true);
    }
    if (t.closest('#bloqueioGestao')) { await bloqueio.configurar(); return; }
    if (t.closest('#sair')) {
      try { await desligarAlertas(); }
      catch { alert('A remoção da inscrição neste aparelho ficou pendente.'); }
      return signOut(auth);
    }
    const id = location.hash.startsWith('#p-') ? location.hash.slice(3) : null;
    const erro = e => { const el = $('erroAcao'); if (el) { el.textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); el.classList.remove('hidden'); } };
    const ac = t.closest('[data-acao]');
    if (ac && id) { const p = pedidos.find(x => x.id === id); if (p) await executar(ac.dataset.acao, p); return; }
    if (t.closest('#copiarClaude') && id) {
      const p = pedidos.find(x => x.id === id); if (!p) return;
      const det = Object.entries(p.detalhes || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n');
      const txt = `Pipeline MD — pedido ${protocolo(p)}\nEtapa: ${STATUS[p.status] || p.status}\nServiço: ${p.servico}\nCliente: ${p.nome}\nRecebido: ${quando(p).toLocaleString('pt-BR')} pelo ${p.fonte === 'app' ? 'aplicativo' : 'site'}\n${p.origem ? 'Origem: ' + p.origem + '\n' : ''}${p.destino ? 'Destino: ' + p.destino + '\n' : ''}${det ? 'Detalhes:\n' + det + '\n' : ''}${p.valor ? 'Orçamento: ' + fmtR(p.valor) + '\n' : ''}${p.agendadoPara ? 'Agendado: ' + dataHoraBR(p.agendadoPara) + (p.equipe ? ' · ' + p.equipe : '') + '\n' : ''}Descrição: ${p.descricao || ''}${p.notas ? '\nAnotações: ' + p.notas : ''}`;
      try { await navigator.clipboard.writeText(txt); t.closest('#copiarClaude').lastChild.textContent = 'Copiado! Cole no Claude'; } catch (e) { prompt('Copie o pedido:', txt); }
      return;
    }
    const st = t.closest('[data-status]');
    if (st && id) { try { await cotacao.mudarStatus(id, st.dataset.status); } catch (e) { erro(e); } return; }
    if (t.closest('#salvarNotas') && id) {
      try { await cotacao.atualizar(id, { notas: $('notas').value }); delete rascunho[id]; $('notaMsg').textContent = 'Salvo ✓'; } catch (e) { erro(e); } return;
    }
    if (t.closest('#excluir') && id) {
      if (confirmar !== id) { confirmar = id; rota(true); setTimeout(() => { if (confirmar === id) { confirmar = null; rota(true); } }, 5000); return; }
      try { await cotacao.excluir(id); confirmar = null; location.hash = 'pedidos'; } catch (e) { erro(e); }
    }
  });
  document.addEventListener('md:preco-confirmado', ev => { if (pf[ev.detail?.cotacao]) delete pf[ev.detail.cotacao].valor; });
  document.addEventListener('input', ev => {
    if (ev.target.id === 'busca') { busca = ev.target.value; rota(true); }
    if (ev.target.id === 'notas' && location.hash.startsWith('#p-')) rascunho[location.hash.slice(3)] = ev.target.value;
    if (ev.target.dataset?.pf && location.hash.startsWith('#p-')) { const id = location.hash.slice(3); (pf[id] = pf[id] || {})[ev.target.dataset.pf] = ev.target.value; }
  });
  document.addEventListener('submit', async ev => {
    if (ev.target.id !== 'formCfg') return;
    ev.preventDefault();
    const dados = {}; CAMPOS.forEach(([k]) => { dados[k] = $('c_' + k).value.trim(); });
    dados.whatsapp = dados.whatsapp.replace(/\D/g, '');
    const ts = [...document.querySelectorAll('.svcT')], ds = [...document.querySelectorAll('.svcD')];
    dados.servicos = ts.map((x, i) => ({ t: x.value.trim(), d: ds[i].value.trim() }));
    const m = $('cfgMsg');
    try { await configuracao.salvar(dados); m.textContent = 'Salvo! Já aparece no site e no app.'; m.className = 'text-sm font-semibold text-emerald-700'; }
    catch (e) { m.textContent = 'Erro ao salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); m.className = 'text-sm font-semibold text-red-700'; }
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
icons();
