const dominioEquipe = '@equipe.example.test';

export const usuarioEquipe = usuario => usuario.trim().toLowerCase().replace(/\s+/g, '.');
export const emailDaEquipe = usuario => usuario.includes('@') ? usuario.trim().toLowerCase() : usuarioEquipe(usuario) + dominioEquipe;

export function repositorioEquipe({ db, firestore }) {
  const { collection, doc, query, where, onSnapshot, setDoc, updateDoc, serverTimestamp } = firestore;
  return {
    observarPerfil: (uid, receber, falhar) =>
      onSnapshot(doc(db, 'equipe', uid), { includeMetadataChanges: true }, receber, falhar),
    observarRegistros(colecao, uid, campo, valor, receber, falhar) {
      return onSnapshot(query(collection(db, colecao), where('uid', '==', uid), where(campo, '==', valor)), receber, falhar);
    },
    registrarPonto: dados => setDoc(doc(collection(db, 'ponto')), dados),
    coletarEntrega(nota, uid, nome, dia) {
      return setDoc(doc(db, 'entregas', nota.chave), {
        uid, nome, chave: nota.chave, cnpj: nota.cnpj, numero: nota.numero, serie: nota.serie,
        status: 'rota', dia, coletadaEm: serverTimestamp()
      });
    },
    concluirEntrega: (chave, dados) => updateDoc(doc(db, 'entregas', chave), dados),
    alterarAcesso: (uid, ativo) => updateDoc(doc(db, 'equipe', uid), { ativo })
  };
}
