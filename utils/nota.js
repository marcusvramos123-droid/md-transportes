export function lerChave(txt) {
  const m = String(txt || '').replace(/\D/g, ' ').match(/\d{44}/) || String(txt || '').replace(/\D/g, '').match(/^\d{44}$/);
  if (!m) return null;
  const c = m[0];
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += Number(c[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const r = soma % 11, dv = r < 2 ? 0 : 11 - r;
  if (dv !== Number(c[43])) return null;
  return { chave: c, cnpj: c.slice(6, 20), numero: String(Number(c.slice(25, 34))), serie: String(Number(c.slice(22, 25))) };
}
