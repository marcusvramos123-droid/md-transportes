import { persistirCotacao } from '../firebase-config.js';
import { criarTokenAcompanhamento, hashAcompanhamento } from './acompanhamento.js';
import { protocoloDoId } from '../utils/format.js';

export function canalCotacao({ db, firestore }, fonte) {
  const { collection, doc, serverTimestamp, setDoc } = firestore;
  return {
    novoProtocolo() {
      const ref = doc(collection(db, 'cotacoes'));
      return { ref, codigo: protocoloDoId(ref.id), token: criarTokenAcompanhamento() };
    },
    async salvarCotacao(d, p) {
      const rastreio = p.token ? { rastreioHash: await hashAcompanhamento(p.token) } : {};
      return persistirCotacao(p.ref.id, alerta => setDoc(p.ref, {
        protocolo: p.codigo,
        nome: d.nome.slice(0, 120),
        contato: d.contato.slice(0, 30),
        servico: d.servico,
        origem: d.origem.slice(0, 120),
        destino: d.destino.slice(0, 120),
        descricao: d.descricao.slice(0, 2000),
        ...(fonte === 'app' ? { email: d.email.slice(0, 120), detalhes: d.detalhes } : {}),
        status: 'nova', fonte, createdAt: serverTimestamp(), ...alerta, ...rastreio
      }));
    }
  };
}

export function repositorioCotacoes({ db, firestore }) {
  const { collection, doc, query, orderBy, limit, onSnapshot, updateDoc, deleteDoc, serverTimestamp } = firestore;
  const ref = id => doc(db, 'cotacoes', id);
  return {
    observar(maximo, receber, falhar) {
      return onSnapshot(query(collection(db, 'cotacoes'), orderBy('createdAt', 'desc'), limit(maximo)),
        snap => receber(snap.docs.map(d => ({ id: d.id, ...d.data() }))), falhar);
    },
    atualizar: (id, dados) => updateDoc(ref(id), dados),
    mudarStatus: (id, status) => updateDoc(ref(id), { status, etapaEm: serverTimestamp() }),
    excluir: id => deleteDoc(ref(id))
  };
}
