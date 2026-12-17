import { criarFilaEntregas } from '../services/fila-entregas.js';
import { repositorioOrdens } from '../services/ordens.js';
import { protocoloDoId } from '../utils/format.js';
import { instalarOrdens } from '../components/ordens.js';
import { vincularLogin } from '../components/login.js';
import { iniciarFirebase } from '../services/firebase.js';
import { repositorioEquipe, emailDaEquipe as paraEmail } from '../services/equipe.js';
import { diaOperacional as hoje, doisDigitos as z, fmtCnpj } from '../utils/format.js';
import { lerChave } from '../utils/nota.js';
import { porId as $, escaparHTML as esc, alternarTelas, ativarAtalhoConteudo } from '../utils/dom.js';
import { renderizarIcones as icons } from '../components/icons.js';
import { administrador } from '../operacao.js';
import { criarBloqueio } from '../components/bloqueio.js';
import { escritorio, podeTriar } from '../utils/papeis.js';
import { notificacoesDaEquipe } from '../services/notificacoes.js';

ativarAtalhoConteudo();

const show = v => alternarTelas(['vLogin', 'vApp', 'vSemAcesso', 'vDono'], v, 'vApp');
const hora = t => { const d = t?.toDate ? t.toDate() : (t ? new Date(t) : null); return d ? `${z(d.getHours())}:${z(d.getMinutes())}` : 'enviando…'; };
let toastT;
const toast = t => { const e = $('toast'); e.textContent = t; e.classList.remove('off'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.add('off'), 3200); };
const bip = () => { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 1320; o.connect(g); g.connect(c.destination); g.gain.value = .15; o.start(); o.stop(c.currentTime + .12); navigator.vibrate && navigator.vibrate(60); } catch (e) {} };
/* ---------- Foto: abre a câmera e reduz o tamanho ---------- */
// Endereço aproximado a partir do GPS (OpenStreetMap, grátis). Se não responder em 4 s, fica só a coordenada.
async function endereco(g) {
  if (!g) return '';
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(`/simular/geocodificacao?format=jsonv2&zoom=17&accept-language=pt-BR&lat=${g.lat}&lon=${g.lng}`, { signal: ctl.signal });
    clearTimeout(t); const j = await r.json(); const a = j.address || {};
    return [[a.road, a.house_number].filter(Boolean).join(', '), a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village].filter(Boolean).join(' · ').slice(0, 160);
  } catch (e) { return ''; }
}
const dataHora = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
function linhasLocal(g, end) {
  return [end || (g ? 'Endereço não encontrado' : 'Sem localização (GPS desligado)'), g ? `GPS ${g.lat.toFixed(5)}, ${g.lng.toFixed(5)} (±${g.precisao} m)` : ''].filter(Boolean);
}
// Desenha o carimbo (data, hora, local) na parte de baixo da foto
const medidasCarimbo = (w, n) => { const fs = Math.max(14, Math.round(w / 32)), lh = Math.round(fs * 1.35), pad = Math.round(fs * .7); return { fs, lh, pad, h: pad * 2 + lh * n }; };
// Versão que acrescenta uma faixa ABAIXO da foto (não cobre nada da imagem)
function comFaixa(cv, linhas) {
  const { h } = medidasCarimbo(cv.width, linhas.length);
  const novo = document.createElement('canvas'); novo.width = cv.width; novo.height = cv.height + h;
  const c = novo.getContext('2d'); c.fillStyle = '#0f1722'; c.fillRect(0, 0, novo.width, novo.height); c.drawImage(cv, 0, 0);
  carimbar(novo, linhas); return novo;
}
function carimbar(cv, linhas) {
  const c = cv.getContext('2d'), w = cv.width, { fs, lh, pad, h } = medidasCarimbo(w, linhas.length);
  c.fillStyle = 'rgba(15,23,34,.72)'; c.fillRect(0, cv.height - h, w, h);
  c.fillStyle = '#e41e2c'; c.fillRect(0, cv.height - h, Math.max(4, fs / 3), h);
  c.textBaseline = 'top';
  linhas.forEach((t, i) => { c.font = `${i === 0 ? 700 : 500} ${fs}px Montserrat, Arial, sans-serif`; c.fillStyle = i === 0 ? '#ffffff' : '#dbe7f3'; c.fillText(String(t).slice(0, 70), pad + fs / 3, cv.height - h + pad + i * lh); });
}
function tirarFoto(qual, larguraMax, carimbo) {
  return new Promise(resolve => {
    const inp = $(qual === 'selfie' ? 'camSelfie' : 'camTraseira');
    inp.value = '';
    inp.oncancel = () => resolve(null);
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return resolve(null);
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = async () => {
        const esc_ = Math.min(1, larguraMax / Math.max(img.width, img.height));
        let cv = document.createElement('canvas'); cv.width = Math.round(img.width * esc_); cv.height = Math.round(img.height * esc_);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        if (carimbo) { try { cv = comFaixa(cv, await carimbo()); } catch (e) {} }
        let q = .7, data = cv.toDataURL('image/jpeg', q);
        while (data.length > 380000 && q > .3) { q -= .1; data = cv.toDataURL('image/jpeg', q); }
        resolve(data);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    };
    inp.click();
  });
}
// Localização: pedida assim que o app abre (no iPhone, pedir junto com a câmera faz o aviso sumir)
// e mantida atualizada enquanto o app está aberto.
let ultimaPos = null, estadoGps = 'pedindo', vigia = null;
const paraPos = p => ({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: Math.round(p.coords.accuracy), em: Date.now() });
function mostrarGps() {
  const el = document.getElementById('gpsStatus'); if (!el) return;
  const txt = { ok: '📍 Localização ativa', pedindo: '📍 Buscando localização…', negado: '⚠️ Localização bloqueada — toque para ver como liberar', erro: '⚠️ Sem sinal de GPS — toque para tentar de novo' }[estadoGps];
  el.textContent = txt; el.className = 'mt-3 block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold ' + (estadoGps === 'ok' ? 'bg-emerald-50 text-emerald-800' : estadoGps === 'pedindo' ? 'bg-sky-100 text-navy-800' : 'bg-amber-50 text-amber-800');
}
function ligarGps() {
  if (!navigator.geolocation) { estadoGps = 'erro'; mostrarGps(); return; }
  estadoGps = ultimaPos ? 'ok' : 'pedindo'; mostrarGps();
  const ok = p => { ultimaPos = paraPos(p); estadoGps = 'ok'; mostrarGps(); };
  const falha = e => { if (!ultimaPos) { estadoGps = e && e.code === 1 ? 'negado' : 'erro'; mostrarGps(); } };
  navigator.geolocation.getCurrentPosition(ok, falha, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  if (vigia === null) vigia = navigator.geolocation.watchPosition(ok, falha, { enableHighAccuracy: true, maximumAge: 30000 });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && eu) ligarGps(); });
