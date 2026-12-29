const centavos = (valor: number) => Math.round(Number((valor * 100).toFixed(6)));

/**
 * Divide um valor na proporção dos pesos, com 2 casas. A soma das partes é exatamente o total.
 * Se todos os pesos são zero, o valor fica na primeira posição.
 */
export function ratear(total: number, pesos: number[]): number[] {
  const somaPesos = pesos.reduce((soma, peso) => soma + peso, 0);
  let pesoAcumulado = 0;
  let distribuido = 0;
  return pesos.map((peso) => {
    pesoAcumulado += peso;
    const acumulado = centavos(somaPesos ? (total * pesoAcumulado) / somaPesos : total);
    const parte = acumulado - distribuido;
    distribuido = acumulado;
    return parte / 100;
  });
}
