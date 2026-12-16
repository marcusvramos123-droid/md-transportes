import { apiAdministrativa } from '../operacao.js';
import { CATALOGO } from '../services/catalogo.js';
import { CAMPOS_MEDIDA, CAMPOS_TARIFA } from '../utils/orcamento.js';
import { escaparHTML as esc } from '../utils/dom.js';
import { diaOperacional, protocoloDoId } from '../utils/format.js';

const botao = 'md-button';
const input = 'field mt-1';
const money = valor => (valor / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const etiquetas = {
  base: 'Base', km: 'Por km', kg: 'Por kg', m3: 'Por m³', hora: 'Por hora', taxas: 'Taxas adicionais', minimo: 'Valor mínimo',
  distancia: 'Distância (km)', peso: 'Peso (kg)', volume: 'Volume (m³)', horas: 'Mão de obra (horas)',
  maoDeObra: 'Mão de obra', atribuicao: 'Atribuição', status: 'Mudança de status',
  prazo: 'Prazo próximo', atraso: 'Atraso', conclusao: 'Conclusão'
};
const campo = (rotulo, html) => `<label class="block text-sm font-semibold">${rotulo}${html}</label>`;
const caixa = 'mt-3 space-y-2 rounded-xl bg-mist p-3';
const criarBotao = (tipo, rotulo) => `<button type="button" data-automacao="${tipo}" class="${botao}">${rotulo}</button>`;
export const botoesAutomacao = ['tarifas', 'rotas', 'pendencias'].map((tipo, i) =>
  criarBotao(tipo, ['Tarifas de estimativa', 'Organizar rotas', 'Pendências'][i])).join(' ');
export function botaoEstimativa(c) {
  return !c.ordemId && ['nova', 'orcamento'].includes(c.status)
    ? `<button type="button" data-automacao="estimativa" data-cotacao="${esc(c.id)}" class="${botao}">Calcular orçamento</button>` : '';
}

const erros = {
  'tarifa-ausente': 'Cadastre a tarifa do serviço antes de calcular.',
  'tarifa-desatualizada': 'A tabela mudou. Reabra esta janela.',
  'motivo-do-ajuste': 'Informe o motivo do ajuste manual.',
  'cotacao-fora-da-revisao': 'A cotação já saiu da etapa de revisão.',
  'aprovacao-desatualizada': 'Outra estimativa foi aprovada. Reabra a cotação.',
  'rota-desatualizada': 'A rota mudou. Consulte a lista novamente antes de salvar.',
  'recorte-rota-excede-limite': 'Este recorte tem mais de 100 ordens. Revise a programação.',
  'contato-ausente': 'A cotação está sem um WhatsApp utilizável.',
  'mensagem-desatualizada': 'A ordem mudou. Prepare uma nova mensagem.',
  'mensagem-ja-registrada': 'A mensagem desta revisão já foi registrada.',
  'estado-mensagem': 'Registre primeiro a etapa anterior da mensagem.'
};

export function instalarAutomacao(cliente, equipeAtiva) {
  let modal;
  const limpar = () => {
    const anterior = modal;
    modal = null;
    if (anterior?.open) anterior.close();
    anterior?.remove();
  };
  function abrir(titulo) {
    limpar();
    const el = document.createElement('dialog');
    modal = el;
    el.className = 'md-dialog';
    el.setAttribute('aria-labelledby', 'tituloAutomacao');
    el.innerHTML = `<header class="flex items-center justify-between gap-2"><h2 id="tituloAutomacao" class="font-display text-xl font-bold">${titulo}</h2>
      <button type="button" data-fechar autofocus class="md-button md-button--secondary">Fechar</button></header>
      <p role="status" data-aviso class="md-feedback mt-2">Carregando…</p><div data-corpo></div>`;
    document.body.append(el);
    el.querySelector('[data-fechar]').onclick = limpar;
    el.addEventListener('close', () => { if (modal === el) limpar(); });
    el.showModal();
    return { el, corpo: el.querySelector('[data-corpo]'), aviso: msg => { el.querySelector('[data-aviso]').textContent = msg; } };
  }
  async function pedir(rota, dados) {
    const res = await apiAdministrativa(cliente.auth.currentUser, rota, 'POST', dados);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.erro || 'indisponível');
    return body;
  }
  function falha(tela, erro) {
    tela.aviso(erros[erro.message] || 'Não foi possível concluir. Confira os dados e tente novamente.');
  }

  async function tarifas() {
    const tela = abrir('Tarifas para estimativas');
    try {
      let { tabela } = await pedir('/api/orcamentos', { acao: 'ler' });
      tela.aviso(tabela.versao ? `Tabela vigente v${tabela.versao}.` : 'Cadastre valores aprovados pela empresa. Nenhuma tarifa inicial foi definida.');
      tela.corpo.innerHTML = `<form class="${caixa}">
        ${campo('Serviço', `<select class="${input}" name="servico">${CATALOGO.map(s => `<option>${esc(s.opt)}</option>`).join('')}</select>`)}
        <div class="grid gap-2 sm:grid-cols-2">${CAMPOS_TARIFA.map(k => campo(etiquetas[k] + ' (R$)', `<input class="${input}" name="${k}" inputmode="decimal" required>`)).join('')}</div>
        <button class="${botao}">Salvar nova versão</button></form>`;
      const f = tela.corpo.querySelector('form'), servico = f.elements.servico;
      function preencher() {
        const registro = tabela.servicos[servico.value];
        for (const k of CAMPOS_TARIFA) f.elements[k].value = registro ? (registro[k] / 100).toFixed(2) : '';
      }
      preencher();
      servico.addEventListener('change', preencher);
      f.addEventListener('submit', async ev => {
        ev.preventDefault();
        const btn = f.querySelector('button');
        btn.disabled = true;
        const tarifa = Object.fromEntries(CAMPOS_TARIFA.map(k => [k, f.elements[k].value]));
        try {
          await pedir('/api/orcamentos', { acao: 'configurar', servico: servico.value, tarifa, versao: tabela.versao });
          ({ tabela } = await pedir('/api/orcamentos', { acao: 'ler' }));
          preencher();
          tela.aviso(`Versão ${tabela.versao} salva.`);
        } catch (e) { falha(tela, e); }
        finally { btn.disabled = false; }
      });
    } catch (e) { falha(tela, e); }
  }

  async function estimar(cotacao) {
    const tela = abrir('Estimativa e revisão');
    let vigente = null, atual;
    tela.corpo.innerHTML = `<form data-calculo class="${caixa}">
      <div class="grid gap-2 sm:grid-cols-2">${CAMPOS_MEDIDA.map(k => campo(etiquetas[k], `<input class="${input}" name="${k}" inputmode="decimal" required value="0">`)).join('')}</div>
      <label class="block text-sm"><input name="taxas" type="checkbox"> Aplicar taxas configuradas</label>
      <button class="${botao}">Gerar estimativa</button>
    </form><div data-resultado></div><div data-historico class="mt-4"></div>`;
    function mostrar(e) {
      atual = e;
      const { composicao: c } = e;
      tela.corpo.querySelector('[data-resultado]').innerHTML = `<section class="${caixa}">
        <h3 class="font-bold">Tabela v${e.versao} · ${money(c.total)}</h3>
        ${Object.entries(c.parcelas).map(([k, v]) => `<p class="text-sm">${etiquetas[k]}: ${money(v)}</p>`).join('')}
        <p class="text-sm">Complemento do mínimo: ${money(c.complementoMinimo)}</p>
        ${e.estado === 'aprovada' ? `<p class="font-semibold">Valor aprovado: ${money(e.totalAprovado)}</p>`
        : `<form data-aprovar class="space-y-2">
          ${campo('Valor manual (opcional, R$)', `<input name="valorManual" class="${input}" inputmode="decimal">`)}
          ${campo('Justificativa do ajuste', `<textarea name="motivo" class="${input}" maxlength="500"></textarea>`)}
          <button class="${botao}">Aprovar valor</button></form>`}
      </section>`;
    }
    async function historico() {
      const info = await pedir('/api/orcamentos', { acao: 'historico', cotacao });
      vigente = info.vigente;
      const historico = tela.corpo.querySelector('[data-historico]');
      historico.innerHTML = info.registros.length ? `<p class="font-bold">Últimas estimativas</p>
      ${info.registros.map(e => `<button type="button" class="min-h-[44px] px-2 text-sm font-semibold text-amber-600" data-revisar="${esc(e.id)}">
        v${e.versao} · ${money(e.totalAprovado ?? e.composicao.total)} · ${esc(e.estado)}</button>`).join('')}` : '<p class="text-sm">Ainda não há estimativas.</p>';
      historico.querySelectorAll('button').forEach(btn => {
        btn.onclick = () => mostrar(info.registros.find(e => e.id === btn.dataset.revisar));
      });
    }
    tela.el.addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = ev.target, btn = f.querySelector('button');
      btn.disabled = true;
      try {
        const valores = Object.fromEntries(new FormData(f));
        if (Object.hasOwn(f.dataset, 'calculo')) {
          const dados = Object.fromEntries(CAMPOS_MEDIDA.map(k => [k, valores[k]]));
          dados.aplicarTaxas = f.elements.taxas.checked;
          mostrar(await pedir('/api/orcamentos', { acao: 'estimar', cotacao, estimativa: crypto.randomUUID(), dados }));
          tela.aviso('Estimativa registrada para revisão.');
        } else if (atual) {
          const r = await pedir('/api/orcamentos', { acao: 'aprovar', cotacao, vigente, estimativa: atual.id, ...valores });
          mostrar({ ...atual, estado: 'aprovada', totalAprovado: r.total });
          tela.aviso('Valor aprovado. O envio ao cliente permanece manual.');
        }
        await historico();
      } catch (e) { falha(tela, e); }
      finally { btn.disabled = false; }
    });
    try { await historico(); tela.aviso('Confira as medidas e aprove o valor após revisar a composição.'); }
    catch (e) { falha(tela, e); }
  }

  async function rotas() {
    const tela = abrir('Organizar paradas');
    let paradas = [], recorte;
    try {
      const equipe = await equipeAtiva();
      tela.corpo.innerHTML = `<form class="${caixa}">
        ${campo('Data em Manaus', `<input name="dia" type="date" class="${input}" value="${diaOperacional()}" required>`)}
        ${campo('Funcionário', `<select class="${input}" name="uid" required><option value="">Selecione</option>
          ${equipe.filter(p => !p.provisionando && !/administrativ|escrit[oó]rio/i.test(String(p.funcao || '')))
            .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'))
            .map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('')}</select>`)}
        ${campo('Região (em branco para ordens sem região)', `<input class="${input}" name="regiao" maxlength="45">`)}
        <button class="${botao}">Consultar paradas</button></form><div data-paradas></div>`;
      const alvo = tela.corpo.querySelector('[data-paradas]');
      function desenhar() {
        alvo.innerHTML = paradas.length ? `<ol class="mt-3 space-y-2">${paradas.map((p,i) => `<li class="${caixa}">
          <p class="font-semibold">${i + 1}. ${esc(protocoloDoId(p.id))} · ${esc(p.servico)}</p>
          <p>${esc(p.endereco || 'Endereço indisponível')}</p>
          ${p.endereco ? `<a target="_blank" rel="noopener noreferrer" class="font-semibold text-amber-600" href="/simular/mapa?api=1&amp;query=${encodeURIComponent(p.endereco)}">Abrir no Google Maps</a>` : ''}
          <div><button type="button" data-mover="-1" data-indice="${i}" ${i === 0 ? 'disabled' : ''} class="${botao}">Subir</button>
          <button type="button" data-mover="1" data-indice="${i}" ${i + 1 === paradas.length ? 'disabled' : ''} class="${botao}">Descer</button></div></li>`).join('')}</ol>
          <button type="button" data-salvar-rota class="mt-4 ${botao}">Salvar sequência manual</button>` : '<p class="mt-3 text-sm">Nenhuma parada neste recorte.</p>';
      }
      tela.corpo.querySelector('form').onsubmit = async ev => {
        ev.preventDefault();
        recorte = Object.fromEntries(new FormData(ev.target));
        recorte.regiao = recorte.regiao.trim();
        try {
          ({ paradas } = await pedir('/api/rotas', { acao: 'listar', ...recorte }));
          desenhar();
          tela.aviso(`${paradas.length} paradas neste recorte.`);
        } catch (e) { alvo.replaceChildren(); falha(tela, e); }
      };
      alvo.addEventListener('click', async ev => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        if (btn.dataset.mover) {
          const i = +btn.dataset.indice, j = i + +btn.dataset.mover;
          if (j < 0 || j >= paradas.length) return;
          [paradas[i], paradas[j]] = [paradas[j], paradas[i]];
          desenhar();
        } else {
          btn.disabled = true;
          try {
            await pedir('/api/rotas', { acao: 'salvar', ...recorte, paradas: paradas.map(({ id, rev }) => ({ id, rev })) });
            ({ paradas } = await pedir('/api/rotas', { acao: 'listar', ...recorte }));
            desenhar();
            tela.aviso('Sequência salva.');
          } catch (e) { falha(tela, e); }
          finally { btn.disabled = false; }
        }
      });
      tela.aviso('Selecione data, funcionário e região para organizar a sequência.');
    } catch (e) { falha(tela, e); }
  }

  async function pendencias() {
    const tela = abrir('Pendências operacionais');
    async function carregar() {
      const r = await pedir('/api/pendencias-operacionais', { acao: 'listar' });
      tela.corpo.innerHTML = `<form class="${caixa}"><p class="font-semibold">Preferências de Web Push deste gestor</p>
        ${['atribuicao','status','prazo','atraso','conclusao'].map(t => `<label class="block text-sm">
          <input name="push" value="${t}" type="checkbox" ${r.preferencias.includes(t) ? 'checked' : ''}> ${etiquetas[t]}</label>`).join('')}
        <button class="${botao}">Salvar preferências</button></form>
        ${r.avisos.length ? `<ul class="mt-3 space-y-2">${r.avisos.map(v => `<li class="${caixa}">
          <p class="font-bold">${esc(protocoloDoId(v.ordem))} · ${esc(v.titulo)}</p>
          <p>Prazo: ${esc(v.prazo || '—')}</p><p class="text-sm">WhatsApp: ${esc(v.whatsapp || 'sem mensagem registrada')}</p>
          <div class="flex flex-wrap gap-2">
            <button class="${botao}" data-acao-mensagem="preparada" data-ordem="${esc(v.ordem)}">Preparar WhatsApp</button>
            ${v.whatsapp === 'preparada' ? `<button class="${botao}" data-acao-mensagem="enviada" data-ordem="${esc(v.ordem)}">Registrar envio manual</button>` : ''}
            ${v.whatsapp === 'enviada' ? `<button class="${botao}" data-acao-mensagem="confirmada" data-ordem="${esc(v.ordem)}">Registrar confirmação</button>` : ''}
          </div></li>`).join('')}</ul>` : '<p class="mt-3">Nenhuma pendência registrada.</p>'}`;
      tela.aviso('Eventos recentes. O envio e a confirmação do WhatsApp são registrados pelo gestor.');
      tela.corpo.querySelector('form').onsubmit = async ev => {
        ev.preventDefault();
        try { await pedir('/api/pendencias-operacionais', { acao: 'preferencias', push: new FormData(ev.target).getAll('push') }); tela.aviso('Preferências salvas.'); }
        catch (e) { falha(tela, e); }
      };
    }
    tela.el.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-acao-mensagem]');
      if (!b) return;
      const { acaoMensagem: acao, ordem } = b.dataset;
      const janela = acao === 'preparada' ? window.open('about:blank', '_blank') : null;
      if (janela) janela.opener = null;
      b.disabled = true;
      try {
        const r = await pedir('/api/pendencias-operacionais', { acao, ordem });
        await carregar();
        if (r.url) {
          if (janela) janela.location.href = r.url;
          else {
            const link = document.createElement('a');
            link.href = r.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
            link.textContent = 'Abrir mensagem preparada no WhatsApp';
            tela.corpo.prepend(link);
          }
        } else tela.aviso(`Mensagem marcada como ${r.estado} manualmente.`);
      } catch (e) { janela?.close(); falha(tela, e); }
      finally { b.disabled = false; }
    });
    try { await carregar(); } catch (e) { falha(tela, e); }
  }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-automacao]');
    if (!b || !cliente.auth.currentUser) return;
    switch (b.dataset.automacao) {
      case 'tarifas': void tarifas(); break;
      case 'estimativa': void estimar(b.dataset.cotacao); break;
      case 'rotas': void rotas(); break;
      case 'pendencias': void pendencias(); break;
    }
  });
  return { limpar };
}
