import { arredondar } from '../../tributacao/ibs-cbs.calculator';
import { totalizarIcms } from '../../tributacao/icms';
import { EmitirNfeDto, ItemNfeDto } from '../dto/emitir-nfe.dto';

export const valorProduto = (item: ItemNfeDto) =>
  arredondar(
    item.valorTotalBruto !== undefined
      ? Number(item.valorTotalBruto)
      : Number(item.quantidadeComercial) * Number(item.valorUnitario),
    2,
  );

/** Valor total da nota (vNF): o informado em valorTotalNfe ou o calculado. */
export function valorNota(dto: EmitirNfeDto, regimeTributario?: string): number {
  if (dto.valorTotalNfe !== undefined) return Number(dto.valorTotalNfe);
  const somar = (valor: (item: ItemNfeDto) => number) =>
    dto.itens.reduce((total, item) => total + Number(valor(item) || 0), 0);
  const icms = totalizarIcms(dto.itens, regimeTributario);
  return (
    somar(valorProduto) +
    Number(dto.valorFrete || 0) +
    Number(dto.valorSeguro || 0) +
    somar((item) => item.ipiValor) +
    somar((item) => item.ipiDevolvidoValor) +
    Number(dto.valorOutrasDespesas || 0) +
    icms.vST +
    icms.vFCPST -
    Number(dto.valorDesconto || 0)
  );
}
