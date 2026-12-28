export interface AliquotasIbsCbs {
  ibsUf: number;
  ibsMun: number;
  cbs: number;
}

/**
 * Alíquotas padrão por ano de emissão.
 * 2026: LC 214/2025, arts. 343 e 346. 2027: art. 344 e Informe Técnico 2026.002 v2.00.
 */
const ALIQUOTAS: Record<string, AliquotasIbsCbs> = {
  '2026': { ibsUf: 0.1, ibsMun: 0, cbs: 0.9 },
  '2027': { ibsUf: 0.05, ibsMun: 0.05, cbs: 10.4 },
};

export function obterAliquotas(dataEmissao: string): AliquotasIbsCbs {
  const ano = dataEmissao.slice(0, 4);
  const aliquotas = ALIQUOTAS[ano];
  if (!aliquotas) throw new Error(`Alíquotas de IBS/CBS não cadastradas para ${ano}`);
  return aliquotas;
}