const coordenadas = ({ lat, lng, precisao }) => ({ lat, lng, precisao });
const localizar = () => new Promise(resolve => {
  if (ultimaPos && Date.now() - ultimaPos.em < 120000) { return resolve(coordenadas(ultimaPos)); }
  if (!navigator.geolocation) return resolve(null);
  navigator.geolocation.getCurrentPosition(p => { ultimaPos = paraPos(p); estadoGps = 'ok'; mostrarGps(); resolve(coordenadas(ultimaPos)); },
    () => { if (ultimaPos) { resolve(coordenadas(ultimaPos)); } else resolve(null); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
});

const cliente = await iniciarFirebase({ autenticacao: true, nome: 'md-equipe' });
const { auth, authSDK, firestore } = cliente;
const { onIdTokenChanged, signInWithEmailAndPassword, signOut } = authSDK;
const { serverTimestamp } = firestore;
const equipe = repositorioEquipe(cliente);
const repoOrdens = repositorioOrdens(cliente);
const fila = criarFilaEntregas({
  usuario: () => eu,
  enviar: (dados, uid) => repoOrdens.executar(dados, uid),
  mudou: () => { void renderFila(); }
});
const ordens = instalarOrdens(cliente, {
  fila,
  capturar: () => tirarFoto('traseira', 1280),
  localizar,
  scanner: () => new Promise(resolve => void abrirLeitor(null, resolve))
});
let pararTarefas, pararAvisos;
let leituraOrdem;
let versaoLeitor = 0;

// Quem trabalha no escritório só bate ponto: sem bipagem de notas nem tarefas de rota.
// Escritório com conferência ligada vê Ponto + Tarefas (triagem); escritório sem conferência só o Ponto.
const doEscritorio = () => escritorio(perfil?.funcao);
const soPonto = () => doEscritorio() && !podeTriar(perfil);
let eu = null, perfil = null, pontos = [], emRota = [], entreguesHoje = [], paradas = [], enviando = false, tarefasNovas = 0;
const lidas = [];   // notas lidas nesta sessão do leitor
const conferidas = {};   // nota → { conferencia: 'camera' | 'digitada', fotoNota } antes da entrega
let modoEntrega = null;  // nota que está sendo conferida na entrega

vincularLogin($('loginForm'),
  () => { bloqueio.confiarProximoLogin(); return signInWithEmailAndPassword(auth, paraEmail($('usuario').value), $('senha').value); },
  e => {
    bloqueio.aoSair();
    const m = $('loginMsg');
    m.textContent = e.code === 'auth/network-request-failed' ? 'Sem internet. Tente de novo.' : 'Usuário ou senha incorretos.';
    m.className = 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700';
  });
const avisos = notificacoesDaEquipe(auth);
const sair = async () => {
  bloqueio.aoSair();
  try { localStorage.removeItem('md_equipe'); } catch (e) {}
  // Tira o celular da lista de avisos desta pessoa antes de sair (celular compartilhado).
  await Promise.race([avisos.sairDoAparelho(), new Promise(r => setTimeout(r, 4000))]).catch(() => {});
  signOut(auth);
};
const bloqueio = criarBloqueio({ uid: () => eu?.uid || null, nome: () => perfil?.nome || '', sair: () => sair() });
$('bloqueio').addEventListener('click', () => { void bloqueio.configurar(); });
$('sair').addEventListener('click', sair); $('sair2').addEventListener('click', sair); $('sairDono').addEventListener('click', () => { try { localStorage.removeItem('md_dono'); } catch (e) {} signOut(auth); });

let sessao = 0;
let observarPerfil;
function limparOperacao() {
  pararTarefas?.(); pararTarefas = null; pararAvisos?.(); pararAvisos = null; ordens.limpar();
  paradas.forEach(f => f()); paradas = [];
  eu = null; perfil = null; tarefasNovas = 0;
  document.querySelector('[data-contador-tarefas]')?.remove();
  pontos = []; emRota = []; entreguesHoje = [];
  lidas.length = 0;
  for (const chave of Object.keys(conferidas)) delete conferidas[chave];
  if (vigia !== null) { navigator.geolocation.clearWatch(vigia); vigia = null; }
  ultimaPos = null;
  if (!$('vLeitor').classList.contains('hidden')) void fecharLeitor();
  $('tela').replaceChildren();
  try { localStorage.removeItem('md_equipe'); } catch {}
}

onIdTokenChanged(auth, async user => {
  const ciclo = ++sessao;
  observarPerfil?.(); observarPerfil = null;
  limparOperacao();
  if (!user) { show('vLogin'); return; }
  const dono = await administrador(user).catch(() => false);
  if (ciclo !== sessao) return;
  if (dono) { show('vDono'); return; }
  const semAcesso = () => {
    limparOperacao();
    show('vSemAcesso');
  };
  observarPerfil = equipe.observarPerfil(user.uid, snap => {
    // Após autenticação, espero confirmação do servidor. A sessão já validada continua
    // durante uma desconexão, até que uma atualização do servidor informe o bloqueio.
    if (snap.metadata.fromCache && !eu) return;
    const atual = snap.data();
    if (atual?.ativo !== true) return semAcesso();
    perfil = atual;
    if (eu) return;
    eu = user;
    try { localStorage.setItem('md_equipe', '1'); } catch {}
    $('olaNome').textContent = 'Olá, ' + String(perfil.nome || '').split(' ')[0];
    document.querySelector('nav[aria-label="Navegação da equipe"]')?.classList.toggle('hidden', soPonto());
    document.querySelector('.tabbtn[data-tab="entregas"]')?.classList.toggle('hidden', doEscritorio());
    show('vApp'); ouvir(); rota(); icons(); ligarGps(); sincronizarFila();
    if (!soPonto()) void avisos.renovar();
    bloqueio.aoEntrar();
  }, semAcesso);
});

function ouvir() {
  const dia = hoje();
  paradas.push(equipe.observarRegistros('ponto', eu.uid, 'dia', dia, s => {
    pontos = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.toMillis?.() ?? Date.now()) - (b.createdAt?.toMillis?.() ?? Date.now()));
    if (navigator.onLine && s.metadata?.fromCache !== true) mostrarConexao('confirmado', 'Conectado · ' + (perfil.funcao || 'Equipe'));
    rota(true);
  }, avisarConexao));
  if (soPonto()) return;
  // Tarefas novas: contador na aba e aviso na tela de ponto, mesmo sem abrir "Tarefas".
  paradas.push(repoOrdens.observar(eu.uid, '', 0, lista => {
    const novas = lista.filter(o => ['triagem', 'liberada'].includes(o.status)).length;
    const mudou = novas !== tarefasNovas;
    tarefasNovas = novas;
    const aba = document.querySelector('.tabbtn[data-tab="tarefas"]');
    if (aba) {
      let b = aba.querySelector('[data-contador-tarefas]');
      if (!b) { b = document.createElement('span'); b.dataset.contadorTarefas = ''; b.className = 'absolute right-[22%] top-1.5 min-w-[18px] rounded-full bg-md-red px-1 text-center text-[11px] font-bold leading-[18px] text-white'; aba.classList.add('relative'); aba.append(b); }
      b.textContent = String(novas);
      b.hidden = !novas;
      b.setAttribute('aria-label', `${novas} ${novas === 1 ? 'tarefa nova' : 'tarefas novas'}`);
    }
    if (mudou) { if (novas && navigator.vibrate) navigator.vibrate(200); rota(true); }
  }, () => {}));
  if (doEscritorio()) return;   // escritório confere ordens; não bipa notas avulsas
  paradas.push(equipe.observarRegistros('entregas', eu.uid, 'status', 'rota', s => {
    emRota = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => !d.ordemId); rota(true);
  }, avisarConexao));
  paradas.push(equipe.observarRegistros('entregas', eu.uid, 'diaEntrega', dia, s => {
    entreguesHoje = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(d => !d.ordemId); rota(true);
  }, avisarConexao));
}

