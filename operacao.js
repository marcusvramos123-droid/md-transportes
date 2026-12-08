export const STATUS_COTACAO = Object.freeze({
  nova: 'Novo', orcamento: 'Orçamento enviado', agendado: 'Agendado',
  andamento: 'Em execução', concluida: 'Entregue', cancelada: 'Cancelado'
});

const proximasEtapas = {
  nova: ['orcamento', 'cancelada'],
  orcamento: ['agendado', 'cancelada'],
  agendado: ['andamento', 'cancelada'],
  andamento: ['concluida', 'cancelada'],
  concluida: [],
  cancelada: ['nova']
};

export function etapasDaCotacao(status = 'nova') {
  return [status, ...(Object.hasOwn(proximasEtapas, status) ? proximasEtapas[status] : [])];
}

export async function administrador(user) {
  if (!user) return false;
  const { claims } = await user.getIdTokenResult();
  return claims.mdAdmin === true && claims.email_verified === true;
}

export async function apiAdministrativa(user, path, method, body) {
  if (!user) throw new Error('Sessão encerrada');
  const headers = { authorization: `Bearer ${await user.getIdToken()}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store', signal: AbortSignal.timeout?.(15_000)
  });
}

export function dadosExportados(id, dados, fotos) {
  const campos = Object.entries(dados)
    .filter(([campo]) => campo !== 'id' && (fotos || !['foto', 'fotoNota'].includes(campo)))
    .map(([campo, valor]) => [campo, typeof valor?.toDate === 'function' ? valor.toDate().toISOString() : valor]);
  return { id, ...Object.fromEntries(campos) };
}
