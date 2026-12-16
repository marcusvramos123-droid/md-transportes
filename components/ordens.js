import { apiAdministrativa } from '../operacao.js';
import { escaparHTML as esc } from '../utils/dom.js';
import { protocoloDoId } from '../utils/format.js';
import { repositorioOrdens, SITUACOES_ORDEM } from '../services/ordens.js';

const classeBotao = 'md-button';
const campo = 'field mt-1 block';
const bloco = 'mt-3 space-y-2 rounded-xl bg-mist p-3';
const estados = Object.entries(SITUACOES_ORDEM);
const titulo = ordem => SITUACOES_ORDEM[ordem.status] || ordem.status;
const hora = ts => ts?.toDate?.()?.toLocaleString('pt-BR', { timeZone: 'America/Manaus' }) || '—';
// "2026-12-20T08:00" → "20/12/2026 · 08:00"
const dataPrazo = v => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(String(v || '')); return m ? `${m[3]}/${m[2]}/${m[1]} · ${m[4]}` : String(v || ''); };
const prazo = ordem => ordem.prazo ? dataPrazo(ordem.prazo) + ' (Manaus)' : '—';
const encerrada = ordem => ['concluida', 'cancelada'].includes(ordem.status);
const erros = {
  'revisao-desatualizada': 'A ordem mudou. Abra novamente para consultar a versão atual.',
  'nota-ja-registrada': 'Esta nota já existe em uma entrega.',
  'nota-fiscal': 'Confira a chave fiscal de 44 dígitos.',
  'ordem-encerrada': 'Esta ordem está encerrada.',
  'responsavel-inativo': 'Selecione um funcionário ativo.',
  'responsavel-ja-atribuido': 'Este funcionário já é o responsável.',
  'cotacao-nao-aprovavel': 'Este pedido não pode virar ordem agora: o orçamento precisa ter sido enviado, e o pedido não pode estar cancelado nem já ter ordem.',
  'ordem-nao-cancelada': 'Só uma ordem cancelada pode ser reaberta.',
  'ordem-com-notas': 'Esta ordem já tem notas fiscais vinculadas e não pode ser reaberta. Crie um pedido novo.',
  'nota-operacional': 'Escreva um resumo antes de confirmar.',
  motivo: 'Escreva o motivo antes de confirmar.',
  'entregas-pendentes': 'Esta ordem é com notas fiscais: ela conclui sozinha quando todas as entregas forem comprovadas.',
  'meta-de-notas-atingida': 'Todas as notas previstas já foram vinculadas.',
  'ordem-nao-atribuida': 'A tarefa ainda não foi atribuída a você.',
  'entrega-indisponivel': 'Esta entrega não está mais disponível. Abra a tarefa de novo.',
  'ordem-fora-de-execucao': 'Inicie a tarefa antes de registrar.',
  'prazo-manaus': 'Informe uma data e hora válidas em Manaus.',
  comprovante: 'Confira o recebedor e as fotos do comprovante.',
  'migracao-em-execucao': 'A migração só pode ser desfeita antes do início da execução.',
  'ordem-ja-configurada': 'Já existe uma ordem com configuração diferente. Consulte a ordem vinculada.',
  tarefa: 'A tarefa deixou de estar disponível para esta conta.'
};
// Distribuição automática: qual função atende cada serviço (pelo nome do serviço na cotação).
// Armazenamento e serviços sem regra ficam para o dono escolher.
const FUNCAO_DO_SERVICO = [
  [/coleta|entrega/i, /motorista de carro leve/i],
  [/viagem|frete|transporte/i, /caminh[aã]o/i],
  [/carga|descarga|m[aã]o de obra/i, /motorista/i]
];
export function funcaoAtende(servico, funcao, veiculo = '') {
  // O veículo que o cliente escolheu manda mais que o tipo de serviço.
  const v = String(veiculo || '');
  if (/truck|toco|carreta|3\/4|caminh/i.test(v)) return /caminh[aã]o/i.test(String(funcao || ''));
  if (/fiorino|van/i.test(v) && /coleta|entrega|viagem|frete/i.test(String(servico || ''))) return /motorista de carro leve/i.test(String(funcao || ''));
  const regra = FUNCAO_DO_SERVICO.find(([s]) => s.test(String(servico || '')));
  return !!regra && regra[1].test(String(funcao || ''));
}
// Prazo = data que o cliente pediu na cotação, no horário que ele pediu (ou 08:00 em Manaus).
export function prazoDaCotacao(cotacao) {
  const d = cotacao?.detalhes || {};
  const hora = ['Horário de preferência', 'Horário desejado'].map(k => String(d[k] || '').trim()).find(h => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)) || '08:00';
  for (const k of ['Data desejada', 'Data de início', 'Data', 'Data de ida', 'Data de entrada']) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(d[k] || '').trim());
    if (m) return `${m[3]}-${m[2]}-${m[1]}T${hora}`;
  }
  return '';
}
const label = (texto, html) => `<label class="block text-sm font-semibold">${texto}${html}</label>`;
const form = (acao, conteudo, enviar, props = '') => `<form data-operacao-ordem="${acao}" ${props} class="${bloco}">
  ${conteudo}<button class="${classeBotao}${['cancelar', 'desvincular'].includes(acao) ? ' md-button--danger-solid' : ''}">${enviar}</button></form>`;