/* ---------- Telas ---------- */
// Convite para ligar a notificação nativa (tarefa nova / ordem para conferir com o app fechado).
function cartaoAvisos() {
  const e = avisos.estado(eu?.uid);
  const caixa = conteudo => `<div class="mt-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-300">${conteudo}</div>`;
  if (e === 'desligado') return caixa(`<p class="font-bold">Receba as tarefas no celular</p>
    <p class="mt-1">Aviso na tela do celular quando chegar ${doEscritorio() ? 'ordem para conferir' : 'tarefa nova'}, mesmo com o app fechado.</p>
    <button type="button" id="ativarAvisos" class="mt-3 min-h-[44px] w-full rounded-xl bg-amber-500 px-4 font-bold text-white">Ativar avisos</button>`);
  if (e === 'instalar') return caixa(`<p class="font-bold">Avisos no iPhone</p>
    <p class="mt-1">Toque em <b>Compartilhar</b> → <b>Adicionar à Tela de Início</b>, abra o MD Equipe pelo ícone e ative os avisos.</p>`);
  if (e === 'negado') return caixa(`<p class="font-bold">Avisos bloqueados</p>
    <p class="mt-1">Libere em Configurações do celular → Notificações → MD Equipe (ou no navegador).</p>`);
  return '';
}

