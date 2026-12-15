// Bloqueio do app com biometria (Face ID / impressão digital) e PIN de reserva.
//
// Como funciona:
// - A pessoa continua entrando com usuário e senha uma vez. Depois, se ativar o bloqueio,
//   o app pede Face ID / digital (ou o PIN) toda vez que abre ou volta depois de alguns minutos.
// - A biometria usa o WebAuthn do navegador com o autenticador do próprio aparelho
//   ("platform authenticator"). Quem lê o rosto ou o dedo é o sistema do celular:
//   o app nunca vê nem guarda a biometria, só recebe "deu certo" ou "não deu".
// - O PIN fica só no aparelho, como hash PBKDF2 com sal. Cinco erros seguidos encerram a sessão
//   e apagam o bloqueio deste aparelho; aí é preciso entrar de novo com usuário e senha.
// - É uma trava local do aparelho. Não substitui a senha no servidor.

const PREFIXO = 'md_bloqueio_';
const MAX_ERROS = 5;
const RELOCK_MS = 5 * 60 * 1000;
const ITERACOES = 150000;

const b64 = bytes => window.btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = texto => Uint8Array.from(window.atob(texto.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texto.length + 3) % 4)), c => c.charCodeAt(0));
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function ler(uid) {
  try { return JSON.parse(localStorage.getItem(PREFIXO + uid) || 'null'); } catch { return null; }
}
function gravar(uid, dados) {
  try {
    if (dados) localStorage.setItem(PREFIXO + uid, JSON.stringify(dados));
    else localStorage.removeItem(PREFIXO + uid);
  } catch {}
}

async function hashPin(pin, sal) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACOES }, chave, 256);
  return b64(bits);
}
function iguais(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function biometriaDisponivel() {
  try {
    return !!(window.isSecureContext && window.PublicKeyCredential &&
      await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}

async function cadastrarBiometria(uid, nome) {
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid)));
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: aleatorio(32),
    rp: { name: 'MD Transportes' },
    user: { id, name: nome || 'Equipe MD', displayName: nome || 'Equipe MD' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    attestation: 'none',
    timeout: 60000
  } });
  return cred ? b64(cred.rawId) : null;
}

