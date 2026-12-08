const nomeBanco = 'md-operacao-v1';
const limite = 25;
const duracaoReserva = 45000;
const maxTentativas = 6;
let abertura;

function banco() {
  if (!abertura) abertura = new Promise((resolve, reject) => {
    const req = indexedDB.open(nomeBanco, 1);
    req.onupgradeneeded = () => {
      const fila = req.result.createObjectStore('fila', { keyPath: 'id' });
      fila.createIndex('uid', 'uid');
      req.result.createObjectStore('chaves');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(e => { abertura = null; throw e; });
  return abertura;
}

async function transacao(nome, modo, passos) {
  const db = await banco();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(nome, modo);
    let valor;
    tx.oncomplete = () => resolve(valor);
    tx.onabort = () => reject(tx.error || new Error('fila-abortada'));
    passos(tx.objectStore(nome), v => { valor = v; });
  });
}

const todos = uid => transacao('fila', 'readonly', (store, done) => {
  const req = store.index('uid').getAll(uid);
  req.onsuccess = () => done(req.result);
});

async function chaveDoUsuario(uid) {
  const anterior = await transacao('chaves', 'readonly', (store, done) => {
    const req = store.get(uid);
    req.onsuccess = () => done(req.result);
  });
  if (anterior) return anterior;
  const candidata = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return transacao('chaves', 'readwrite', (store, done) => {
    const req = store.get(uid);
    req.onsuccess = () => {
      if (!req.result) store.put(candidata, uid);
      done(req.result || candidata);
    };
  });
}

const uidAtivo = user => user?.uid;
async function chaveLocal(uid, dados) {
  const bytes = new TextEncoder().encode(JSON.stringify([uid, dados.id, dados.chave]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
const texto = new TextEncoder();

async function adicionar(uid, dados, clock) {
  const chave = await chaveDoUsuario(uid);
  const id = await chaveLocal(uid, dados);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifra = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: texto.encode(id) },
    chave, texto.encode(JSON.stringify(dados)));
  return transacao('fila', 'readwrite', (store, done) => {
    const req = store.index('uid').getAll(uid);
    req.onsuccess = () => {
      const existente = req.result.find(d => d.id === id);
      if (existente) { done(existente); return; }
      const abertas = req.result.filter(d => d.estado !== 'confirmado');
      if (abertas.length >= limite) { done(null); return; }
      const registro = {
        id, uid, ordem: dados.id, estado: 'pendente', tentativas: 0,
        criadoEm: clock(), proxima: clock(), iv, cifra
      };
      for (const d of req.result.filter(d => d.estado === 'confirmado').sort((a, b) => b.criadoEm - a.criadoEm).slice(24)) {
        store.delete(d.id);
      }
      store.add(registro);
      done(registro);
    };
  });
}

function reservar(uid, clock) {
  return transacao('fila', 'readwrite', (store, done) => {
    const req = store.index('uid').getAll(uid);
    req.onsuccess = () => {
      const now = clock();
      const item = req.result.sort((a, b) => a.criadoEm - b.criadoEm).find(d =>
        d.estado === 'pendente' && d.proxima <= now ||
        d.estado === 'sincronizando' && d.reservaAte <= now);
      if (!item) return;
      // Uma aba que fechou durante o envio deixa uma reserva que pode ser recuperada.
      item.estado = 'sincronizando';
      item.reserva = crypto.randomUUID();
      item.reservaAte = now + duracaoReserva;
      store.put(item);
      done(item);
    };
  });
}

function finalizar(item, patch) {
  return transacao('fila', 'readwrite', (store, done) => {
    const req = store.get(item.id);
    req.onsuccess = () => {
      const atual = req.result;
      if (!atual || atual.reserva !== item.reserva) { done(atual); return; }
      const novo = { ...atual, ...patch };
      delete novo.reserva;
      delete novo.reservaAte;
      if (novo.estado === 'confirmado') { delete novo.cifra; delete novo.iv; }
      store.put(novo);
      done(novo);
    };
  });
}

async function decifrar(item) {
  const chave = await chaveDoUsuario(item.uid);
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: item.iv, additionalData: texto.encode(item.id) }, chave, item.cifra);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function criarFilaEntregas({ usuario, enviar, mudou = () => {}, clock = Date.now, online = () => navigator.onLine }) {
  let rodando;
  async function drenar() {
    const uid = uidAtivo(usuario());
    if (!uid || !online()) return;
    while (online() && uidAtivo(usuario()) === uid) {
      const item = await reservar(uid, clock);
      if (!item) break;
      mudou();
      let proximo;
      try {
        const dados = await decifrar(item).catch(() => { throw Object.assign(new Error('evidencia-local'), { status: 400 }); });
        if (uidAtivo(usuario()) !== uid) {
          await finalizar(item, { estado: 'pendente', proxima: clock() });
          break;
        }
        await enviar(dados, uid);
        proximo = { estado: 'confirmado', erro: null, confirmadaEm: clock() };
      } catch (e) {
        const tentativas = item.tentativas + 1;
        const transitorio = !e.status || e.status === 408 || e.status === 429 || e.status >= 500;
        proximo = transitorio && tentativas < maxTentativas
          ? { estado: 'pendente', proxima: clock() + 2000 * 2 ** (tentativas - 1), tentativas }
          : { estado: 'erro', erro: e.message || 'sincronizacao', tentativas };
      }
      await finalizar(item, proximo);
      mudou();
      if (proximo.estado === 'pendente') break;
    }
  }
  return {
    async enfileirar(dados) {
      const uid = uidAtivo(usuario());
      if (!uid || dados.acao !== 'entregar') throw new Error('sessao-fila');
      const item = await adicionar(uid, dados, clock);
      if (!item) throw new Error('limite-fila');
      mudou();
      return item.id;
    },
    async estado(id) {
      const uid = uidAtivo(usuario());
      if (!uid) return null;
      return (await todos(uid)).find(d => d.id === id)?.estado;
    },
    async listar() {
      const uid = uidAtivo(usuario());
      if (!uid) return [];
      return (await todos(uid)).map(({ id, estado, ordem, tentativas, erro }) => ({ id, estado, ordem, tentativas, erro }));
    },
    sincronizar() {
      rodando ??= drenar().finally(() => { rodando = null; });
      return rodando;
    },
    async descartar(id) {
      const uid = uidAtivo(usuario());
      if (!uid) return;
      await transacao('fila', 'readwrite', store => {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result?.uid === uid && req.result.estado !== 'sincronizando') store.delete(id);
        };
      });
      mudou();
    }
  };
}
