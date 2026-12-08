import { SERVICOS_PADRAO } from './catalogo.js';

export const CONFIG_PADRAO = Object.freeze({
  whatsapp: '5500000000000', telefone: '(00) 00000-0000', email: '',
  endereco: 'Endereço sintético', cidade: 'Manaus/AM · CEP 00000-000',
  horario1: 'Seg a Sex: 08h às 18h', horario2: 'Sábados com hora marcada · Domingo fechado'
});

export const CAMPOS_CONFIG = [
  ['whatsapp', 'WhatsApp (só números, com 55)'],
  ['telefone', 'Telefone como aparece'],
  ['email', 'E-mail de contato'],
  ['endereco', 'Endereço'],
  ['cidade', 'Cidade / CEP'],
  ['horario1', 'Horário (linha principal)'],
  ['horario2', 'Horário (linha extra)'],
  ['googlePlay', 'Link na Google Play (quando publicar)'],
  ['appStore', 'Link na App Store (quando publicar)']
];

export function repositorioConfiguracao({ db, firestore }) {
  const ref = firestore.doc(db, 'config', 'site');
  return {
    async ler() {
      const snap = await firestore.getDoc(ref);
      return snap.exists() ? snap.data() : null;
    },
    salvar: dados => firestore.setDoc(ref, dados)
  };
}

export const CONFIG_ADMIN = { ...CONFIG_PADRAO, servicos: SERVICOS_PADRAO };
