export const fusoOperacional = 'America/Manaus';
export const diaOperacional = () => new Intl.DateTimeFormat('en-CA', { timeZone: fusoOperacional }).format(new Date());
export const doisDigitos = n => String(n).padStart(2, '0');
export const somenteDigitos = s => String(s || '').replace(/\D/g, '');
export const protocoloDoId = id => 'MD-' + String(id).slice(-6).toUpperCase();
export const protocoloDaCotacao = registro => registro.protocolo || protocoloDoId(registro.id);
export const fmtCnpj = c => c && c.length === 14
  ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`
  : (c || '');
