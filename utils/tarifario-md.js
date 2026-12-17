// Tarifário da MD Transportes (atendimento local, Manaus capital).
// Valores em centavos; percentuais em pontos (25 = 25%); peso em kg com até 3 casas.
// Fonte: planilha "TARIFARIO M.D. TRANSPORTES - AMAZONAS - CAPITAL" enviada pelo Manoel (16/12/2026).
import { decimalInteiro } from './orcamento.js';

export const VEICULOS_MD = [
  ['fiorino', 'Fiorino'], ['van', 'Van'], ['medio34', 'Médio 3/4'],
  ['toco', 'Toco'], ['truck', 'Truck'], ['carreta', 'Carreta']
];
export const MODALIDADES_MD = [
  ['distribuicao', 'Distribuição (por peso)'],
  ['dedicado', 'Carro dedicado (por veículo)'],
  ['container', 'Movimentação de container'],
  ['maoDeObra', 'Mão de obra (ajudantes)']
];

export const TABELA_MD_PADRAO = Object.freeze({
  distribuicao: { minimo: 8000, franquiaKg: 10, excedenteKg: 80, fimDeSemana: 25, horaExtra: 5000, mercado: 12500 },
  container: { minimo: 185000, fimDeSemana: 25, horaExtra: 12000, mercado: 45000, cargaDescarga: 64000 },
  dedicado: {
    horasIncluidas: 3, rastreado: 25, ajudanteExtra: 18000,
    veiculos: {
      fiorino: { servico: 36100, horaExtra: 12000, mercado: 41500, fimDeSemana: 39710 },
      van: { servico: 42500, horaExtra: 14500, mercado: 48800, fimDeSemana: 46750 },
      medio34: { servico: 68000, horaExtra: 14500, mercado: 78200, fimDeSemana: 74800 },
      toco: { servico: 82000, horaExtra: 15000, mercado: 95000, fimDeSemana: 90200 },
      truck: { servico: 104000, horaExtra: 18000, mercado: 119500, fimDeSemana: 114400 },
      carreta: { servico: 185000, horaExtra: 22000, mercado: 212700, fimDeSemana: 203500 }
    }
  },
  maoDeObra: { ajudante: 18000 }
});

const LIMITE = 1_000_000_000;
const inteiro = (v, max = 1000) => {
  const n = Number(v ?? 0);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new RangeError('quantidade');
  return n;
};
const centavos = v => { if (!Number.isSafeInteger(v) || v < 0 || v > LIMITE) throw new RangeError('tarifa'); return v; };
const pct = (valor, pontos) => Math.round(valor * pontos / 100);

// Confere a forma da tabela (vinda do banco ou do formulário de tarifas).
export function validarTabelaMD(t) {
  const d = t?.distribuicao, c = t?.container, k = t?.dedicado, m = t?.maoDeObra;
  if (!d || !c || !k || !m || !k.veiculos) throw new RangeError('tabela');
  ['minimo', 'excedenteKg', 'horaExtra', 'mercado'].forEach(x => centavos(d[x]));
  inteiro(d.franquiaKg, 100000); inteiro(d.fimDeSemana, 100);
  ['minimo', 'horaExtra', 'mercado', 'cargaDescarga'].forEach(x => centavos(c[x]));
  inteiro(c.fimDeSemana, 100);
  inteiro(k.horasIncluidas, 24); inteiro(k.rastreado, 100); centavos(k.ajudanteExtra);
  for (const [id] of VEICULOS_MD) ['servico', 'horaExtra', 'mercado', 'fimDeSemana'].forEach(x => centavos(k.veiculos[id]?.[x]));
  centavos(m.ajudante);
  return t;
}

/**
 * Calcula o orçamento sugerido.
 * dados: { modalidade, peso ("12,5"), veiculo, horasExtras, ajudantes, fimDeSemana, mercado, rastreado, cargaDescarga }
 * Retorna { modalidade, linhas: [{ rotulo, valor (centavos) }], total }.
 */
