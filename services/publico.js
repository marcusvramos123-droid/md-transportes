import { iniciarFirebase, firebaseConfigurado } from './firebase.js';
import { canalCotacao } from './cotacoes.js';
import { repositorioConfiguracao } from './configuracao.js';

export async function iniciarPaginaPublica(fonte, aplicarConfig) {
  if (!firebaseConfigurado()) return;
  try {
    const cliente = await iniciarFirebase();
    const { novoProtocolo, salvarCotacao } = canalCotacao(cliente, fonte);
    window.MD_novoProtocolo = novoProtocolo;
    window.MD_salvarCotacao = salvarCotacao;
    const config = await repositorioConfiguracao(cliente).ler();
    if (config) aplicarConfig(config);
  } catch (erro) {
    console.warn('Firebase indisponível — o atendimento segue pelo WhatsApp.', erro);
  }
}