function telaPonto() {
  const ultimo = pontos[pontos.length - 1];
  const proximo = ultimo && ultimo.tipo === 'entrada' ? 'saida' : 'entrada';
  const ehEntrada = proximo === 'entrada';
  const dataTxt = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  return `
  <section class="p-4">
    <p class="text-sm capitalize text-slate-500">${esc(dataTxt)}</p>
    ${soPonto() ? '' : cartaoAvisos()}
    ${tarefasNovas && !soPonto() ? `<a href="#tarefas" class="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-md-red p-4 font-bold text-white">
      <span>${doEscritorio() ? (tarefasNovas === 1 ? '1 ordem para conferir' : `${tarefasNovas} ordens para conferir`)
        : tarefasNovas === 1 ? 'Você tem 1 tarefa nova' : `Você tem ${tarefasNovas} tarefas novas`}</span><span aria-hidden="true">Ver</span></a>` : ''}
    <div class="mt-3 rounded-3xl bg-white p-5 text-center shadow-sm ring-1 ring-slate-200">
      <p class="text-sm font-semibold text-slate-500">Próximo registro</p>
      <p class="mt-1 text-3xl font-extrabold ${ehEntrada ? 'text-emerald-700' : 'text-md-red'}">${ehEntrada ? 'Entrada' : 'Saída'}</p>
      <label for="onde" class="mt-4 block text-left text-sm font-semibold">Onde você está? <span class="font-normal text-slate-500">(opcional)</span></label>
      <input id="onde" class="field mt-1.5" maxlength="80" placeholder="Ex.: Galpão MD, cliente Loja X">
      <button id="baterPonto" data-tipo="${proximo}" class="press mt-4 flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl ${ehEntrada ? 'bg-emerald-600' : 'bg-md-red'} text-lg font-extrabold text-white" ${enviando ? 'disabled' : ''}>
        <i data-lucide="camera" class="h-6 w-6"></i>${enviando ? 'Enviando…' : (ehEntrada ? 'Tirar foto e marcar entrada' : 'Tirar foto e marcar saída')}
      </button>
      <button id="gpsStatus" type="button" class="mt-3 block w-full rounded-xl bg-sky-100 px-3 py-2 text-left text-sm font-semibold">📍 Buscando localização…</button>
      <p class="mt-3 text-xs text-slate-500">A hora é a do servidor da MD e a foto sai com data, hora e local.</p>
    </div>
    <h2 class="mt-6 font-bold">Hoje</h2>
    ${pontos.length ? `<ol class="mt-2 space-y-2">${pontos.map(p => `
      <li class="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
        <img src="${esc(p.foto)}" alt="" class="h-12 w-12 shrink-0 rounded-xl object-cover">
        <div class="flex-1"><p class="font-bold ${p.tipo === 'entrada' ? 'text-emerald-700' : 'text-md-red'}">${p.tipo === 'entrada' ? 'Entrada' : 'Saída'} · ${hora(p.createdAt)}</p>
        <p class="text-xs text-slate-500">${esc(p.endereco || p.obs || '')}${p.lat ? '' : ' · sem localização'}</p></div>
      </li>`).join('')}</ol>` : '<p class="mt-2 text-sm text-slate-500">Nenhum registro hoje ainda.</p>'}
  </section>`;
}

