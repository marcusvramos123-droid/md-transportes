import { apiAdministrativa } from '../operacao.js';
import { calcularTabelaMD, MODALIDADES_MD, sugestaoDaCotacao, VEICULOS_MD } from '../utils/tarifario-md.js';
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
  criarBotao(tipo, ['Tabela de preços', 'Organizar rotas', 'Pendências'][i])).join(' ');
export function botaoEstimativa(c) {
  return !c.ordemId && c.status === 'nova'
    ? `<button type="button" data-automacao="estimativa" data-cotacao="${esc(c.id)}" class="${botao}">Calcular orçamento</button>` : '';
}

const erros = {
  'tarifa-ausente': 'Cadastre a tarifa do serviço antes de calcular.',
  'tarifa-desatualizada': 'A tabela mudou. Reabra esta janela.',
  'motivo-do-ajuste': 'Informe o motivo do ajuste manual.',
  'cotacao-fora-da-revisao': 'O orçamento deste pedido já foi enviado ao cliente. Para mudar o preço, combine com o cliente e reabra o pedido.',
  'valor-monetario': 'Valor inválido. Use só números, ex.: 1500,00.',
  configuracao: 'Algum valor passou do limite (percentuais até 100%, horas incluídas até 24).',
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

  // ---------- Tarifário da MD: tabela editável e calculadora ----------
  const reais = c => (c / 100).toFixed(2).replace('.', ',');
  // Aceita "1.500,00", "1500,00", "80,5" e também "80.50" (teclado com ponto decimal).
  const paraCentavos = v => {
    let t = String(v ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (!/^\d+\.\d{1,2}$/.test(t)) t = t.replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new Error('valor');
    return Math.round(Number(t) * 100);
  };
  const paraInteiro = (v, max = Infinity) => { const n = Number(String(v).trim()); if (!Number.isInteger(n) || n < 0 || n > max) throw new Error('valor'); return n; };
  // [caminho, rótulo, tipo] — tipo: r = reais, n = número inteiro, p = percentual
  const CAMPOS_TABELA = [
    ['Distribuição (por peso)', [
      ['distribuicao.minimo', 'Taxa mínima (R$)', 'r'], ['distribuicao.franquiaKg', 'Mínimo cobre até (kg)', 'n'],
      ['distribuicao.excedenteKg', 'Excedente por kg (R$)', 'r'], ['distribuicao.fimDeSemana', 'Sáb/Dom/Feriado (+%)', 'p'],
      ['distribuicao.horaExtra', 'Hora extra (R$/h)', 'r'], ['distribuicao.mercado', 'Entrega em mercado – TDE (R$)', 'r']]],
    ['Movimentação de container', [
      ['container.minimo', 'Taxa mínima (R$)', 'r'], ['container.fimDeSemana', 'Sáb/Dom/Feriado (+%)', 'p'],
      ['container.horaExtra', 'Hora extra (R$/h)', 'r'], ['container.mercado', 'Entrega em mercado – TDE (R$)', 'r'],
      ['container.cargaDescarga', 'Carga e descarga (R$)', 'r']]],
    ['Carro dedicado', [
      ['dedicado.horasIncluidas', 'Horas incluídas', 'n'], ['dedicado.rastreado', 'Veículo rastreado (+%)', 'p'],
      ['dedicado.ajudanteExtra', 'Ajudante extra (R$)', 'r'],
      ...VEICULOS_MD.flatMap(([id, nome]) => [
        [`dedicado.veiculos.${id}.servico`, `${nome}: serviço (R$)`, 'r'], [`dedicado.veiculos.${id}.horaExtra`, `${nome}: hora extra (R$)`, 'r'],
        [`dedicado.veiculos.${id}.mercado`, `${nome}: em mercado (R$)`, 'r'], [`dedicado.veiculos.${id}.fimDeSemana`, `${nome}: sáb/dom/feriado (R$)`, 'r']])]],
    ['Mão de obra', [['maoDeObra.ajudante', 'Ajudante (R$ por pessoa)', 'r']]]
  ];
  const pegar = (o, c) => c.split('.').reduce((x, k) => x?.[k], o);
  const definir = (o, c, v) => { const ks = c.split('.'), u = ks.pop(); ks.reduce((x, k) => (x[k] ??= {}), o)[u] = v; };

  async function tarifas() {
    const tela = abrir('Tabela de preços da MD');
    try {
      let { versao, tabela } = await pedir('/api/orcamentos', { acao: 'ler-md' });
      const desenhar = () => {
        tela.aviso(versao ? `Tabela vigente: versão ${versao}.` : 'Valores da planilha do Manoel (16/12/2026). Ajuste e salve se algo mudar.');
        tela.corpo.innerHTML = `<form class="space-y-3">${CAMPOS_TABELA.map(([titulo, campos]) => `<fieldset class="${caixa}">
          <legend class="font-bold">${titulo}</legend><div class="grid gap-2 sm:grid-cols-2">
          ${campos.map(([c, rotulo, tipo]) => campo(esc(rotulo), `<input class="${input}" name="${c}" data-tipo="${tipo}" inputmode="${tipo === 'r' ? 'decimal' : 'numeric'}" required
            value="${tipo === 'r' ? reais(pegar(tabela, c)) : pegar(tabela, c)}">`)).join('')}</div></fieldset>`).join('')}
          <button class="${botao}">Salvar nova versão</button></form>`;
      };
      desenhar();
      tela.corpo.addEventListener('submit', async ev => {
        ev.preventDefault();
        const f = ev.target, btn = f.querySelector('button');
        const nova = JSON.parse(JSON.stringify(tabela));
        try {
          for (const el of f.querySelectorAll('input[data-tipo]')) {
            const max = el.dataset.tipo === 'p' ? 100 : el.name.endsWith('horasIncluidas') ? 24 : Infinity;
            definir(nova, el.name, el.dataset.tipo === 'r' ? paraCentavos(el.value) : paraInteiro(el.value, max));
          }
        } catch { tela.aviso('Confira os valores: use números com vírgula para os centavos; percentuais até 100 e horas incluídas até 24.'); return; }
        btn.disabled = true;
        try {
          await pedir('/api/orcamentos', { acao: 'configurar-md', tabela: nova, versao });
          ({ versao, tabela } = await pedir('/api/orcamentos', { acao: 'ler-md' }));
          desenhar();
          tela.aviso(`Versão ${versao} salva. Os próximos orçamentos usam estes valores.`);
        } catch (e) { falha(tela, e); btn.disabled = false; }
      });
    } catch (e) { falha(tela, e); }
  }

  async function estimar(cotacao) {
    const tela = abrir('Orçamento sugerido');
    let vigente = null, atual, tabela;
    function mostrar(e) {
      atual = e;
      const c = e.composicao;
      const linhas = e.modelo === 'md'
        ? c.linhas.map(l => `<p class="flex justify-between gap-2 text-sm"><span>${esc(l.rotulo)}</span><b>${money(l.valor)}</b></p>`).join('')
        : Object.entries(c.parcelas).map(([k, v]) => `<p class="text-sm">${etiquetas[k]}: ${money(v)}</p>`).join('') +
          `<p class="text-sm">Complemento do mínimo: ${money(c.complementoMinimo)}</p>`;
      tela.corpo.querySelector('[data-resultado]').innerHTML = `<section class="${caixa}">
        <h3 class="font-bold">${e.automatica ? 'Calculado na chegada do pedido' : 'Estimativa registrada'} · ${money(c.total)}</h3>${linhas}
        ${e.estado === 'aprovada' ? `<p class="font-semibold">Preço confirmado: ${money(e.totalAprovado)}. Feche esta janela e envie o orçamento ao cliente pelo pedido.</p>`
        : `<form data-aprovar class="space-y-2">
          ${campo('Ajustar valor (opcional, R$)', `<input name="valorManual" class="${input}" inputmode="decimal" placeholder="${reais(c.total)}">`)}
          ${campo('Motivo do ajuste', `<textarea name="motivo" class="${input}" maxlength="500" placeholder="Obrigatório só se mudar o valor"></textarea>`)}
          <button class="${botao}" data-botao-aprovar>Aprovar ${money(c.total)}</button></form>`}
      </section>`;
    }
    async function historico() {
      const info = await pedir('/api/orcamentos', { acao: 'historico', cotacao });
      vigente = info.vigente;
      const h = tela.corpo.querySelector('[data-historico]');
      h.innerHTML = info.registros.length ? `<p class="font-bold">Estimativas deste pedido</p>
      ${info.registros.map(e => `<button type="button" class="min-h-[44px] px-2 text-sm font-semibold text-amber-600" data-revisar="${esc(e.id)}">
        ${money(e.totalAprovado ?? e.composicao.total)} · ${e.estado === 'aprovada' ? 'aprovada' : 'para revisar'}</button>`).join('')}` : '';
      h.querySelectorAll('button').forEach(btn => { btn.onclick = () => mostrar(info.registros.find(e => e.id === btn.dataset.revisar)); });
      return info;
    }
    function dadosDoForm(f) {
      return {
        modalidade: f.elements.modalidade.value, peso: f.elements.peso.value || '0', veiculo: f.elements.veiculo.value,
        horasExtras: Number(f.elements.horasExtras.value || 0), ajudantes: Number(f.elements.ajudantes.value || 0),
        diarias: Number(f.elements.diarias.value || 1),
        fimDeSemana: f.elements.fimDeSemana.checked, mercado: f.elements.mercado.checked,
        rastreado: f.elements.rastreado.checked, cargaDescarga: f.elements.cargaDescarga.checked
      };
    }
    function atualizar(f) {
      const m = f.elements.modalidade.value;
      const mostra = { peso: m === 'distribuicao', veiculo: m === 'dedicado', horasExtras: m !== 'maoDeObra',
        ajudantes: m === 'dedicado' || m === 'maoDeObra', diarias: m === 'maoDeObra', fimDeSemana: m !== 'maoDeObra', mercado: m !== 'maoDeObra',
        rastreado: m === 'dedicado', cargaDescarga: m === 'container' };
      for (const [k, v] of Object.entries(mostra)) f.querySelector(`[data-campo="${k}"]`).hidden = !v;
      f.querySelector('[data-ajudantes-rotulo]').textContent = m === 'maoDeObra' ? 'Quantidade de ajudantes' : 'Ajudantes extras (por diária, além do 1 incluso)';
      const previa = f.querySelector('[data-previa]');
      try {
        const r = calcularTabelaMD(tabela, dadosDoForm(f));
        previa.innerHTML = `<p class="text-sm text-slate-600">Sugestão pela tabela da MD</p><p class="font-display text-3xl font-bold">${money(r.total)}</p>
          ${r.linhas.map(l => `<p class="flex justify-between gap-2 text-sm"><span>${esc(l.rotulo)}</span><span>${money(l.valor)}</span></p>`).join('')}`;
      } catch { previa.innerHTML = '<p class="text-sm text-slate-600">Preencha os dados para ver a sugestão.</p>'; }
    }
    try {
      const [info, md] = await Promise.all([pedir('/api/orcamentos', { acao: 'historico', cotacao }), pedir('/api/orcamentos', { acao: 'ler-md' })]);
      tabela = md.tabela;
      const s = sugestaoDaCotacao(info.proposta);
      const chk = (nome, rotulo, ligado) => `<label class="flex items-center gap-2 text-sm" data-campo="${nome}"><input type="checkbox" name="${nome}" ${ligado ? 'checked' : ''}> ${rotulo}</label>`;
      tela.corpo.innerHTML = `<form data-calculo class="${caixa}">
        ${campo('Tipo de serviço', `<select class="${input}" name="modalidade">${MODALIDADES_MD.map(([v, t]) => `<option value="${v}" ${v === s.modalidade ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
        <div class="grid gap-2 sm:grid-cols-2">
          <div data-campo="peso">${campo('Peso (kg)', `<input class="${input}" name="peso" inputmode="decimal" value="${esc(s.peso)}">`)}</div>
          <div data-campo="veiculo">${campo(s.veiculoEscolhido ? 'Veículo (escolhido pelo cliente)' : 'Veículo', `<select class="${input}" name="veiculo">${VEICULOS_MD.map(([v, t]) => `<option value="${v}" ${v === s.veiculo ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}</div>
          <div data-campo="horasExtras">${campo('Horas extras', `<input class="${input}" name="horasExtras" type="number" min="0" max="48" value="${s.horasExtras}">`)}</div>
          <div data-campo="ajudantes"><label class="block text-sm font-semibold"><span data-ajudantes-rotulo></span><input class="${input}" name="ajudantes" type="number" min="0" max="200" value="${s.ajudantes}"></label></div>
          <div data-campo="diarias">${campo('Diárias', `<input class="${input}" name="diarias" type="number" min="1" max="365" value="${s.diarias}">`)}</div>
        </div>
        ${chk('fimDeSemana', 'Sábado, domingo ou feriado', s.fimDeSemana)}
        ${chk('mercado', 'Entrega em mercado', s.mercado)}
        ${chk('rastreado', 'Veículo rastreado', s.rastreado)}
        ${chk('cargaDescarga', 'Com carga e descarga', s.cargaDescarga)}
        <div data-previa class="rounded-xl bg-white p-3 ring-1 ring-slate-200"></div>
        <button class="${botao}">Registrar este orçamento</button>
      </form><div data-resultado></div><div data-historico class="mt-4"></div>`;
      const f = tela.corpo.querySelector('form');
      f.addEventListener('input', () => atualizar(f));
      f.addEventListener('change', () => atualizar(f));
      atualizar(f);
      const info2 = await historico();
      // Sugestão automática da chegada: já aparece pronta para o dono conferir e aprovar.
      const automatica = !info2.vigente && info2.registros.find(e => e.automatica && e.estado === 'estimada');
      if (automatica) {
        mostrar(automatica);
        tela.corpo.querySelector('[data-resultado]').scrollIntoView({ block: 'nearest' });
        tela.aviso('Este preço foi calculado sozinho pela tabela quando o pedido chegou. Se bater, toque em Aprovar. Para mudar, ajuste os campos e registre de novo.');
      } else {
        tela.aviso('Os campos já vêm do pedido do cliente. Confira o veículo pelas medidas informadas, ajuste se precisar e registre.');
      }
    } catch (e) { falha(tela, e); }
    // O botão acompanha o valor ajustado, para não aprovar um número diferente do que está escrito nele.
    tela.el.addEventListener('input', ev => {
      if (ev.target.name !== 'valorManual' || !atual) return;
      const btn = ev.target.form?.querySelector('[data-botao-aprovar]');
      if (!btn) return;
      let total = atual.composicao.total;
      try { if (ev.target.value.trim()) total = paraCentavos(ev.target.value); } catch { /* mantém o calculado até o valor ficar válido */ }
      btn.textContent = `Aprovar ${money(total)}`;
    });
    tela.el.addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = ev.target, btn = f.querySelector('button');
      btn.disabled = true;
      try {
        if (Object.hasOwn(f.dataset, 'calculo')) {
          mostrar(await pedir('/api/orcamentos', { acao: 'estimar-md', cotacao, estimativa: crypto.randomUUID(), dados: dadosDoForm(f) }));
          tela.aviso('Orçamento registrado. Confira e aprove abaixo.');
        } else if (atual) {
          const valores = Object.fromEntries(new FormData(f));
          if (valores.valorManual) {
            try { valores.valorManual = reais(paraCentavos(valores.valorManual)); } catch { throw new Error('valor-monetario'); }
          }
          const r = await pedir('/api/orcamentos', { acao: 'aprovar', cotacao, vigente, estimativa: atual.id, ...valores });
          mostrar({ ...atual, estado: 'aprovada', totalAprovado: r.total });
          document.dispatchEvent(new window.CustomEvent('md:preco-confirmado', { detail: { cotacao } }));
          tela.aviso('Preço confirmado. O cliente ainda não recebeu nada: feche esta janela e envie o orçamento pelo pedido (o valor já vem preenchido).');
        }
        await historico();
      } catch (e) { falha(tela, e); }
      finally { btn.disabled = false; }
    });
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
