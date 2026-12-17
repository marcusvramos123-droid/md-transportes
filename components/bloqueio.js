// Bloqueio do app com a autenticação nativa do aparelho: Face ID / digital e,
// como reserva, a senha, PIN ou padrão do próprio celular. O app não tem PIN próprio.
//
// Como funciona (o app é PWA, então isto usa WebAuthn, a API do navegador que chama
// o mesmo Face ID / BiometricPrompt dos apps nativos):
// - Ativar: o celular pede a verificação uma vez e cria uma credencial só deste aparelho.
//   Se isso der certo, a preferência fica salva. Guardamos apenas o id da credencial.
// - Abrir ou voltar ao app depois de 5 minutos: o celular pede a verificação de novo.
//   `userVerification: 'required'` aceita biometria OU a senha/PIN/padrão do aparelho:
//   no iPhone, se o Face ID falhar, o próprio iOS oferece "Digitar código"; no Android, o
//   próprio sistema oferece "Usar PIN/padrão".
// - Cancelou o pedido: a tela mostra só o botão "Desbloquear", que chama o pedido nativo de novo.
// - O app nunca vê o rosto, o dedo nem a senha do celular: só recebe "deu certo" ou "não deu".
// - É uma trava do aparelho. Não substitui a senha da conta no servidor.

const PREFIXO = 'md_bloqueio_';
const RELOCK_MS = 5 * 60 * 1000;

const b64 = bytes => window.btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = texto => Uint8Array.from(window.atob(texto.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texto.length + 3) % 4)), c => c.charCodeAt(0));
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function gravar(uid, dados) {
  try {
    if (dados) localStorage.setItem(PREFIXO + uid, JSON.stringify(dados));
    else localStorage.removeItem(PREFIXO + uid);
  } catch {}
}
function ler(uid) {
  let cfg = null;
  try { cfg = JSON.parse(localStorage.getItem(PREFIXO + uid) || 'null'); } catch {}
  // A versão anterior guardava um PIN do app. Com credencial do aparelho, o PIN antigo é apagado e
  // só a autenticação nativa continua; sem credencial, o bloqueio antigo deixa de valer.
  if (cfg && (cfg.pinHash || cfg.sal || cfg.erros !== undefined)) {
    cfg = cfg.credId ? { v: 2, credId: cfg.credId } : null;
    gravar(uid, cfg);
  }
  return cfg?.credId ? cfg : null;
}

export async function autenticacaoDoAparelhoDisponivel() {
  try {
    return !!(window.isSecureContext && window.PublicKeyCredential &&
      await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}

// Bit "usuário verificado" (rosto, dedo ou senha do aparelho) nos dados do autenticador.
const verificado = dadosDoAutenticador => (new Uint8Array(dadosDoAutenticador)[32] & 0x04) === 0x04;

async function cadastrar(uid, nome) {
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid)));
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: aleatorio(32),
    rp: { name: 'MD Transportes' },
    user: { id, name: nome || 'MD Transportes', displayName: nome || 'MD Transportes' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    // platform: o sensor do próprio celular. required: biometria ou senha/PIN/padrão do aparelho.
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    attestation: 'none',
    timeout: 60000
  } });
  if (!cred) return null;
  // Navegadores mais novos expõem os dados do autenticador no cadastro: confere a verificação ali também.
  const dados = cred.response.getAuthenticatorData?.();
  if (dados && !verificado(dados)) return null;
  return b64(cred.rawId);
}

async function verificar(credId) {
  const r = await navigator.credentials.get({ publicKey: {
    challenge: aleatorio(32),
    allowCredentials: [{ type: 'public-key', id: deB64(credId), transports: ['internal'] }],
    userVerification: 'required',
    timeout: 60000
  } });
  return !!r && b64(r.rawId) === credId && verificado(r.response.authenticatorData);
}

function camada(html) {
  const o = document.createElement('div');
  o.className = 'fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/95 p-6 text-white';
  o.setAttribute('role', 'dialog');
  o.setAttribute('aria-modal', 'true');
  o.innerHTML = `<div class="w-full max-w-sm rounded-3xl bg-white p-6 text-slate-900 shadow-xl">${html}</div>`;
  document.body.appendChild(o);
  return o;
}

/**
 * @param {object} op
 * @param {() => string|null} op.uid   UID da sessão atual
 * @param {() => string} op.nome       Nome para exibir
 * @param {() => void} op.sair         Encerra a sessão
 */