function cardNota(n, entregar) {
  return `
  <li class="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
    <div class="flex items-start gap-3">
      <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl ${entregar ? 'bg-sky-100 text-amber-500' : 'bg-emerald-50 text-emerald-700'}"><i data-lucide="${entregar ? 'file-text' : 'check'}" class="h-5 w-5"></i></span>
      <div class="flex-1"><p class="font-bold">NF ${esc(n.numero)}${n.serie ? ' · série ' + esc(n.serie) : ''}</p>
      <p class="text-xs text-slate-500">Emitente ${esc(fmtCnpj(n.cnpj))}</p>
      <p class="text-xs text-slate-500">${entregar ? 'Coletada às ' + hora(n.coletadaEm) : 'Entregue às ' + hora(n.entregueEm) + (n.recebedor ? ' · recebido por ' + esc(n.recebedor) : '')}</p></div>
      ${entregar ? '' : `<img src="${esc(n.foto)}" alt="Canhoto" class="h-12 w-12 shrink-0 rounded-lg object-cover">`}
    </div>
    ${entregar ? (conferidas[n.id] ? `
    <p class="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">✓ Nota conferida ${conferidas[n.id].conferencia === 'camera' ? 'pela câmera' : '(chave digitada)'}</p>
    <label class="mt-3 block text-sm font-semibold" for="rec-${n.id}">Quem recebeu?</label>
    <input id="rec-${n.id}" class="field mt-1.5" maxlength="80" placeholder="Nome de quem assinou">
    <button data-entregar="${n.id}" class="press mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white" ${enviando ? 'disabled' : ''}><i data-lucide="camera" class="h-5 w-5"></i>2. Foto do canhoto e entregar</button>` : `
    <button data-conferir="${n.id}" class="press mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 font-bold text-white"><i data-lucide="scan-barcode" class="h-5 w-5"></i>1. Bipar a nota para entregar</button>`) : ''}
  </li>`;
}
function telaEntregas() {
  return `
  <section class="p-4">
    <button id="abrirLeitor" class="press flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-amber-500 text-lg font-extrabold text-white">
      <i data-lucide="scan-barcode" class="h-6 w-6"></i>Bipar notas que peguei
    </button>
    <h2 class="mt-6 font-bold">Em rota <span class="text-slate-500">(${emRota.length})</span></h2>
    ${emRota.length ? `<ul class="mt-2 space-y-3">${emRota.map(n => cardNota(n, true)).join('')}</ul>` : '<p class="mt-2 text-sm text-slate-500">Nenhuma nota com você agora. Toque em "Bipar notas" quando pegar a carga.</p>'}
    <h2 class="mt-6 font-bold">Entregues hoje <span class="text-slate-500">(${entreguesHoje.length})</span></h2>
    ${entreguesHoje.length ? `<ul class="mt-2 space-y-3">${entreguesHoje.map(n => cardNota(n, false)).join('')}</ul>` : '<p class="mt-2 text-sm text-slate-500">Ainda nenhuma entrega hoje.</p>'}
  </section>`;
}

function sincronizarFila() {
  if (eu) void fila.sincronizar().catch(() => {});
}
function mostrarConexao(estado, texto) {
  const sinal = $('sinal');
  sinal.dataset.estado = estado;
  if (sinal.textContent !== texto) sinal.textContent = texto;
}
function avisarConexao() {
  mostrarConexao('pendente', 'Sem conexão. Comprovantes na fila serão sincronizados ao reconectar.');
}
window.addEventListener('offline', avisarConexao);
window.addEventListener('online', () => {
  mostrarConexao('sincronizando', 'Rede disponível. Verificando sincronização…');
  sincronizarFila();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') sincronizarFila();
});
setInterval(sincronizarFila, 8000);