const inputPrazo = valor => label('Prazo em Manaus', `<input class="${campo}" name="prazo" type="datetime-local" value="${esc(valor || '')}" required>`);
const textoLongo = (nome, texto) => label(texto, `<textarea class="${campo}" name="${nome}" rows="2" maxlength="500" required></textarea>`);
const chaveInput = nome => label('Chave fiscal', `<input class="${campo}" name="${nome}" inputmode="numeric" autocomplete="off" pattern="[0-9]{44}" maxlength="44" required>`);
const escanear = nome => `<button type="button" data-scan-ordem="${nome}" class="md-button md-button--secondary">Ler código com câmera</button>`;
const fotoBotao = (nome, txt) => `<button type="button" data-foto-ordem="${nome}" class="md-button md-button--secondary">${txt}</button>`;

export const botaoOrdens = `<button type="button" data-lista-ordens class="${classeBotao}">Ordens de serviço</button>`;
export function botaoOrdem(cotacao) {
  if (!cotacao.ordemId && !['orcamento', 'agendado'].includes(cotacao.status)) return '';
  return `<button type="button" data-abrir-ordem="${esc(cotacao.id)}" ${cotacao.ordemId ? '' : 'data-origem-cotacao'} class="${classeBotao}">${cotacao.ordemId ? 'Ver ordem de serviço' : 'Aprovar e criar ordem'}</button>`;
}

