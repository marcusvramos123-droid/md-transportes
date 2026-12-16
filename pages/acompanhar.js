import { firebaseConfig, importarFirebase, protegerApp, tokenAppCheck } from '../firebase-config.js';
import { linkAcompanhamento } from '../services/acompanhamento.js';
import { STATUS_COTACAO } from '../operacao.js';
import { porId } from '../utils/dom.js';

const entrada = /^#(MD-[A-Z0-9]{6})\/([a-f0-9]{64})$/.exec(location.hash);
if (location.hash || location.search) history.replaceState(null, '', location.pathname);
const aviso = porId('avisoRastreio'), pedido = porId('pedidoRastreio');
const progresso = porId('progressoRastreio'), lista = porId('linhaRastreio');
const recarregar = porId('recarregarRastreio'), copiar = porId('copiarRastreio');
const etiquetas = {
  ...STATUS_COTACAO, orcamento_aprovado: 'Orçamento aprovado', nova: 'Cotação recebida', triagem: 'Ordem programada',
  aprovacao: 'Ordem programada', liberada: 'Serviço atribuído', em_execucao: 'Serviço em andamento', concluida: 'Serviço concluído'
};
function informar(texto, estado) {
  aviso.textContent = texto;
  aviso.dataset.estado = estado;
}

if (!entrada) informar('Abra o link privado que você recebeu com a cotação.', 'pendente');
else {
  const [, protocolo, token] = entrada;
  recarregar.classList.remove('hidden');
  let inicializacao;
  async function consultar() {
    recarregar.disabled = true;
    informar('Carregando acompanhamento…', 'carregando');
    for (const elemento of [pedido, lista, progresso, copiar]) elemento.classList.add('hidden');
    try {
      inicializacao ??= importarFirebase('app').then(({ initializeApp }) => protegerApp(initializeApp(firebaseConfig)));
      await inicializacao;
      const r = await fetch('/api/acompanhar', {
        method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'content-type': 'application/json', 'x-firebase-appcheck': await tokenAppCheck() },
        body: JSON.stringify({ protocolo, token })
      });
      if (r.status === 404) { informar('Acompanhamento não encontrado. Confira o link privado.', 'erro'); return; }
      if (r.status === 429) { informar('Muitas consultas. Aguarde alguns minutos e tente de novo.', 'pendente'); return; }
      if (!r.ok) throw new Error('consulta');
      const dados = await r.json();
      pedido.textContent = `${dados.protocolo} · ${dados.servico}`;
      const atual = dados.etapas.findLastIndex(etapa => etapa.status === dados.status);
      lista.replaceChildren(...dados.etapas.map((etapa, indice) => {
        const li = document.createElement('li');
        const data = etapa.data ? ' · ' + new Date(etapa.data).toLocaleString('pt-BR', { timeZone: 'America/Manaus' }) : '';
        li.className = 'text-sm';
        if (indice === atual) li.setAttribute('aria-current', 'step');
        li.textContent = (etiquetas[etapa.status] || 'Atualização') + data;
        return li;
      }));
      if (dados.progresso) {
        const { entregues, total } = dados.progresso;
        porId('progressoRastreioTexto').textContent = `${entregues} de ${total} entregas concluídas`;
        const barra = progresso.querySelector('progress');
        barra.max = total;
        barra.value = entregues;
        progresso.classList.remove('hidden');
      }
      for (const elemento of [pedido, lista, copiar]) elemento.classList.remove('hidden');
      informar(etiquetas[dados.status] || 'Acompanhamento atualizado', dados.status === 'concluida' ? 'confirmado' : 'atualizado');
    } catch {
      informar('Não foi possível carregar. Tente novamente.', 'erro');
      inicializacao = null;
    } finally {
      recarregar.disabled = false;
    }
  }
  copiar.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(new URL(linkAcompanhamento(protocolo, token), location.href).href);
      informar('Link privado copiado.', 'confirmado');
    } catch { informar('Não foi possível copiar. Reabra o link original para compartilhá-lo.', 'erro'); }
  });
  recarregar.addEventListener('click', consultar);
  void consultar();
}