async function renderFila() {
  const area = $('filaOperacional');
  if (!area || !eu) return;
  const uid = eu.uid;
  const estadosFila = {
    pendente: 'Pendente de sincronização', sincronizando: 'Sincronizando',
    confirmado: 'Confirmado pelo servidor', erro: 'Falha na sincronização'
  };
  try {
    const itens = await fila.listar();
    if (eu?.uid !== uid || !area.isConnected) return;
    area.innerHTML = itens.length ? `<h2 class="font-bold">Sincronização de entregas</h2><ul>${itens.map(item =>
      `<li class="md-card mt-2 text-sm">
      <strong>${esc(protocoloDoId(item.ordem))}</strong>
      <span class="md-badge" data-estado="${esc(item.estado)}">${esc(estadosFila[item.estado])}</span>
      ${item.estado === 'erro' ? `<p>Revise a tarefa e o acesso antes de registrar novamente.</p>
        <button type="button" class="md-button md-button--danger mt-2" data-descartar-fila="${esc(item.id)}">Descartar esta cópia local</button>` : ''}
      </li>`).join('')}</ul>` : '<p class="md-empty text-sm">Nenhum comprovante na fila local.</p>';
  } catch {
    if (area.isConnected) area.textContent = 'Não foi possível acessar a fila local.';
  }
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-descartar-fila]');
  if (b && confirm('Descartar esta cópia local? Confira antes se o servidor recebeu o comprovante.')) {
    void fila.descartar(b.dataset.descartarFila).catch(() => {});
  }
});

