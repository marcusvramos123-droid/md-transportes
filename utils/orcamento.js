export const CAMPOS_TARIFA = ['base', 'km', 'kg', 'm3', 'hora', 'taxas', 'minimo'];
export const CAMPOS_MEDIDA = ['distancia', 'peso', 'volume', 'horas'];
export const LIMITE_CENTAVOS = 1_000_000_000;

export function decimalInteiro(valor, casas, maximo) {
  if (typeof valor !== 'string' || !new RegExp(`^\\d{1,9}(?:[.,]\\d{1,${casas}})?$`).test(valor)) {
    throw new RangeError('decimal');
  }
  const [inteiro, fração = ''] = valor.replace(',', '.').split('.');
  const unidades = Number(inteiro) * 10 ** casas + Number(fração.padEnd(casas, '0'));
  if (!Number.isSafeInteger(unidades) || unidades > maximo) throw new RangeError('limite');
  return unidades;
}

export function calcularEstimativa(tarifa, dados) {
  if (!tarifa || !CAMPOS_TARIFA.every(k => Number.isSafeInteger(tarifa[k]) &&
      tarifa[k] >= 0 && tarifa[k] <= LIMITE_CENTAVOS)) throw new RangeError('tarifa');
  if (!dados || typeof dados.aplicarTaxas !== 'boolean') throw new RangeError('parametros');
  const medidas = Object.fromEntries(CAMPOS_MEDIDA.map(k => [k, decimalInteiro(dados[k], 3, 1_000_000_000)]));
  // As tarifas usam centavos e as medidas, milésimos. Cada linha arredonda meio centavo para cima.
  const linha = (preco, medida) => Number((BigInt(preco) * BigInt(medida) + 500n) / 1000n);
  const parcelas = {
    base: tarifa.base,
    distancia: linha(tarifa.km, medidas.distancia),
    peso: linha(tarifa.kg, medidas.peso),
    volume: linha(tarifa.m3, medidas.volume),
    maoDeObra: linha(tarifa.hora, medidas.horas),
    taxas: dados.aplicarTaxas ? tarifa.taxas : 0
  };
  const subtotal = Object.values(parcelas).reduce((soma, valor) => soma + valor, 0);
  const total = Math.max(tarifa.minimo, subtotal);
  if (!Number.isSafeInteger(total) || total > LIMITE_CENTAVOS) throw new RangeError('total');
  return { medidas, parcelas, subtotal, complementoMinimo: total - subtotal, total };
}