export function calcularTabelaMD(tabela, dados) {
  validarTabelaMD(tabela);
  const linhas = [];
  const add = (rotulo, valor) => { if (valor) linhas.push({ rotulo, valor }); };
  const horas = inteiro(dados?.horasExtras, 48);
  const fds = dados?.fimDeSemana === true, mercado = dados?.mercado === true;

  switch (dados?.modalidade) {
    case 'distribuicao': {
      const t = tabela.distribuicao;
      const peso = decimalInteiro(String(dados.peso ?? '0'), 3, 100_000_000); // milésimos de kg
      const excedente = Math.max(0, peso - t.franquiaKg * 1000);
      add(`Taxa mínima (até ${t.franquiaKg} kg)`, t.minimo);
      add(`Excedente: ${(excedente / 1000).toLocaleString('pt-BR')} kg × ${(t.excedenteKg / 100).toFixed(2).replace('.', ',')}`,
        Math.round(excedente * t.excedenteKg / 1000));
      const frete = linhas.reduce((s, l) => s + l.valor, 0);
      if (fds) add(`Sábado, domingo ou feriado (+${t.fimDeSemana}%)`, pct(frete, t.fimDeSemana));
      add(`Hora extra (${horas} h)`, horas * t.horaExtra);
      if (mercado) add('Entrega em mercado (TDE)', t.mercado);
      break;
    }
    case 'container': {
      const t = tabela.container;
      add('Movimentação de container', t.minimo);
      if (fds) add(`Sábado, domingo ou feriado (+${t.fimDeSemana}%)`, pct(t.minimo, t.fimDeSemana));
      add(`Hora extra (${horas} h)`, horas * t.horaExtra);
      if (mercado) add('Entrega em mercado (TDE)', t.mercado);
      if (dados.cargaDescarga === true) add('Carga e descarga', t.cargaDescarga);
      break;
    }
    case 'dedicado': {
      const t = tabela.dedicado, v = t.veiculos[dados.veiculo];
      if (!v) throw new RangeError('veiculo');
      const nome = VEICULOS_MD.find(([id]) => id === dados.veiculo)[1];
      add(`${nome}: serviço (até ${t.horasIncluidas} h, com 1 ajudante)`, v.servico);
      if (mercado) add('Entrega em mercado', v.mercado - v.servico);
      if (fds) add('Sábado, domingo ou feriado', v.fimDeSemana - v.servico);
      if (dados.rastreado === true) add(`Veículo rastreado (+${t.rastreado}%)`, pct(v.servico, t.rastreado));
      add(`Hora extra (${horas} h)`, horas * v.horaExtra);
      // Ajudante extra é por diária: se a operação passar das horas incluídas, cobra hora extra do veículo, não do ajudante.
      const extras = inteiro(dados.ajudantes, 50);
      add(`Ajudante extra (${extras} × diária)`, extras * t.ajudanteExtra);
      break;
    }
    case 'maoDeObra': {
      // O ajudante é cobrado por diária, durante a operação.
      const n = inteiro(dados.ajudantes, 200), dias = Math.max(1, inteiro(dados.diarias ?? 1, 365));
      if (!n) throw new RangeError('ajudantes');
      add(`Ajudantes: ${n} × ${dias} ${dias === 1 ? 'diária' : 'diárias'} × ${(tabela.maoDeObra.ajudante / 100).toFixed(2).replace('.', ',')}`,
        n * dias * tabela.maoDeObra.ajudante);
      break;
    }
    default: throw new RangeError('modalidade');
  }
  const total = linhas.reduce((s, l) => s + l.valor, 0);
  if (!Number.isSafeInteger(total) || total <= 0 || total > LIMITE) throw new RangeError('total');
  return { modalidade: dados.modalidade, linhas, total };
}

