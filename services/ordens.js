import { apiAdministrativa } from '../operacao.js';

export const SITUACOES_ORDEM = {
  pendente: 'Pendente', atribuida: 'Atribuída', em_execucao: 'Em execução',
  concluida: 'Concluída', cancelada: 'Cancelada'
};

export function repositorioOrdens({ db, firestore, auth }) {
  const { collection, doc, query, where, orderBy, limit, getDoc, getDocs, onSnapshot } = firestore;
  const mapear = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return {
    avisos(uid, receber, falhar) {
      const origem = collection(db, 'avisosEquipe', uid, 'ordens');
      return onSnapshot(query(origem, orderBy('criadoEm', 'desc'), limit(8)), snap => receber(mapear(snap)), falhar);
    },
    observar(uid, estado, maximo, receber, falhar) {
      const ordens = collection(db, 'ordens');
      const filtros = uid ? [where('responsavelUid', '==', uid)] : [
        ...(estado ? [where('status', '==', estado)] : []), orderBy('atualizadaEm', 'desc'), limit(maximo)
      ];
      const filtro = query(ordens, ...filtros);
      return onSnapshot(filtro, snap => receber(mapear(snap)), falhar);
    },
    observarAcesso(id, receber, falhar) {
      return onSnapshot(doc(db, 'ordens', id), receber, falhar);
    },
    async ler(id) {
      const ordem = await getDoc(doc(db, 'ordens', id));
      return ordem.exists() ? { id: ordem.id, ...ordem.data() } : null;
    },
    async cotacao(id) {
      const cotacao = await getDoc(doc(db, 'cotacoes', id));
      return cotacao.exists() ? cotacao.data() : null;
    },
    // Ordens ainda abertas de um funcionário (para a distribuição automática).
    async abertasDe(uid) {
      const snap = await getDocs(query(collection(db, 'ordens'), where('responsavelUid', '==', uid)));
      return snap.docs.filter(d => !['concluida', 'cancelada'].includes(d.data().status)).length;
    },
    async equipe() {
      return mapear(await getDocs(query(collection(db, 'equipe'), where('ativo', '==', true))));
    },
    async notas(id, uid) {
      const filtros = [where('ordemId', '==', id)];
      if (uid) filtros.push(where('uid', '==', uid));
      return mapear(await getDocs(query(collection(db, 'entregas'), ...filtros)));
    },
    async historico(id, maximo) {
      return mapear(await getDocs(query(collection(db, 'ordens', id, 'eventos'), orderBy('rev', 'desc'), limit(maximo))));
    },
    async executar(dados, uidEsperado) {
      const user = auth.currentUser;
      if (uidEsperado && user?.uid !== uidEsperado) throw Object.assign(new Error('sessao-fila'), { status: 401 });
      const resposta = await apiAdministrativa(user, '/api/ordens', 'POST', dados);
      const retorno = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw Object.assign(new Error(retorno.erro || 'indisponivel'), { status: resposta.status });
      if (retorno.ok !== true) throw new Error('resposta-invalida');
      return retorno;
    }
  };
}
