// Papéis da equipe, usados igual no servidor (Functions) e nos apps.
// Quem é do escritório (Assistente/Auxiliar administrativo) confere as ordens na triagem e não executa serviço de rua.
export const escritorio = funcao => /administrativ|escrit[oó]rio/i.test(String(funcao || ''));

const disponivel = p => !!p && p.ativo === true && p.provisionando !== true;

// Triagem: ligada por padrão para o escritório; a Gestão pode ligar/desligar para qualquer pessoa (campo podeTriar).
export const podeTriar = p => disponivel(p) && (typeof p.podeTriar === 'boolean' ? p.podeTriar : escritorio(p.funcao));

// Execução (motorista, ajudante): quem não é do escritório.
export const deCampo = p => disponivel(p) && !escritorio(p.funcao);

// Fases da ordem de serviço.
export const ORDENS_ABERTAS = ['triagem', 'aprovacao', 'liberada', 'em_execucao'];