// Sugestão inicial a partir do que o cliente preencheu na cotação.
// O cliente escolhe o tipo de transporte e o veículo; a Gestão só confere.
export function sugestaoDaCotacao(cotacao) {
  const d = cotacao?.detalhes || {}, servico = String(cotacao?.servico || '');
  const texto = k => String(d[k] || '');
  const num = t => { const m = String(t).replace(/\.(?=\d{3}(?!\d))/g, '').match(/(\d+(?:,\d+)?)/); return m ? Number(m[1].replace(',', '.')) : 0; };
  // Peso: campo novo em kg; pedidos antigos tinham faixas ou texto livre.
  const faixa = { 'Até 50 kg': 50, '50 a 300 kg': 300, '300 kg a 1 tonelada': 1000, 'Acima de 1 tonelada': 1000 }[texto('Peso aproximado')];
  const livre = texto('Volume / quantidade') + ' ' + texto('Peso e medidas da carga');
  const kgLivre = /(\d+(?:[.,]\d+)?)\s*(kg|t\b|tonelada)/i.exec(livre);
  const peso = num(texto('Peso total (kg)')) || faixa ||
    (kgLivre ? Number(kgLivre[1].replace(',', '.')) * (/^t/i.test(kgLivre[2]) ? 1000 : 1) : 10);
  const veiculoTxt = (texto('Veículo') + ' ' + texto('Tipo de veículo')).toLowerCase();
  const veiculo = (VEICULOS_MD.find(([id, nome]) => veiculoTxt.startsWith(nome.toLowerCase()) || veiculoTxt.includes(nome.toLowerCase()) ||
    veiculoTxt.includes(id)) || [])[0];
  const dataTxt = Object.entries(d).find(([k]) => /^Data/i.test(k))?.[1] || '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dataTxt).trim());
  const fimDeSemana = !!m && [0, 6].includes(new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00Z`).getUTCDay());
  const transporte = texto('Tipo de transporte');
  const container = /container/i.test(veiculoTxt);
  let modalidade;
  if (/m[aã]o de obra/i.test(servico)) modalidade = 'maoDeObra';
  else if (container) modalidade = 'container';
  else if (/^Distribui/i.test(transporte)) modalidade = 'distribuicao';
  else if (/^Carro dedicado/i.test(transporte) || /viage|frete|transporte/i.test(servico)) modalidade = 'dedicado';
  else if (/coleta|entrega/i.test(servico)) modalidade = veiculo || peso > 300 ? 'dedicado' : 'distribuicao';
  else modalidade = 'dedicado';
  // Confiável = dá para mandar como sugestão automática sem o dono recalcular do zero.
  // Fora disso (armazenamento, viagem/frete para o interior, pedido do site sem detalhes, carro dedicado sem
  // veículo, carga/descarga sem container, mão de obra sem nº de pessoas) o dono calcula na Gestão.
  const pesoInformado = num(texto('Peso total (kg)')) > 0;
  const confiavel = Object.keys(d).length > 0 && (
    modalidade === 'distribuicao' ? pesoInformado
      : modalidade === 'dedicado' ? !!veiculo && /coleta|entrega/i.test(servico)
        : modalidade === 'container' ? true
          : modalidade === 'maoDeObra' ? num(texto('Quantas pessoas')) > 0 : false);
  return {
    modalidade, confiavel, peso: String(peso).replace('.', ','), veiculo: veiculo || 'fiorino', veiculoEscolhido: !!veiculo,
    horasExtras: 0, ajudantes: modalidade === 'maoDeObra' ? Math.max(1, num(texto('Quantas pessoas'))) : 0,
    diarias: Math.max(1, num(texto('Quantas diárias')) || num(texto('Duração')) || 1),
    fimDeSemana, mercado: false, rastreado: false,
    cargaDescarga: container ? /carga e descarga/i.test(texto('Operação')) : /carga|descarga/i.test(servico)
  };
}
