import { instalarAutomacao, botoesAutomacao, botaoEstimativa } from '../components/automacao.js';
import { instalarOrdens, botaoOrdem, botaoOrdens } from '../components/ordens.js';
import { CAMPOS_CONFIG, CONFIG_ADMIN as DEFAULTS, repositorioConfiguracao } from '../services/configuracao.js';
import { somenteDigitos as soNumeros } from '../utils/format.js';
import { iniciarFirebase, firebaseConfigurado } from '../services/firebase.js';
import { repositorioCotacoes } from '../services/cotacoes.js';
import { vincularLogin } from '../components/login.js';
import { porId as $, escaparHTML as esc, alternarTelas } from '../utils/dom.js';
import { STATUS_COTACAO as STATUS, administrador, etapasDaCotacao } from '../operacao.js';

const show = id => alternarTelas(['viewSetup', 'viewLogin', 'viewApp'], id);
// Tudo que vem do banco é texto digitado por visitantes: sempre escapar

if (!firebaseConfigurado()) {
  show('viewSetup');
} else {
  const cliente = await iniciarFirebase({ autenticacao: true });
  const { auth, authSDK } = cliente;
  const { onIdTokenChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } = authSDK;
  const cotacao = repositorioCotacoes(cliente);
  const configuracao = repositorioConfiguracao(cliente);
  const ordens = instalarOrdens(cliente, { gestor: true });
  const automacao = instalarAutomacao(cliente, async () => {
    const { db, firestore } = cliente;
    const dados = await firestore.getDocs(firestore.query(firestore.collection(db, 'equipe'), firestore.where('ativo', '==', true)));
    return dados.docs.map(d => ({ id: d.id, ...d.data() }));
  });
  $('ordensAdmin').innerHTML = `${botaoOrdens} ${botoesAutomacao}`;

  let cotacoes = [];
  let pararLista = null;
  let confirmarExclusao = null;

  /* ---------------- Login ---------------- */
  const loginMsg = (txt, ok) => {
    const el = $('loginMsg');
    el.textContent = txt;
    el.className = 'mt-3 rounded-lg px-3 py-2 text-sm ' + (ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700');
  };
  vincularLogin($('loginForm'),
    () => signInWithEmailAndPassword(auth, $('email').value.trim(), $('senha').value),
    () => loginMsg('E-mail ou senha incorretos.'));
  $('btnReset').addEventListener('click', async () => {
    const email = $('email').value.trim();
    if (!email) return loginMsg('Digite seu e-mail acima e clique de novo.');
    try { await sendPasswordResetEmail(auth, email); loginMsg('Enviamos um link para redefinir a senha no seu e-mail.', true); }
    catch (e) { loginMsg('Não foi possível enviar. Confira o e-mail.'); }
  });
  $('btnSair').addEventListener('click', () => signOut(auth));

  let sessao = 0;
  onIdTokenChanged(auth, async user => {
    const ciclo = ++sessao;
    const acesso = await administrador(user).catch(() => false);
    if (ciclo !== sessao) return;
    $('userBox').classList.toggle('hidden', !acesso);
    $('userBox').classList.toggle('flex', acesso);
    if (pararLista) { pararLista(); pararLista = null; }
    if (!acesso) {
      ordens.limpar(); automacao.limpar();
      cotacoes = [];
      $('lista').replaceChildren();
      show('viewLogin');
      if (user) {
        loginMsg('Entre com uma conta administrativa com e-mail verificado.');
        await signOut(auth);
      }
      return;
    }
    $('userEmail').textContent = user.email;
    show('viewApp');
    ouvirCotacoes();
    carregarConfig();
  });

  /* ---------------- Abas ---------------- */
  const abas = [...document.querySelectorAll('.tab')];
  function selecionarAba(aba) {
    for (const item of abas) {
      const ativa = item === aba;
      item.setAttribute('aria-selected', ativa);
      item.tabIndex = ativa ? 0 : -1;
      $(item.getAttribute('aria-controls')).classList.toggle('hidden', !ativa);
    }
  }
  abas.forEach((aba, indice) => {
    aba.addEventListener('click', () => selecionarAba(aba));
    aba.addEventListener('keydown', ev => {
      const destino = {
        Home: 0, End: abas.length - 1,
        ArrowLeft: (indice + abas.length - 1) % abas.length,
        ArrowRight: (indice + 1) % abas.length
      }[ev.key];
      if (typeof destino !== 'number') return;
      ev.preventDefault();
      selecionarAba(abas[destino]);
      abas[destino].focus();
    });
  });

  /* ---------------- Cotações (tempo real) ---------------- */
  function ouvirCotacoes() {
    pararLista = cotacao.observar(500, registros => {
      $('permErro').classList.add('hidden');
      cotacoes = registros;
      render();
    }, err => {
      $('permErro').textContent = err.code === 'permission-denied'
        ? 'A sessão atual não tem permissão para ver as cotações.'
        : 'Erro ao carregar as cotações: ' + err.message;
      $('permErro').classList.remove('hidden');
    });
  }

  const dataBR = ts => ts?.toDate ? ts.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'agora';

  const linkWhats = c => {
    let n = soNumeros(c.contato);
    if (n.length < 10) return '';
    if (!n.startsWith('55')) n = '55' + n;
    const msg = `Olá, ${c.nome}! Aqui é da MD Transportes, sobre a sua cotação de ${c.servico}.`;
    return `/simular/whatsapp/${n}?text=${encodeURIComponent(msg)}`;
  };

  function filtradas() {
    const termo = $('busca').value.trim().toLowerCase();
    const st = $('filtro').value;
    return cotacoes.filter(c => (!st || c.status === st) &&
      (!termo || [c.nome, c.servico, c.origem, c.destino, c.descricao, c.contato, c.email].join(' ').toLowerCase().includes(termo)));
  }

  function render() {
    const conta = s => cotacoes.filter(c => c.status === s).length;
    $('stats').innerHTML = [
      ['Novas', conta('nova'), 'text-amber-600'],
      ['Orçamento / agendados', conta('orcamento') + conta('agendado'), 'text-navy-800'],
      ['Concluídas', conta('concluida'), 'text-emerald-700'],
      ['Total', cotacoes.length, 'text-navy-900']
    ].map(([l, n, cor]) => `<div class="md-card"><p class="text-sm text-slate-600">${l}</p><p class="mt-1 text-3xl font-extrabold ${cor}">${n}</p></div>`).join('');

    const lista = filtradas();
    if (!cotacoes.length) {
      $('lista').innerHTML = `<div class="md-empty">Nenhuma cotação ainda. Quando alguém pedir orçamento pelo site ou pelo app, ela aparece aqui na hora.</div>`;
      return;
    }
    if (!lista.length) {
      $('lista').innerHTML = `<div class="md-empty">Nenhuma cotação encontrada com esse filtro.</div>`;
      return;
    }
    $('lista').innerHTML = lista.map(c => {
      const wa = linkWhats(c);
      const rota = [c.origem, c.destino].filter(Boolean).map(esc).join(' → ');
      return `
      <article class="md-card sm:p-6" data-id="${esc(c.id)}">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="text-lg font-bold">${esc(c.nome)}</h3>
            <p class="text-sm text-slate-500">${dataBR(c.createdAt)} · <span class="font-semibold text-navy-900">${esc(c.servico)}</span> · <b>${esc(c.protocolo || ('MD-' + String(c.id).slice(-6).toUpperCase()))}</b> · <span class="rounded bg-mist px-1.5 py-0.5 text-xs font-semibold text-slate-600">${c.fonte === 'app' ? 'App' : 'Site'}</span></p>
          </div>
          <span class="md-badge" data-estado="${esc(c.status === 'concluida' ? 'confirmado' : c.status)}">${STATUS[c.status] || esc(c.status)}</span>
        </div>
        ${rota ? `<p class="mt-3 text-sm"><span class="text-slate-500">Rota:</span> <strong>${rota}</strong></p>` : ''}
        ${c.detalhes && Object.keys(c.detalhes).length ? `
        <dl class="mt-3 grid gap-x-6 gap-y-1.5 rounded-xl bg-mist p-3 text-sm sm:grid-cols-2">
          ${Object.entries(c.detalhes).map(([k, v]) => `<div class="flex justify-between gap-3"><dt class="text-slate-500">${esc(k)}</dt><dd class="text-right font-semibold">${esc(v)}</dd></div>`).join('')}
        </dl>
        ${c.descricao && c.descricao.includes('\n\n') ? `<p class="mt-2 whitespace-pre-line text-slate-700"><span class="text-slate-500">Observações:</span> ${esc(c.descricao.split('\n\n')[0])}</p>` : ''}`
        : `<p class="mt-2 whitespace-pre-line text-slate-700">${esc(c.descricao)}</p>`}
        ${c.contato ? `<p class="mt-2 text-sm"><span class="text-slate-500">Contato:</span> <strong class="whitespace-nowrap">${esc(c.contato)}</strong></p>` : `<p class="mt-2 text-sm text-slate-400">Sem número informado — o cliente deve ter chamado pelo WhatsApp.</p>`}
        ${c.email ? `<p class="mt-1 text-sm"><span class="text-slate-500">E-mail:</span> <a class="font-semibold text-navy-800 underline" href="/simular/email/${esc(c.email)}">${esc(c.email)}</a></p>` : ''}

        <label class="mt-4 block text-xs font-semibold text-slate-500" for="n_${esc(c.id)}">Anotações internas</label>
        <textarea id="n_${esc(c.id)}" rows="2" maxlength="2000" class="field mt-1 text-sm notas" placeholder="Ex.: valor passado, data combinada…">${esc(c.notas || '')}</textarea>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          ${botaoOrdem(c)} ${botaoEstimativa(c)}
          ${!c.ordemId ? `<select class="field status w-auto text-sm" aria-label="Status da cotação">
            ${etapasDaCotacao(c.status).filter(v => !(c.rastreioHash && v === 'agendado' && v !== c.status)).map(v => `<option value="${esc(v)}" ${v === c.status ? 'selected' : ''}>${esc(STATUS[v] || v)}</option>`).join('')}
          </select>` : ''}
          <button class="salvarNota md-button md-button--secondary text-sm">Salvar anotação</button>
          ${wa ? `<a href="${esc(wa)}" target="_blank" rel="noopener" class="md-whatsapp inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-bold">Responder no WhatsApp</a>` : ''}
          ${!c.ordemId ? `<button class="excluir ml-auto md-button text-sm ${confirmarExclusao === c.id ? 'md-button--danger-solid' : 'md-button--danger'}">
            ${confirmarExclusao === c.id ? 'Confirmar exclusão' : 'Excluir'}
          </button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  $('busca').addEventListener('input', render);
  $('filtro').addEventListener('change', render);

  // Ações nos cards (delegação)
  $('lista').addEventListener('change', async ev => {
    if (!ev.target.classList.contains('status')) return;
    const id = ev.target.closest('article').dataset.id;
    try { await cotacao.mudarStatus(id, ev.target.value); }
    catch (e) { alertaErro(e); render(); }
  });
  $('lista').addEventListener('click', async ev => {
    const art = ev.target.closest('article'); if (!art) return;
    const id = art.dataset.id;
    if (ev.target.closest('.salvarNota')) {
      const btn = ev.target.closest('.salvarNota');
      try {
        await cotacao.atualizar(id, { notas: art.querySelector('.notas').value });
        btn.textContent = 'Salvo ✓';
      } catch (e) { alertaErro(e); }
    }
    if (ev.target.closest('.excluir')) {
      if (confirmarExclusao !== id) { confirmarExclusao = id; render(); setTimeout(() => { if (confirmarExclusao === id) { confirmarExclusao = null; render(); } }, 5000); return; }
      confirmarExclusao = null;
      try { await cotacao.excluir(id); } catch (e) { alertaErro(e); }
    }
  });
  function alertaErro(e) {
    $('permErro').textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message);
    $('permErro').classList.remove('hidden');
  }

  // Planilha CSV (abre no Excel / Google Planilhas)
  $('btnCsv').addEventListener('click', () => {
    const cols = [['Data', c => dataBR(c.createdAt)], ['Nome/Empresa', c => c.nome], ['Contato', c => c.contato], ['E-mail', c => c.email], ['Origem do pedido', c => c.fonte === 'app' ? 'App' : 'Site'], ['Serviço', c => c.servico],
      ['Origem', c => c.origem], ['Destino', c => c.destino], ['Descrição', c => c.descricao], ['Detalhes', c => Object.entries(c.detalhes || {}).map(([k, v]) => k + ': ' + v).join(' | ')], ['Status', c => STATUS[c.status] || c.status], ['Valor', c => c.valor ? String(c.valor).replace('.', ',') : ''], ['Agendado', c => c.agendadoPara || ''], ['Equipe', c => c.equipe || ''], ['Anotações', c => c.notas]];
    const cel = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
    const csv = '﻿' + [cols.map(c => cel(c[0])).join(';'), ...filtradas().map(r => cols.map(c => cel(c[1](r))).join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `cotacoes-md-transportes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------------- Informações do site ---------------- */
  const CAMPOS = CAMPOS_CONFIG.map(([campo]) => campo);
  async function carregarConfig() {
    let cfg = DEFAULTS;
    try { const dados = await configuracao.ler(); if (dados) cfg = { ...DEFAULTS, ...dados }; } catch {}
    CAMPOS.forEach(k => { $('c_' + k).value = cfg[k] || ''; });
    const svcs = Array.isArray(cfg.servicos) && cfg.servicos.length === 5 ? cfg.servicos : DEFAULTS.servicos;
    $('svcFields').innerHTML = svcs.map((s, i) => `
      <div class="grid gap-2 rounded-xl bg-mist p-4 sm:grid-cols-[1fr_2fr]">
        <input class="field svcT" value="${esc(s.t)}" aria-label="Título do serviço ${i + 1}">
        <textarea class="field svcD" rows="2" aria-label="Descrição do serviço ${i + 1}">${esc(s.d)}</textarea>
      </div>`).join('');
  }
  $('configForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const dados = {};
    CAMPOS.forEach(k => { dados[k] = $('c_' + k).value.trim(); });
    dados.whatsapp = dados.whatsapp.replace(/\D/g, '');
    const ts = [...document.querySelectorAll('.svcT')], ds = [...document.querySelectorAll('.svcD')];
    dados.servicos = ts.map((t, i) => ({ t: t.value.trim(), d: ds[i].value.trim() }));
    const msg = $('cfgMsg');
    try {
      await configuracao.salvar(dados);
      msg.textContent = 'Salvo! O site já mostra as novas informações.'; msg.className = 'text-sm font-semibold text-emerald-700';
    } catch (e) {
      msg.textContent = 'Erro ao salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); msg.className = 'text-sm font-semibold text-red-700';
    }
  });
}
