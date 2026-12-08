export const CATALOGO = Object.freeze([
  { id: 'coleta', icon: 'package-check', t: 'Coletas e Entregas', d: 'Transporte ágil e pontual de mercadorias e encomendas em Manaus e região.', opt: 'Coleta e Entrega' },
  { id: 'armazenamento', icon: 'warehouse', t: 'Armazenamento', d: 'Espaço estruturado e seguro para guarda e organização temporária ou contínua de cargas.', opt: 'Armazenamento' },
  { id: 'carga', icon: 'forklift', t: 'Carga e Descarga', d: 'Operação eficiente com equipe preparada para movimentação cuidadosa de mercadorias.', opt: 'Carga e Descarga' },
  { id: 'maodeobra', icon: 'hard-hat', t: 'Serviços de Mão de Obra', d: 'Apoio operacional qualificado para demandas logísticas, galpões e eventos.', opt: 'Mão de Obra' },
  { id: 'viagem', icon: 'route', t: 'Transporte e Viagens', d: 'Fretes dedicados e viagens sob demanda com conforto, planejamento e segurança.', opt: 'Viagem/Frete' }
]);

export const SERVICOS_PADRAO = CATALOGO.map(({ t, d }) => ({ t, d }));
export const iconeDoServico = nome => CATALOGO.find(s => s.opt === nome)?.icon || 'clipboard-list';