function rota(silencioso) {
  if (!eu) return;
  if (!perfil) return;
  let r = soPonto() ? 'ponto' : (location.hash.slice(1) || 'ponto');
  if (r === 'entregas' && doEscritorio()) r = 'ponto';
  if (r === 'tarefas') {
    if (!$('tarefasAtribuidas')) {
      $('tela').innerHTML = '<section class="p-4"><h1 class="font-display text-xl font-bold">Minhas tarefas</h1><div id="avisosOperacionais" class="mt-2" aria-live="polite"></div><div id="filaOperacional" class="mt-2" aria-live="polite"></div><div id="tarefasAtribuidas"></div></section>';
      pararTarefas = ordens.lista($('tarefasAtribuidas'), eu.uid);
      void renderFila();
      pararAvisos = repoOrdens.avisos(eu.uid, itens => {
        const area = $('avisosOperacionais');
        if (area) area.innerHTML = itens.slice(0, 8).map(v => `<p class="mb-1 rounded-xl bg-sky-100 p-2 text-sm font-semibold">
          ${esc(v.titulo)} · ${esc(protocoloDoId(v.ordem))}</p>`).join('');
      }, () => {});
      sincronizarFila();
    }
    document.querySelectorAll('.tabbtn').forEach(t => {
      if (t.dataset.tab === 'tarefas') t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    });
    return;
  }
  pararTarefas?.(); pararTarefas = null; pararAvisos?.(); pararAvisos = null;
  const ae = document.activeElement;
  if (silencioso && ae && /INPUT|TEXTAREA/.test(ae.tagName) && ae.closest('#tela')) return;   // não apaga o que está sendo digitado
  const guardado = {}; document.querySelectorAll('#tela input').forEach(i => { if (i.value) guardado[i.id] = i.value; });
  $('tela').innerHTML = `<div class="${silencioso ? '' : 'screen'}">${r === 'entregas' ? telaEntregas() : telaPonto()}</div>`;
  Object.entries(guardado).forEach(([k, v]) => { if ($(k)) $(k).value = v; });
  mostrarGps();
  document.querySelectorAll('.tabbtn').forEach(t => t.dataset.tab === (r === 'entregas' ? 'entregas' : 'ponto') ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'));
  icons();
}
window.addEventListener('hashchange', () => { rota(); window.scrollTo(0, 0); });

/* ---------- Ações ---------- */
document.addEventListener('click', async ev => {
  const t = ev.target;
  const bp = t.closest('#baterPonto');
  if (bp && !enviando) {
    const ator = eu; if (!ator) return;
    const tipo = bp.dataset.tipo, obs = ($('onde')?.value || '').trim().slice(0, 80);
    const pos = localizar();                 // já começa a pegar o GPS enquanto a câmera abre
    const end = pos.then(endereco);
    const foto = await tirarFoto('selfie', 640, async () => { const g = await pos, e = await end; return [`${tipo === 'entrada' ? 'ENTRADA' : 'SAÍDA'} · ${perfil?.nome || ''}`, dataHora(), ...linhasLocal(g, e)]; });
    if (!foto || eu !== ator) return;
    enviando = true; rota(true);
    try {
      const g = await pos, e = await end;
      if (eu !== ator) { enviando = false; return; }
      const dados = { uid: ator.uid, nome: perfil.nome || '', tipo, foto, dia: hoje(), createdAt: serverTimestamp() };
      if (obs) dados.obs = obs;
      if (e) dados.endereco = e;
      if (g) Object.assign(dados, g);
      await equipe.registrarPonto(dados);
      bip(); toast(`${tipo === 'entrada' ? 'Entrada' : 'Saída'} registrada${g ? '' : ' (sem localização — ative o GPS)'}.`);
      if ($('onde')) $('onde').value = '';
    } catch (e) { toast('Não foi possível registrar: ' + (e.code === 'permission-denied' ? 'confira se a data e a hora do celular estão certas (automáticas) ou fale com o escritório.' : 'tente de novo.')); }
    enviando = false; rota(true);
    return;
  }
  const cf = t.closest('[data-conferir]');
  if (cf) { const n = emRota.find(x => x.id === cf.dataset.conferir); if (n) abrirLeitor(n); return; }
  const en = t.closest('[data-entregar]');
  if (en && !enviando) {
    const ator = eu; if (!ator) return;
    const id = en.dataset.entregar, rec = ($('rec-' + id)?.value || '').trim().slice(0, 80);
    const conf = conferidas[id], nota = emRota.find(x => x.id === id);
    if (!conf) { toast('Primeiro bipe a nota para conferir.'); return; }
    if (!rec) { toast('Escreva o nome de quem recebeu.'); $('rec-' + id)?.focus(); return; }
    const pos = localizar();
    const end = pos.then(endereco);
    const foto = await tirarFoto('traseira', 1280, async () => { const g = await pos, e = await end; return [`ENTREGA NF ${nota?.numero || ''} · recebido por ${rec}`, `${dataHora()} · ${perfil?.nome || ''}`, ...linhasLocal(g, e)]; });
    if (!foto || eu !== ator) return;
    enviando = true; rota(true);
    try {
      const g = await pos, e = await end;
      if (eu !== ator) { enviando = false; return; }
      const dados = { status: 'entregue', foto, recebedor: rec, diaEntrega: hoje(), entregueEm: serverTimestamp(), conferencia: conf.conferencia };
      if (conf.fotoNota) dados.fotoNota = conf.fotoNota;
      if (e) dados.endereco = e;
      if (g) Object.assign(dados, g);
      await equipe.concluirEntrega(id, dados);
      delete conferidas[id];
      bip(); toast('Entrega registrada com o canhoto.');
    } catch (e) { toast('Não foi possível salvar a entrega. Tente de novo.'); }
    enviando = false; rota(true);
    return;
  }
  if (t.closest('#gpsStatus')) {
    if (estadoGps === 'negado') alert('Para liberar a localização no iPhone:\n\n1. Ajustes → Privacidade e Segurança → Serviços de Localização: LIGADO.\n2. Na mesma tela, desça até "Sites do Safari" (ou "MD Equipe") e escolha "Durante o Uso" e "Localização Exata".\n3. Feche o app MD Equipe e abra de novo.\n\nNo Android: toque no cadeado/ícone do app → Permissões → Localização → Permitir.');
    else ligarGps();
    return;
  }
  if (t.closest('#abrirLeitor')) abrirLeitor();
});

/* ---------- Leitor de notas ---------- */
let leitor = null;
async function somarNota(txt) {
  if (!eu) return false;
  const n = lerChave(txt);
  const msg = $('leitorMsg');
  if (!n) { msg.textContent = 'Código não é de nota fiscal (ou está incompleto).'; return false; }
  if (lidas.includes(n.chave) || emRota.some(x => x.chave === n.chave)) { msg.textContent = `NF ${n.numero} já está na sua lista.`; return false; }
  lidas.push(n.chave); bip();
  msg.textContent = `NF ${n.numero} adicionada ✓`;
  $('leitorConta').textContent = `${lidas.length} ${lidas.length === 1 ? 'nota lida' : 'notas lidas'} agora`;
  try {
    // Id = chave da nota: a mesma nota não entra duas vezes
    await equipe.coletarEntrega(n, eu.uid, perfil.nome || '', hoje());
  } catch (e) {
    lidas.splice(lidas.indexOf(n.chave), 1);
    msg.textContent = e.code === 'permission-denied' ? `NF ${n.numero} já foi registrada por outra pessoa.` : 'Não foi possível salvar. Tente de novo.';
    return false;
  }
  return true;
}
// Na entrega: só aceita a MESMA nota e guarda a imagem da câmera no momento da leitura como prova
function quadroDaCamera() {
  try {
    const v = document.querySelector('#leitor video'); if (!v || !v.videoWidth) return null;
    const e = Math.min(1, 720 / v.videoWidth), cv = document.createElement('canvas');
    cv.width = Math.round(v.videoWidth * e); cv.height = Math.round(v.videoHeight * e);
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    carimbar(cv, [`NOTA CONFERIDA NF ${modoEntrega?.numero || ''}`, dataHora()]);
    return cv.toDataURL('image/jpeg', .6);
  } catch (e) { return null; }
}
async function conferirNota(txt, manual) {
  const n = lerChave(txt), msg = $('leitorMsg'), alvo = modoEntrega;
  if (!alvo) return false;
  if (!n) { msg.textContent = 'Código não é de nota fiscal.'; return false; }
  if (n.chave !== alvo.chave) { msg.textContent = `Essa é a NF ${n.numero}, não a NF ${alvo.numero}.`; navigator.vibrate && navigator.vibrate([80, 60, 80]); return false; }
  const fotoNota = manual ? null : quadroDaCamera();
  conferidas[alvo.id] = { conferencia: manual || !fotoNota ? 'digitada' : 'camera', fotoNota };
  bip(); await fecharLeitor(true);
  toast(`NF ${alvo.numero} conferida ✓ Agora a foto do canhoto.`);
  return true;
}
async function abrirLeitor(nota, resolverOrdem) {
  const versao = ++versaoLeitor;
  leituraOrdem = resolverOrdem || null;
  modoEntrega = nota || null;
  $('leitorTitulo').textContent = nota ? `Conferir NF ${nota.numero}` : 'Bipar notas fiscais';
  $('leitorAjuda').textContent = nota ? 'Na entrega, bipe o código de barras desta nota. Só a mesma nota é aceita.' : resolverOrdem ? 'Leia a nota da ordem ou digite a chave.' : 'Aponte a câmera para o código de barras da nota (DANFE). Cada nota lida apita e entra na lista.';
  $('fecharLeitor').textContent = nota ? 'Cancelar' : 'Concluir';
  lidas.length = 0; $('leitorMsg').textContent = ''; $('leitorConta').textContent = '';
  $('vLeitor').classList.remove('hidden'); $('vLeitor').classList.add('flex');
  try {
    if (!window.Html5Qrcode) await new Promise((ok, erro) => { const s = document.createElement('script'); s.src = 'vendor/html5-qrcode-2.3.8.min.js'; s.onload = ok; s.onerror = erro; document.head.appendChild(s); });
    if (versao !== versaoLeitor) return;
    const F = window.Html5QrcodeSupportedFormats;
    leitor = new window.Html5Qrcode('leitor', { formatsToSupport: [F.CODE_128, F.QR_CODE, F.ITF, F.CODE_39], experimentalFeatures: { useBarCodeDetectorIfSupported: true }, verbose: false });
    let ultimo = '', quando = 0;
    await leitor.start({ facingMode: 'environment' }, { fps: 12, qrbox: (w, h) => ({ width: Math.floor(w * .9), height: Math.floor(Math.min(h, w) * .45) }) }, txt => {
      if (versao !== versaoLeitor) return;
      if (txt === ultimo && Date.now() - quando < 2500) return; ultimo = txt; quando = Date.now();
      if (leituraOrdem) void lerParaOrdem(txt);
      else modoEntrega ? conferirNota(txt) : somarNota(txt);
    });
  } catch (e) {
    $('leitorMsg').textContent = 'Não deu para abrir a câmera. Permita o uso da câmera ou digite a chave abaixo.';
  }
}
async function lerParaOrdem(txt) {
  const nota = lerChave(txt);
  if (!nota) { $('leitorMsg').textContent = 'Código não é de nota fiscal.'; return false; }
  await fecharLeitor(nota.chave);
  return true;
}
async function fecharLeitor(chave) {
  versaoLeitor++;
  const resolver = leituraOrdem;
  leituraOrdem = null;
  try { if (leitor) { await leitor.stop(); leitor.clear(); } } catch (e) {}
  leitor = null;
  $('vLeitor').classList.add('hidden'); $('vLeitor').classList.remove('flex');
  if (resolver) { resolver(typeof chave === 'string' ? chave : null); return; }
  if (modoEntrega) { modoEntrega = null; rota(true); return; }
  if (lidas.length) toast(`${lidas.length} ${lidas.length === 1 ? 'nota adicionada' : 'notas adicionadas'} à sua rota.`);
  location.hash = 'entregas';
}
$('fecharLeitor').addEventListener('click', () => fecharLeitor());
$('formChave').addEventListener('submit', async ev => { ev.preventDefault(); const v = $('chaveManual').value; if (await (leituraOrdem ? lerParaOrdem(v) : modoEntrega ? conferirNota(v, true) : somarNota(v))) $('chaveManual').value = ''; });

document.addEventListener('click', async ev => {
  const b = ev.target.closest?.('#ativarAvisos');
  if (!b) return;
  b.disabled = true;
  b.textContent = 'Ativando…';
  const ok = await avisos.ativar();
  if (!ok) { b.disabled = false; b.textContent = 'Não deu certo. Tentar de novo'; return; }
  rota(true);
});