async function conferirBiometria(credId) {
  const r = await navigator.credentials.get({ publicKey: {
    challenge: aleatorio(32),
    allowCredentials: [{ type: 'public-key', id: deB64(credId), transports: ['internal'] }],
    userVerification: 'required',
    timeout: 60000
  } });
  // Só aceita a credencial que este aparelho cadastrou, com verificação do usuário (rosto/dedo/senha do aparelho).
  if (!r || b64(r.rawId) !== credId) return false;
  const flags = new Uint8Array(r.response.authenticatorData)[32];
  return (flags & 0x04) === 0x04;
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

const campoPin = (id, rotulo) => `<label for="${id}" class="mb-1 mt-3 block text-sm font-semibold">${rotulo}</label>
  <input id="${id}" class="field text-center text-2xl tracking-[0.5em]" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" minlength="4" maxlength="6">`;

/**
 * Instala o bloqueio num app.
 * @param {object} op
 * @param {() => string|null} op.uid      UID da sessão atual (ou null se ninguém logado)
 * @param {() => string} op.nome          Nome para exibir
 * @param {() => void} op.sair            Encerra a sessão (usado depois de 5 PINs errados)
 */
export function criarBloqueio({ uid, nome, sair }) {
  let aberto = null, escondidoEm = 0, liberadoPara = null, confiar = false;

  function travar() {
    const u = uid();
    const cfg = u && ler(u);
    if (!cfg || aberto) return;
    liberadoPara = null;
    aberto = camada(`
      <p class="text-center text-4xl" aria-hidden="true">🔒</p>
      <h2 class="mt-2 text-center font-display text-xl font-bold">App bloqueado</h2>
      <p class="mt-1 text-center text-sm text-slate-600">Olá, ${esc(String(nome() || '').split(' ')[0])}. Confirme que é você.</p>
      ${cfg.credId ? '<button id="blqBio" class="md-button mt-5 w-full">Usar Face ID / digital</button>' : ''}
      <form id="blqForm" class="mt-2">${campoPin('blqPin', cfg.credId ? 'Ou digite seu PIN' : 'Digite seu PIN')}
        <button class="mt-3 min-h-[48px] w-full rounded-xl bg-slate-100 font-bold">Entrar com PIN</button></form>
      <p id="blqMsg" class="mt-2 min-h-[1.25rem] text-center text-sm font-semibold text-red-600" role="status"></p>
      <button id="blqSair" class="mt-1 min-h-[40px] w-full text-sm font-semibold text-slate-500">Sair e entrar com usuário e senha</button>`);
    const msg = t => { aberto.querySelector('#blqMsg').textContent = t; };
    const liberar = () => {
      const atual = ler(u);
      if (atual) gravar(u, { ...atual, erros: 0 });
      liberadoPara = u;
      aberto?.remove(); aberto = null;
    };
    const bio = async () => {
      try { if (await conferirBiometria(cfg.credId)) return liberar(); msg('Não deu certo. Tente de novo ou use o PIN.'); }
      catch { msg('Biometria cancelada ou indisponível. Use o PIN.'); }
    };
    aberto.querySelector('#blqBio')?.addEventListener('click', bio);
    aberto.querySelector('#blqSair').addEventListener('click', () => { gravar(u, null); aberto?.remove(); aberto = null; sair(); });
    aberto.querySelector('#blqForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const pin = aberto.querySelector('#blqPin').value;
      const atual = ler(u);
      if (!atual) return liberar();
      if (iguais(await hashPin(pin, deB64(atual.sal)), atual.pinHash)) return liberar();
      const erros = (atual.erros || 0) + 1;
      if (erros >= MAX_ERROS) {
        gravar(u, null); aberto?.remove(); aberto = null; sair();
        return;
      }
      gravar(u, { ...atual, erros });
      aberto.querySelector('#blqPin').value = '';
      msg(`PIN errado. ${MAX_ERROS - erros} ${MAX_ERROS - erros === 1 ? 'tentativa' : 'tentativas'} antes de sair.`);
    });
    if (cfg.credId) setTimeout(bio, 300);
    else setTimeout(() => aberto?.querySelector('#blqPin')?.focus(), 100);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') escondidoEm = Date.now();
    else if (escondidoEm && Date.now() - escondidoEm > RELOCK_MS) travar();
  });

  async function configurar() {
    const u = uid();
    if (!u) return;
    const cfg = ler(u);
    const temBio = await biometriaDisponivel();
    const o = camada(cfg ? `
        <h2 class="font-display text-xl font-bold">Bloqueio do app</h2>
        <p class="mt-1 text-sm text-slate-600">Ativado neste aparelho${cfg.credId ? ' com Face ID / digital e PIN' : ' com PIN'}.</p>
        <button id="cfgDesligar" class="mt-5 min-h-[48px] w-full rounded-xl bg-red-50 font-bold text-red-700">Desativar bloqueio</button>
        <button id="cfgFechar" class="mt-2 min-h-[44px] w-full font-semibold text-slate-500">Fechar</button>` : `
        <h2 class="font-display text-xl font-bold">Proteger o app</h2>
        <p class="mt-1 text-sm text-slate-600">${temBio ? 'Use Face ID ou a digital para abrir o app. O PIN serve quando a biometria não funcionar.' : 'Este aparelho não oferece Face ID/digital para o app. Você pode proteger com um PIN.'}</p>
        <form id="cfgForm">${campoPin('cfgPin', 'Crie um PIN (4 a 6 números)')}${campoPin('cfgPin2', 'Repita o PIN')}
          <button class="md-button mt-4 w-full">${temBio ? 'Ativar Face ID / digital' : 'Ativar PIN'}</button></form>
        <p id="cfgMsg" class="mt-2 min-h-[1.25rem] text-sm font-semibold text-red-600" role="status"></p>
        <button id="cfgFechar" class="mt-1 min-h-[44px] w-full font-semibold text-slate-500">Agora não</button>`);
    const fechar = () => o.remove();
    o.querySelector('#cfgFechar').addEventListener('click', fechar);
    o.querySelector('#cfgDesligar')?.addEventListener('click', () => { gravar(u, null); fechar(); });
    o.querySelector('#cfgForm')?.addEventListener('submit', async ev => {
      ev.preventDefault();
      const msg = t => { o.querySelector('#cfgMsg').textContent = t; };
      const pin = o.querySelector('#cfgPin').value, pin2 = o.querySelector('#cfgPin2').value;
      if (!/^\d{4,6}$/.test(pin)) return msg('O PIN precisa ter de 4 a 6 números.');
      if (pin !== pin2) return msg('Os dois PINs não batem.');
      let credId = null;
      if (temBio) {
        try { credId = await cadastrarBiometria(u, nome()); }
        catch { msg('A biometria não foi ativada. O bloqueio vai usar só o PIN.'); }
      }
      const sal = aleatorio(16);
      gravar(u, { v: 1, credId, sal: b64(sal), pinHash: await hashPin(pin, sal), erros: 0 });
      liberadoPara = u;
      setTimeout(fechar, credId || !temBio ? 0 : 1500);
    });
  }

  return {
    /** Chame depois do login: trava se este aparelho tiver o bloqueio ativo e ainda não foi liberado. */
    aoEntrar() {
      const u = uid();
      if (!u) return;
      if (confiar) { confiar = false; liberadoPara = u; return; }
      if (liberadoPara !== u) travar();
    },
    /** Quem acabou de digitar usuário e senha não precisa da biometria logo em seguida. */
    confiarProximoLogin() { confiar = true; },
    /** Chame ao sair: fecha a tela de bloqueio se estiver aberta. */
    aoSair() { liberadoPara = null; confiar = false; aberto?.remove(); aberto = null; },
    configurar,
    ativo: () => !!(uid() && ler(uid()))
  };
}
