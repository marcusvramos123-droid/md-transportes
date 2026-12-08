const state = globalThis.mdFixture;
const quoteId = 'AbCdEf1234567890AbCd';
const stamp = new Date('2026-12-07T15:00:00Z');
export const serverTimestamp = () => ({ toDate: () => stamp, toMillis: () => +stamp });
const record = (id, data) => ({ id, exists: () => !!data, data: () => data, metadata: { fromCache: false } });
const quote = { nome: 'Cliente sintético', contato: '92900000000', servico: 'Coleta e Entrega', status: 'nova',
  protocolo: 'MD-90ABCD', descricao: 'Carga sintética', createdAt: serverTimestamp(), fonte: 'site' };
const team = { nome: 'Pessoa Sintética', ativo: state.access !== 'blocked', funcao: 'Motorista', usuario: 'fixture' };
const auth = { currentUser: null };
const listeners = new Set();
export const initializeApp = (options, name) => ({ options, name });
export const initializeAppCheck = () => ({});
export class ReCaptchaEnterpriseProvider {}
export const getToken = async () => ({ token: 'atestado-fixture' });
export const getFirestore = app => ({ app });
export const getAuth = () => auth;
export function onIdTokenChanged(_auth, listener) {
  listeners.add(listener);
  queueMicrotask(() => listener(auth.currentUser));
  return () => listeners.delete(listener);
}
function emit(user) {
  auth.currentUser = user;
  for (const listener of listeners) listener(user);
}
export async function signInWithEmailAndPassword(_auth, email, password) {
  state.signIns.push(email);
  if (password !== 'senha-fixture') throw new Error('fixture');
  emit({
    uid: 'fixture-uid', email,
    getIdToken: async () => 'sessao-fixture',
    getIdTokenResult: async () => ({ claims: { mdAdmin: state.access === 'admin', email_verified: state.access === 'admin' } })
  });
}
export const signOut = async () => emit(null);
export const sendPasswordResetEmail = async () => {};
export const collection = (_db, path) => ({ path });
export const doc = (db, ...segments) => segments.length ? { path: segments.join('/') } : { path: db.path + '/' + quoteId, id: quoteId };
export const query = (ref, ...filters) => ({ ...ref, filters });
export const where = (...args) => args;
export const orderBy = (...args) => args;
export const limit = (...args) => args;
export async function getDoc(ref) {
  if (ref.path === `cotacoes/${quoteId}`) return record(quoteId, { ...quote, status: state.proposta || quote.status });
  if (ref.path.startsWith('ordens/')) return record(quoteId, state.ordem);
  if (ref.path.startsWith('equipe/')) return record('fixture-uid', team);
  return record('site', null);
}
function records(ref) {
  if (ref.path === 'cotacoes') return { docs: [record(quoteId, { ...quote, status: state.proposta || quote.status })] };
  if (ref.path === 'ordens') return { docs: state.ordem ? [record(quoteId, state.ordem)] : [] };
  if (ref.path === 'equipe') return { docs: [record('fixture-uid', team)] };
  if (ref.path === 'entregas' && ref.filters?.some(f => f[0] === 'ordemId')) {
    return { docs: (state.notas || []).map(n => record(n.chave, n)) };
  }
  return { docs: [] };
}
export const getDocs = async ref => records(ref);
export function onSnapshot(ref, ...callbacks) {
  const next = callbacks.find(cb => typeof cb === 'function');
  queueMicrotask(async () => next((/^equipe\/[^/]+$/.test(ref.path) || /^ordens\/[^/]+$/.test(ref.path)) ? await getDoc(ref) : records(ref)));
  return () => {};
}
export async function setDoc(ref, data) {
  if (state.denyWrite) throw new Error('fixture write denied');
  state.writes.push({ path: ref.path, data });
}
export const updateDoc = setDoc;
export async function deleteDoc(ref) { state.writes.push({ path: ref.path, deleted: true }); }

export const connectAuthEmulator = () => {};
export const connectFirestoreEmulator = () => {};