export function criarBloqueio({ uid, nome, sair }) {
  let aberto = null, escondidoEm = 0, liberadoPara = null, confiar = false, pedindo = false;

  function travar() {
    const u = uid();
    const cfg = u && ler(u);
    if (!cfg || aberto) return;
    liberadoPara = null;
    aberto = camada(`
      <p class="text-center text-4xl" aria-hidden="true">🔒</p>
      <h2 class="mt-2 text-center font-display text-xl font-bold">App bloqueado</h2>
      <p class="mt-1 text-center text-sm text-slate-600">Olá, ${esc(String(nome() || '').split(' ')[0])}. Use o Face ID, a digital ou a senha do celular.</p>
      <button id="blqDesbloquear" class="md-button mt-5 w-full">Desbloquear</button>
      <p id="blqMsg" class="mt-2 min-h-[1.25rem] text-center text-sm font-semibold text-slate-600" role="status"></p>
      <button id="blqSair" class="min-h-[40px] w-full text-xs font-semibold text-slate-400">Entrar com usuário e senha</button>`);
    const msg = t => { if (aberto) aberto.querySelector('#blqMsg').textContent = t; };
    const pedir = async () => {
      if (pedindo || !aberto) return;
      pedindo = true;
      msg('');
      try {
        if (await verificar(cfg.credId)) { liberadoPara = u; aberto?.remove(); aberto = null; return; }
        msg('Não foi possível confirmar. Toque em Desbloquear.');
      } catch {
        msg('Toque em Desbloquear para tentar de novo.');
      } finally { pedindo = false; }
    };
    aberto.querySelector('#blqDesbloquear').addEventListener('click', pedir);
    // Saída de emergência: se a credencial sumir do aparelho (troca de celular, limpeza de dados),
    // a pessoa entra de novo com usuário e senha e o bloqueio deste aparelho é desligado.
    aberto.querySelector('#blqSair').addEventListener('click', () => { gravar(u, null); aberto?.remove(); aberto = null; sair(); });
    setTimeout(pedir, 300);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') escondidoEm = Date.now();
    else if (escondidoEm && Date.now() - escondidoEm > RELOCK_MS) travar();
  });

  async function configurar() {
    const u = uid();
    if (!u) return;
    const cfg = ler(u);
    const disponivel = await autenticacaoDoAparelhoDisponivel();
    const o = camada(cfg ? `
        <h2 class="font-display text-xl font-bold">Bloqueio do app</h2>
        <p class="mt-1 text-sm text-slate-600">Ativado neste aparelho. O app pede o Face ID, a digital ou a senha do celular ao abrir.</p>
        <button id="cfgDesligar" class="mt-5 min-h-[48px] w-full rounded-xl bg-red-50 font-bold text-red-700">Desativar bloqueio</button>
        <button id="cfgFechar" class="mt-2 min-h-[44px] w-full font-semibold text-slate-500">Fechar</button>` : `
        <h2 class="font-display text-xl font-bold">Proteger o app</h2>
        <p class="mt-1 text-sm text-slate-600">${disponivel
          ? 'O app vai pedir o Face ID ou a digital ao abrir. Se não funcionar, o próprio celular oferece a senha dele.'
          : 'Este aparelho não oferece Face ID, digital ou senha de tela para o app. Ative o bloqueio de tela nas configurações do celular e tente de novo.'}</p>
        ${disponivel ? '<button id="cfgAtivar" class="md-button mt-5 w-full">Ativar bloqueio</button>' : ''}
        <p id="cfgMsg" class="mt-2 min-h-[1.25rem] text-sm font-semibold text-red-600" role="status"></p>
        <button id="cfgFechar" class="mt-1 min-h-[44px] w-full font-semibold text-slate-500">${disponivel ? 'Agora não' : 'Fechar'}</button>`);
    const fechar = () => o.remove();
    o.querySelector('#cfgFechar').addEventListener('click', fechar);
    o.querySelector('#cfgDesligar')?.addEventListener('click', () => { gravar(u, null); fechar(); });
    o.querySelector('#cfgAtivar')?.addEventListener('click', async ev => {
      const botao = ev.currentTarget, msg = t => { o.querySelector('#cfgMsg').textContent = t; };
      botao.disabled = true;
      msg('');
      try {
        const credId = await cadastrar(u, nome());
        if (!credId) throw new Error('sem credencial');
        gravar(u, { v: 2, credId });
        liberadoPara = u;
        fechar();
      } catch {
        msg('O bloqueio não foi ativado. Toque em Ativar bloqueio para tentar de novo.');
        botao.disabled = false;
      }
    });
  }

  return {
    aoEntrar() {
      const u = uid();
      if (!u) return;
      if (confiar) { confiar = false; liberadoPara = u; return; }
      if (liberadoPara !== u) travar();
    },
    /** Quem acabou de digitar usuário e senha não precisa desbloquear logo em seguida. */
    confiarProximoLogin() { confiar = true; },
    aoSair() { liberadoPara = null; confiar = false; aberto?.remove(); aberto = null; },
    configurar,
    ativo: () => !!(uid() && ler(uid()))
  };
}