export function instalarOrdens(cliente, { gestor, capturar, localizar, scanner, fila } = {}) {
  const repo = repositorioOrdens(cliente);
  const { auth } = cliente;
  let dialogo, desligarLista, desligarAcesso;

  function limpar() {
    desligarLista?.();
    desligarLista = null;
    desligarAcesso?.();
    desligarAcesso = null;
    const anterior = dialogo;
    dialogo = null;
    if (anterior?.open) anterior.close();
    anterior?.remove();
  }

  function abrir(tituloDialogo) {
    limpar();
    const el = document.createElement('dialog');
    el.className = 'md-dialog';
    el.setAttribute('aria-labelledby', 'tituloDialogoOrdem');
    el.innerHTML = `<div class="flex items-center justify-between gap-3">
      <h2 id="tituloDialogoOrdem" class="font-display text-lg font-bold">${esc(tituloDialogo)}</h2>
      <button type="button" data-fechar-ordem autofocus class="md-button md-button--secondary">Fechar</button></div>
      <p data-aviso-ordem role="status" class="md-feedback mt-2"></p>
      <div data-conteudo-ordem></div>`;
    document.body.appendChild(el);
    dialogo = el;
    el.addEventListener('close', () => { if (!el.open && !el.dataset.suspenso && dialogo === el) limpar(); });
    el.querySelector('[data-fechar-ordem]').onclick = () => limpar();
    el.showModal();
    return {
      el,
      conteudo: el.querySelector('[data-conteudo-ordem]'),
      aviso: texto => { el.querySelector('[data-aviso-ordem]').textContent = texto; }
    };
  }

  function cards(registros, vazio = 'Nenhuma ordem neste estado.') {
    return registros.length ? `<ul class="mt-3 space-y-2">${registros.map(o => `<li class="md-card">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div><p class="font-bold">${esc(o.servico)} · ${esc(protocoloDoId(o.id))}</p>
        <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600"><span class="md-badge" data-estado="${esc(o.status === 'concluida' ? 'confirmado' : o.status)}">${esc(titulo(o))}</span><span>${esc(o.responsavelNome || 'Sem responsável')}</span></p>
        <p class="text-sm text-slate-600">${esc(prazo(o))}${o.modo === 'entregas' ? ` · ${o.entregues}/${o.meta} entregas` : ''}</p></div>
        <button type="button" data-abrir-ordem="${esc(o.id)}" class="${classeBotao}">Abrir ordem</button>
      </div></li>`).join('')}</ul>` : `<p class="md-empty mt-3 text-sm">${vazio}</p>`;
  }
  // Na lista do funcionário: abertas primeiro (atribuída e em execução), por prazo.
  const ordemTarefa = { em_execucao: 0, atribuida: 1, pendente: 2, concluida: 3, cancelada: 4 };
  const ordenarTarefas = lista => [...lista].sort((a, b) => (ordemTarefa[a.status] ?? 5) - (ordemTarefa[b.status] ?? 5) ||
    String(a.prazo || '').localeCompare(String(b.prazo || '')));

  function lista(destino, uid) {
    destino.innerHTML = `<div class="p-3">${label('Filtrar por estado', `<select data-filtro-ordens class="${campo}">${uid ? '<option value="abertas" selected>Abertas</option>' : ''}<option value="">Todos</option>
      ${estados.map(([valor, rotulo]) => `<option value="${valor}">${rotulo}</option>`).join('')}</select>`)}
      <p role="status" data-lista-aviso class="md-feedback mt-2">Carregando ordens…</p><div data-lista-cards></div>
      <button type="button" data-mais-ordens class="hidden mt-3 ${classeBotao}">Mostrar ordens anteriores</button></div>`;
    const filtro = destino.querySelector('[data-filtro-ordens]');
    const resultados = destino.querySelector('[data-lista-cards]');
    const aviso = destino.querySelector('[data-lista-aviso]');
    const mais = destino.querySelector('[data-mais-ordens]');
    let atuais = [], maximo = 50, ciclo = 0, parar;
    function render() {
      resultados.innerHTML = uid
        ? cards(ordenarTarefas(atuais.filter(o => !filtro.value || (filtro.value === 'abertas' ? !encerrada(o) : o.status === filtro.value))),
          filtro.value === 'abertas' ? 'Nenhuma tarefa aberta para você agora.' : 'Nenhuma tarefa neste estado.')
        : cards(atuais);
      mais.classList.toggle('hidden', !!uid || atuais.length < maximo);
    }
    function iniciar() {
      parar?.();
      const consulta = ++ciclo;
      parar = repo.observar(uid, filtro.value, maximo, ordens => {
        if (consulta !== ciclo) return;
        atuais = ordens;
        delete aviso.dataset.estado;
        aviso.textContent = '';
        render();
      }, () => {
        if (consulta !== ciclo) return;
        resultados.replaceChildren();
        mais.classList.add('hidden');
        aviso.dataset.estado = 'erro';
        aviso.textContent = 'Não foi possível consultar as ordens.';
      });
    }
    filtro.addEventListener('change', () => {
      if (uid) { render(); return; }
      maximo = 50;
      aviso.textContent = 'Carregando ordens…';
      resultados.replaceChildren();
      mais.classList.add('hidden');
      iniciar();
    });
    mais.addEventListener('click', () => { maximo += 50; iniciar(); });
    iniciar();
    return () => { ciclo++; parar?.(); };
  }

  function listaGestao() {
    if (!auth.currentUser) return;
    const tela = abrir('Ordens de serviço');
    desligarLista = lista(tela.conteudo, null);
  }

  function formsGestao(o, equipe) {
    if (o.status === 'cancelada' && !o.revertida && !o.coletadas) {
      return `<details class="mt-3"><summary class="cursor-pointer font-semibold">Reabrir pedido</summary>
        <p class="mt-2 text-sm text-slate-600">O pedido volta para "Orçamento enviado" e você pode aprovar uma ordem nova.</p>
        ${form('reabrir', textoLongo('motivo', 'Motivo da reabertura'), 'Reabrir pedido')}</details>`;
    }
    if (encerrada(o)) return '';
    return [
      form('atribuir', label('Funcionário ativo', `<select name="uid" required class="${campo}"><option value="">Selecione</option>
        ${equipe.filter(p => !p.provisionando && p.id !== o.responsavelUid && !/administrativ|escrit[oó]rio/i.test(String(p.funcao || '')))
          .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')).map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('')}</select>`),
      o.responsavelUid ? 'Reatribuir' : 'Atribuir'),
      form('reagendar', inputPrazo(o.prazo) +
        label('Região', `<input class="${campo}" name="regiao" maxlength="45" value="${esc(o.regiao || '')}">`), 'Salvar prazo e região'),
      `<details class="mt-3"><summary class="cursor-pointer font-semibold">Encerrar ordem (serviço já terminou)</summary>
        <p class="mt-2 text-sm text-slate-600">Use quando o serviço foi feito mas a ordem não fechou sozinha (menos notas que o previsto ou o funcionário não concluiu). O pedido passa para Entregue.</p>
        ${form('encerrar', textoLongo('nota', 'Resumo do que foi feito'), 'Encerrar como concluída')}</details>`,
      `<details class="mt-3"><summary class="cursor-pointer font-semibold text-red-700">Cancelar ordem</summary>
        <p class="mt-2 text-sm text-slate-600">O pedido do cliente também fica cancelado. Se foi engano, depois dá para reabrir.</p>
        ${form('cancelar', textoLongo('motivo', 'Motivo do cancelamento'), 'Confirmar cancelamento')}</details>`,
      o.migracao && ['pendente', 'atribuida'].includes(o.status)
        ? `<details class="mt-3"><summary class="cursor-pointer font-semibold">Desfazer vínculo legado</summary>
           ${form('desvincular', textoLongo('motivo', 'Motivo da reversão'), 'Restaurar agendamento anterior')}</details>` : ''
    ].join('');
  }

  function formsEquipe(o, notas) {
    if (o.status === 'atribuida') return form('iniciar', '', 'Iniciar tarefa');
    if (o.status !== 'em_execucao') return '';
    const andamento = form('atualizar', textoLongo('nota', 'Atualização operacional'), 'Salvar atualização');
    if (o.modo === 'servico') return andamento + form('concluir', textoLongo('nota', 'Resumo da execução'), 'Concluir serviço');
    const registrar = o.coletadas < o.meta ? form('coletar', chaveInput('chave') + escanear('chave'), 'Vincular nota fiscal') : '';
    const provas = notas.filter(n => n.status === 'rota').map(n => `<details class="mt-2">
      <summary class="cursor-pointer font-semibold">Comprovar entrega da NF ${esc(n.numero)}</summary>
      ${form('entregar', chaveInput('confirmacao') + escanear('confirmacao') +
        label('Nome do recebedor', `<input name="recebedor" class="${campo}" maxlength="80" required>`) +
        `<div class="flex flex-wrap gap-2">${fotoBotao('foto', 'Foto do canhoto')}${fotoBotao('fotoNota', 'Foto da nota')}</div>`,
        'Registrar entrega', `data-nota="${esc(n.chave)}"`)}
      </details>`).join('');
    return andamento + registrar + provas;
  }

  function botoesPdf(chave = '') {
    return `<div class="mt-2 flex flex-wrap gap-2">
      <button type="button" data-pdf-ordem="ver" data-chave="${esc(chave)}" class="${classeBotao}">Ver ou imprimir PDF</button>
      <button type="button" data-pdf-ordem="baixar" data-chave="${esc(chave)}" class="${classeBotao}">Baixar PDF</button>
    </div>`;
  }

  function resumo(o, notas) {
    return `<div class="${bloco}">
      <p class="font-bold">${esc(o.servico)} · ${esc(titulo(o))}</p>
      <p>Prazo: ${esc(prazo(o))}</p><p>Responsável: ${esc(o.responsavelNome || 'A definir')}</p>
      ${o.origem || o.destino ? `<p>Rota: ${esc(o.origem)} → ${esc(o.destino)}</p>` : ''}
      ${o.descricao ? `<p class="whitespace-pre-wrap">${esc(o.descricao)}</p>` : ''}
      ${o.status === 'concluida' ? botoesPdf() : ''}
      ${o.ultimaNota ? `<p>Última atualização: ${esc(o.ultimaNota)}</p>` : ''}
      ${o.modo === 'entregas' ? `<p>Progresso: ${o.entregues}/${o.meta} entregas</p>
        ${notas.map(n => gestor && n.status === 'entregue'
          ? `<details><summary class="cursor-pointer text-sm">NF ${esc(n.numero)} · comprovante</summary>
             <p class="text-sm">Recebido por ${esc(n.recebedor || '—')}${Number.isFinite(n.lat) ? ` · GPS ${n.lat}, ${n.lng}` : ''}</p>
             ${[n.foto, n.fotoNota].filter(x => typeof x === 'string' && x.startsWith('data:image/jpeg;base64,'))
               .map((x, i) => `<img src="${esc(x)}" alt="${i === 0 ? 'Canhoto da entrega' : 'Foto da nota fiscal'}" class="mt-2 max-h-72 rounded-lg object-contain">`).join('')}${botoesPdf(n.chave)}</details>`
          : `<p class="text-sm">NF ${esc(n.numero)} · ${esc(n.status)}</p>${n.status === 'entregue' ? botoesPdf(n.chave) : ''}`).join('')}` : ''}
      </div>`;
  }

  // O sistema escolhe sozinho: entre os ativos da função do serviço, quem tem menos ordens abertas.
  async function escolherResponsavel(servico, veiculo) {
    try {
      const candidatos = (await repo.equipe()).filter(p => !p.provisionando && funcaoAtende(servico, p.funcao, veiculo));
      if (!candidatos.length) return null;
      const cargas = await Promise.all(candidatos.map(p => repo.abertasDe(p.id).catch(() => Infinity)));
      let melhor = null;
      candidatos.forEach((p, i) => {
        const abertas = cargas[i];
        if (!Number.isFinite(abertas)) return;
        if (!melhor || abertas < melhor.abertas || (abertas === melhor.abertas && String(p.nome).localeCompare(String(melhor.nome), 'pt-BR') < 0)) {
          melhor = { id: p.id, nome: p.nome, funcao: p.funcao, abertas };
        }
      });
      return melhor;
    } catch { return null; }
  }

  async function abrirOrdem(id, origemCotacao) {
    const user = auth.currentUser;
    if (!user) return;
    const tela = abrir(`Ordem · ${protocoloDoId(id)}`);
    const { el, conteudo, aviso } = tela;
    const fotos = new WeakMap();
    const operacoes = new WeakMap();
    let liberada = true;
    const ativa = () => liberada && dialogo === el && auth.currentUser?.uid === user.uid;
    const bloquear = () => {
      liberada = false;
      conteudo.replaceChildren();
      aviso('A tarefa deixou de estar disponível para esta conta.');
    };
    let ordem, limiteHistorico = 30, nomes = new Map();
    const quem = uid => uid === user.uid ? 'você' : (nomes.get(uid) || 'conta ' + String(uid || '').slice(0, 8));

    function renderHistorico(registros) {
      const painel = conteudo.querySelector('[data-historico-ordem]');
      if (!painel) return;
      painel.innerHTML = registros.length ? `<h3 class="mt-4 font-bold">Histórico operacional</h3>
        <ol class="mt-2 space-y-1">${registros.map(e => `<li class="text-sm">${esc(hora(e.criadoEm))} ·
          ${esc(e.tipo)} · por ${esc(quem(e.atorUid))}${e.paraUid ? ' · para ' + esc(quem(e.paraUid)) : ''}
          ${e.prazo ? ' · novo prazo: ' + esc(dataPrazo(e.prazo)) : ''}${e.nota ? ' · ' + esc(e.nota) : ''}</li>`).join('')}</ol>
        ${registros.length === limiteHistorico ? `<button type="button" data-mais-historico class="mt-2 ${classeBotao}">Mostrar eventos anteriores</button>` : ''}` : '';
    }

    async function ler() {
      aviso('Carregando ordem…');
      try {
        ordem = await repo.ler(id);
        if (ordem?.revertida && origemCotacao) ordem = null;
        if (!ativa()) return;
        if (!ordem) {
          if (!gestor) { aviso('Tarefa indisponível.'); return; }
          const proposta = await repo.cotacao(id);
          if (!ativa()) return;
          if (!proposta || !['orcamento', 'agendado'].includes(proposta.status)) { aviso('Cotação indisponível para aprovação.'); return; }
          const auto = await escolherResponsavel(proposta.servico, proposta.detalhes?.['Veículo'] || proposta.detalhes?.['Tipo de veículo']);
          if (!ativa()) return;
          conteudo.innerHTML = form('aprovar', `<p>A aprovação cria uma ordem vinculada a esta cotação.</p>
            <p class="text-sm ${auto ? 'text-emerald-700' : 'text-slate-600'}">${auto
              ? `Vai automaticamente para <b>${esc(auto.nome)}</b> (${esc(auto.funcao)} · ${auto.abertas} ${auto.abertas === 1 ? 'tarefa aberta' : 'tarefas abertas'}).`
              : /armazen/i.test(proposta.servico || '')
                ? 'Armazenamento não tem distribuição automática. Escolha o responsável depois de criar.'
                : 'Não achei funcionário ativo da função deste serviço. Escolha o responsável depois de criar.'}</p>
            ${inputPrazo(proposta.agendadoPara || prazoDaCotacao(proposta))}
            ${label('Como o funcionário registra', `<select class="${campo}" name="modo" data-modo-ordem><option value="servico">Sem nota fiscal (conclui com um resumo)</option>
              <option value="entregas">Com notas fiscais (bipa e comprova cada NF)</option></select>`)}
            <div data-meta-ordem class="hidden">${label('Quantas notas fiscais', `<input class="${campo}" name="meta" type="number" min="1" max="20" value="1">`)}</div>`,
          'Confirmar aprovação e criar ordem');
          if (auto) conteudo.querySelector('form').dataset.autoUid = auto.id;
          conteudo.querySelector('[data-modo-ordem]').addEventListener('change', ev => {
            conteudo.querySelector('[data-meta-ordem]').classList.toggle('hidden', ev.target.value !== 'entregas');
          });
          aviso('');
          return;
        }
        if (!gestor && !desligarAcesso) {
          if (ordem.responsavelUid !== user.uid) { bloquear(); return; }
          desligarAcesso = repo.observarAcesso(id, snap => {
            if (ativa() && snap.data()?.responsavelUid !== user.uid) bloquear();
          }, bloquear);
        }
        const [notas, equipe, historico] = await Promise.all([
          ordem.modo === 'entregas' ? repo.notas(id, gestor ? null : user.uid) : [],
          gestor && !encerrada(ordem) ? repo.equipe() : [],
          gestor ? repo.historico(id, limiteHistorico) : []
        ]);
        if (!ativa()) return;
        nomes = new Map(equipe.map(p => [p.id, p.nome]));
        conteudo.innerHTML = resumo(ordem, notas) + (gestor ? formsGestao(ordem, equipe) +
          '<div data-historico-ordem></div>' : formsEquipe(ordem, notas));
        if (gestor) renderHistorico(historico);
        aviso('');
      } catch {
        if (ativa()) { conteudo.replaceChildren(); aviso('Não foi possível abrir a ordem.'); }
      }
    }

    el.addEventListener('click', async ev => {
      const pdf = ev.target.closest('[data-pdf-ordem]');
      if (pdf && ativa()) {
        const janela = pdf.dataset.pdfOrdem === 'ver' ? window.open('about:blank', '_blank') : null;
        if (janela) janela.opener = null;
        pdf.disabled = true;
        aviso('Gerando comprovante…');
        try {
          const resposta = await apiAdministrativa(user, '/api/comprovante', 'POST', {
            id, ...(pdf.dataset.chave ? { chave: pdf.dataset.chave } : {})
          });
          if (!resposta.ok || resposta.headers.get('content-type')?.split(';')[0] !== 'application/pdf') throw new Error('pdf');
          const blob = await resposta.blob();
          if (!ativa()) { janela?.close(); return; }
          const url = URL.createObjectURL(blob);
          if (janela) janela.location.href = url;
          else {
            const link = document.createElement('a');
            link.href = url; link.download = `${protocoloDoId(id)}.pdf`; link.rel = 'noopener';
            link.click();
          }
          setTimeout(() => URL.revokeObjectURL(url), 120000);
          aviso(janela ? 'Use a opção Imprimir no visualizador de PDF.' : 'Comprovante disponibilizado para download.');
        } catch { janela?.close(); aviso('Não foi possível gerar o comprovante.'); }
        finally { pdf.disabled = false; }
        return;
      }
      const mais = ev.target.closest('[data-mais-historico]');
      if (mais && gestor && ativa()) {
        mais.disabled = true;
        try {
          limiteHistorico += 30;
          const eventos = await repo.historico(id, limiteHistorico);
          if (ativa()) renderHistorico(eventos);
        } catch { if (ativa()) aviso('Não foi possível consultar eventos anteriores.'); }
        finally { mais.disabled = false; }
        return;
      }
      const alvo = ev.target.closest('[data-scan-ordem], [data-foto-ordem]');
      if (!alvo || !ativa()) return;
      const f = alvo.closest('form');
      if (alvo.dataset.scanOrdem && scanner) {
        el.dataset.suspenso = '1';
        el.close();
        try {
          const chave = await scanner();
          if (ativa() && chave) f.elements[alvo.dataset.scanOrdem].value = chave;
        } finally {
          if (dialogo === el) el.showModal();
          delete el.dataset.suspenso;
        }
      } else if (alvo.dataset.fotoOrdem && capturar) {
        const foto = await capturar();
        if (!foto || !ativa()) return;
        fotos.set(f, { ...fotos.get(f), [alvo.dataset.fotoOrdem]: foto });
        alvo.textContent = 'Foto pronta · trocar';
      }
    });

    el.addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = ev.target, acao = f.dataset.operacaoOrdem;
      if (!acao || !ativa() || f.dataset.enviando) return;
      const dados = Object.fromEntries(new FormData(f));
      const botao = f.querySelector('button:not([type="button"])');
      f.dataset.enviando = '1';
      botao.disabled = true;
      try {
        if (acao === 'aprovar') {
          dados.meta = dados.modo === 'entregas' ? Number(dados.meta) : 0;
          if (f.dataset.autoUid) dados.uid = f.dataset.autoUid;
        }
        if (acao === 'entregar') {
          if (dados.confirmacao !== f.dataset.nota) { aviso('A chave não corresponde à nota selecionada.'); return; }
          const prova = fotos.get(f);
          if (!prova?.foto) { aviso('Tire a foto do canhoto antes de registrar.'); return; }
          if (Object.values(prova).some(v => v.length >= 420000)) { aviso('A foto ficou grande. Tire novamente.'); return; }
          delete dados.confirmacao;
          Object.assign(dados, prova, { chave: f.dataset.nota, conferencia: prova.fotoNota ? 'camera' : 'digitada' });
        }
        const assinatura = JSON.stringify(dados);
        const anterior = operacoes.get(f);
        if (anterior?.assinatura !== assinatura) {
          const gps = acao === 'entregar' ? await localizar?.() : null;
          operacoes.set(f, { assinatura, dados: { id, acao, operacao: crypto.randomUUID(), ...dados, ...gps,
            ...(ordem ? { rev: ordem.rev } : {}),
            ...(acao === 'entregar' && fila ? { atribuicaoRev: ordem.atribuicaoRev || 0 } : {}) } });
        }
        if (!ativa()) return;
        const dadosOperacao = operacoes.get(f).dados;
        if (acao === 'entregar' && fila) {
          const local = await fila.enfileirar(dadosOperacao);
          if (ativa()) aviso('Comprovante salvo neste aparelho. Aguardando validação do servidor.');
          await fila.sincronizar();
          const estado = await fila.estado(local);
          if (estado !== 'confirmado') {
            if (ativa()) aviso(estado === 'erro' ? 'Erro na fila. Revise a sessão ou a atribuição em Tarefas.'
              : 'Comprovante pendente. A sincronização será retomada ao reconectar.');
            return;
          }
        } else await repo.executar(dadosOperacao);
        if (acao === 'desvincular') origemCotacao = false;
        if (acao === 'reabrir') { if (ativa()) { conteudo.replaceChildren(); aviso('Pedido reaberto. Feche esta janela e toque em "Aprovar e criar ordem" no pedido.'); } return; }
        if (!ativa()) return;
        await ler();
        if (acao === 'aprovar' && ativa()) {
          aviso(ordem?.responsavelNome ? `Ordem criada e enviada para ${ordem.responsavelNome}.` : 'Ordem criada. Escolha o responsável abaixo.');
          return;
        }
        if (ativa()) aviso(acao === 'encerrar' ? 'Ordem encerrada. O pedido passou para Entregue.' : 'Alteração registrada.');
      } catch (e) {
        if (acao === 'aprovar' && e.message === 'responsavel-inativo' && f.dataset.autoUid) {
          delete f.dataset.autoUid;
          operacoes.delete(f);
          if (ativa()) aviso('O funcionário escolhido ficou indisponível. Toque de novo para criar a ordem e escolher o responsável depois.');
          return;
        }
        if (ativa()) aviso(erros[e.message] || 'Não foi possível confirmar. Tente novamente com os mesmos dados.');
      } finally {
        botao.disabled = false;
        delete f.dataset.enviando;
      }
    });
    await ler();
  }

  document.addEventListener('click', ev => {
    const botao = ev.target.closest('[data-abrir-ordem], [data-lista-ordens]');
    if (!botao) return;
    if (botao.hasAttribute('data-lista-ordens') && gestor) listaGestao();
    else if (botao.dataset.abrirOrdem) void abrirOrdem(botao.dataset.abrirOrdem, botao.hasAttribute('data-origem-cotacao'));
  });
  return { lista, limpar };
}
