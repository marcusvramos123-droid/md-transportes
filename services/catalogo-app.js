import { CATALOGO } from './catalogo.js';

export const SERVICOS_APP = [
  {
    ...CATALOGO.find(s => s.id === 'coleta'),
    inclui: ['Retirada no endereço combinado', 'Entrega no destino com conferência', 'Manuseio cuidadoso da carga', 'Acompanhamento direto pelo WhatsApp'],
    ideal: ['Comércio e lojas', 'Indústrias e distribuidores', 'Lojas virtuais', 'Pessoas físicas'],
    passos: ['Você informa origem, destino e o que será transportado.', 'Enviamos o orçamento e combinamos dia e horário.', 'Coletamos e entregamos, com aviso em cada etapa.'],
    campos: [
      { k: 'origem', l: 'Endereço de coleta (origem)', type: 'text', req: true, ph: 'Bairro ou endereço' },
      { k: 'destino', l: 'Endereço de entrega (destino)', type: 'text', req: true, ph: 'Bairro, endereço ou cidade' },
      { k: 'transporte', l: 'Tipo de transporte', type: 'chips', req: true, opts: ['Distribuição (mais econômico)', 'Carro dedicado (exclusivo)'],
        ajuda: 'Distribuição: sua carga aguarda um carro de rota passar para coletar ou entregar. Carro dedicado: um veículo só para a sua carga, que vai direto e pode ter horário marcado.' },
      { k: 'veiculo', l: 'Veículo', type: 'select', req: true, se: ['transporte', 'Carro dedicado'], opts: ['Fiorino (até ~650 kg)', 'Van (até ~1,5 t)', 'Médio 3/4 (até ~4 t)', 'Toco (até ~6 t)', 'Truck (até ~14 t)', 'Carreta (até ~30 t)', 'Não sei, me ajudem a escolher'],
        ajuda: 'Escolha pelo peso e pelo tamanho da carga. Se tiver dúvida, informe as medidas abaixo que a gente indica o veículo certo.' },
      { k: 'tipo', l: 'Tipo de carga', type: 'select', opts: ['Caixas / volumes', 'Móveis', 'Eletrodomésticos', 'Materiais de construção', 'Documentos / encomendas', 'Outro'] },
      { k: 'volumes', l: 'Quantidade de volumes', type: 'number', ph: 'Ex.: 12' },
      { k: 'pesokg', l: 'Peso total (kg)', type: 'number', req: true, ph: 'Ex.: 35' },
      { k: 'medidas', l: 'Medidas da mercadoria', type: 'text', req: true, se: ['transporte', 'Carro dedicado'], ph: 'Ex.: 10 caixas de 40 × 30 × 30 cm' },
      { k: 'data', l: 'Data desejada', type: 'date' },
      { k: 'periodo', l: 'Período', type: 'chips', se: ['transporte', 'Distribuição'], opts: ['Manhã', 'Tarde', 'Flexível'] },
      { k: 'horario', l: 'Horário de preferência', type: 'time', se: ['transporte', 'Carro dedicado'] },
      { k: 'obs', l: 'Observações', type: 'textarea', ph: 'Ex.: carga frágil, precisa de ajudante, prédio sem elevador…' }
    ]
  },
  {
    ...CATALOGO.find(s => s.id === 'armazenamento'),
    inclui: ['Área organizada para sua mercadoria', 'Recebimento e conferência na entrada', 'Retirada parcial ou total quando precisar', 'Pode ser combinado com coleta e entrega'],
    ideal: ['Estoque excedente', 'Mudanças e reformas', 'Mercadorias em trânsito', 'Materiais de eventos'],
    passos: ['Conte o tipo e o volume da carga.', 'Indicamos o espaço e o valor por período.', 'Recebemos sua carga e guardamos com segurança.'],
    campos: [
      { k: 'tipo', l: 'O que será armazenado', type: 'select', req: true, opts: ['Caixas', 'Paletes', 'Móveis', 'Equipamentos', 'Mercadorias diversas', 'Outro'] },
      { k: 'quantidade', l: 'Quantidade aproximada', type: 'text', req: true, ph: 'Ex.: 30 caixas ou 4 paletes' },
      { k: 'periodo', l: 'Por quanto tempo', type: 'select', opts: ['Até 1 semana', 'Até 1 mês', '1 a 3 meses', 'Mais de 3 meses', 'Contínuo'] },
      { k: 'entrada', l: 'Data de entrada', type: 'date' },
      { k: 'coleta', l: 'Precisa que a gente busque a carga?', type: 'chips', opts: ['Sim, preciso de coleta', 'Não, eu levo'] },
      { k: 'obs', l: 'Observações', type: 'textarea', ph: 'Ex.: itens frágeis, retiradas frequentes…' }
    ]
  },
  {
    ...CATALOGO.find(s => s.id === 'carga'),
    inclui: ['Equipe dimensionada para o volume', 'Movimentação cuidadosa das mercadorias', 'Organização da carga no veículo ou no galpão', 'Atendimento com hora marcada'],
    ideal: ['Containers e caminhões', 'Recebimento de mercadorias', 'Galpões e depósitos', 'Mudanças comerciais'],
    passos: ['Informe o local, o veículo e o volume.', 'Definimos a equipe e o horário.', 'Nossa equipe executa a carga ou descarga no horário marcado.'],
    campos: [
      { k: 'local', l: 'Local do serviço', type: 'text', req: true, ph: 'Bairro ou endereço' },
      { k: 'operacao', l: 'Operação', type: 'chips', req: true, opts: ['Carga', 'Descarga', 'Carga e descarga'] },
      { k: 'veiculo', l: 'Veículo', type: 'select', opts: ['Container 20 pés', 'Container 40 pés', 'Caminhão baú', 'Carreta', 'Van / utilitário', 'Outro'] },
      { k: 'volume', l: 'Volume / quantidade', type: 'text', ph: 'Ex.: 800 caixas de 10 kg' },
      { k: 'data', l: 'Data', type: 'date' },
      { k: 'hora', l: 'Horário desejado', type: 'time' },
      { k: 'obs', l: 'Observações', type: 'textarea', ph: 'Ex.: acesso para caminhão, paletização…' }
    ]
  },
  {
    ...CATALOGO.find(s => s.id === 'maodeobra'),
    inclui: ['Ajudantes e equipe operacional', 'Apoio em galpões e estoques', 'Montagem e desmontagem para eventos', 'Contratação por diária ou por demanda'],
    ideal: ['Picos de demanda', 'Inventários', 'Eventos', 'Organização de estoque'],
    passos: ['Diga a atividade, o local e quantas pessoas precisa.', 'Montamos a equipe e confirmamos o valor.', 'A equipe chega no dia e horário combinados.'],
    campos: [
      { k: 'atividade', l: 'Atividade', type: 'select', req: true, opts: ['Ajudante de carga', 'Organização de estoque', 'Inventário', 'Apoio em eventos', 'Outro'] },
      { k: 'pessoas', l: 'Quantas pessoas', type: 'number', ph: 'Ex.: 4' },
      { k: 'local', l: 'Local', type: 'text', req: true, ph: 'Bairro ou endereço' },
      { k: 'data', l: 'Data de início', type: 'date' },
      { k: 'diarias', l: 'Quantas diárias', type: 'number', ph: 'Ex.: 1', ajuda: 'Cada ajudante é cobrado por diária.' },
      { k: 'obs', l: 'Observações', type: 'textarea', ph: 'Ex.: horário de entrada, tipo de material…' }
    ]
  },
  {
    ...CATALOGO.find(s => s.id === 'viagem'),
    inclui: ['Frete dedicado, com veículo exclusivo', 'Viagens sob demanda', 'Planejamento de rota e horário', 'Atendimento direto do início ao fim'],
    ideal: ['Fretes para o interior', 'Transporte de equipes', 'Cargas especiais', 'Viagens agendadas'],
    passos: ['Informe origem, destino e datas.', 'Planejamos a rota e enviamos o orçamento.', 'Confirmado, a viagem sai no dia combinado.'],
    campos: [
      { k: 'tipo', l: 'Tipo', type: 'chips', req: true, opts: ['Frete de carga', 'Viagem de pessoas', 'Carga e pessoas'] },
      { k: 'origem', l: 'Origem', type: 'text', req: true, ph: 'Cidade ou bairro' },
      { k: 'destino', l: 'Destino', type: 'text', req: true, ph: 'Cidade ou bairro' },
      { k: 'ida', l: 'Data de ida', type: 'date' },
      { k: 'volta', l: 'Data de volta (se houver)', type: 'date' },
      { k: 'qtd', l: 'O que ou quem vai', type: 'text', ph: 'Ex.: 2 toneladas de material ou 6 pessoas' },
      { k: 'veiculo', l: 'Veículo', type: 'select', opts: ['Fiorino (até ~650 kg)', 'Van (até ~1,5 t)', 'Médio 3/4 (até ~4 t)', 'Toco (até ~6 t)', 'Truck (até ~14 t)', 'Carreta (até ~30 t)', 'Não sei, me ajudem a escolher'] },
      { k: 'medidas', l: 'Peso e medidas da carga', type: 'text', ph: 'Ex.: 800 kg, 3 paletes de 1,2 × 1 × 1,5 m' },
      { k: 'obs', l: 'Observações', type: 'textarea', ph: 'Ex.: paradas no caminho, horário de saída…' }
    ]
  }
];
