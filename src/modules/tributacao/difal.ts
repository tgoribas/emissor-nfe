import { ItemNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import type { Operacao } from '../nota-fiscal/validacao/operacao';

type OperacaoDifal = Omit<Operacao, 'indPres'>;

const SUL_SUDESTE_EXCETO_ES = ['PR', 'RS', 'SC', 'MG', 'RJ', 'SP'];
const ORIGEM_IMPORTADA = ['1', '2', '3', '8'];
/** Isento, imune ou não tributado: a SEFAZ não exige o DIFAL (regra NA01-20). */
const SEM_DIFAL = ['40', '41', '103', '300', '400'];

const informado = (valor?: number) => valor !== undefined && valor !== null;
const dec = (tag: string, valor: number, casas = 2) => `<${tag}>${Number(valor).toFixed(casas)}</${tag}>`;

/** Venda interestadual (6.1xx, 6.40x e 6.551). Remessas e retornos têm exceções próprias na SEFAZ. */
export const ehVendaInterestadual = (cfop: string) => /^6(1\d\d|40\d|551)$/.test(cfop.replace(/\D/g, ''));

export function aliquotaInterestadual(ufOrigem: string, ufDestino: string, origem = '0'): number {
  if (ORIGEM_IMPORTADA.includes(origem)) return 4;
  const reduzida = SUL_SUDESTE_EXCETO_ES.includes(ufOrigem) && !SUL_SUDESTE_EXCETO_ES.includes(ufDestino);
  return reduzida ? 7 : 12;
}

export function temDifal(item: ItemNfeDto): boolean {
  return [
    item.icmsAliquotaInternaUfDestino,
    item.icmsBaseCalculoUfDestino,
    item.icmsValorUfDestino,
    item.fcpPercentualUfDestino,
    item.fcpValorUfDestino,
  ].some((valor) => Number(valor) > 0);
}

/** Grupo det/imposto/ICMSUFDest. Desde 2019 a diferença vai toda para a UF de destino. */
export function buildDifalItemXml(item: ItemNfeDto, op: Pick<Operacao, 'ufOrigem' | 'ufDestino'>): string {
  if (!temDifal(item)) return '';
  const temFcp = Number(item.fcpPercentualUfDestino) > 0;
  return (
    '<ICMSUFDest>' +
    dec('vBCUFDest', item.icmsBaseCalculoUfDestino) +
    (temFcp ? dec('vBCFCPUFDest', item.fcpBaseCalculoUfDestino) + dec('pFCPUFDest', item.fcpPercentualUfDestino, 4) : '') +
    dec('pICMSUFDest', item.icmsAliquotaInternaUfDestino, 4) +
    dec('pICMSInter', aliquotaInterestadual(op.ufOrigem, op.ufDestino, item.origem)) +
    dec('pICMSInterPart', 100) +
    (temFcp ? dec('vFCPUFDest', item.fcpValorUfDestino) : '') +
    dec('vICMSUFDest', item.icmsValorUfDestino) +
    dec('vICMSUFRemet', 0) +
    '</ICMSUFDest>'
  );
}

/** Problemas de DIFAL do item que a SEFAZ recusaria (regras do grupo NA). */
export function errosDifal(item: ItemNfeDto, op: OperacaoDifal, regime?: string): string[] {
  const aplicavel = op.idDest === '2' && op.indFinal === '1' && op.indIEDest === '9';

  if (!temDifal(item)) {
    const exigido =
      aplicavel &&
      op.tpNF === '1' &&
      op.finNFe === '1' &&
      regime !== '1' &&
      !SEM_DIFAL.includes(item.icmsCst || '00') &&
      ehVendaInterestadual(item.cfop);
    return exigido
      ? [
          'informe o DIFAL (icmsBaseCalculoUfDestino, icmsAliquotaInternaUfDestino e icmsValorUfDestino): ' +
            'venda para consumidor final não contribuinte de outra UF',
        ]
      : [];
  }
  if (!aplicavel) {
    return ['DIFAL só é aceito em operação com outra UF para consumidor final não contribuinte'];
  }

  const erros: string[] = [];
  if (![item.icmsBaseCalculoUfDestino, item.icmsAliquotaInternaUfDestino, item.icmsValorUfDestino].every(informado)) {
    erros.push('envie juntos icmsBaseCalculoUfDestino, icmsAliquotaInternaUfDestino e icmsValorUfDestino');
  }
  if (informado(item.icmsPercentualPartilha) && Number(item.icmsPercentualPartilha) !== 100) {
    erros.push('icmsPercentualPartilha deve ser 100 (ou não ser enviado)');
  }
  if (Number(item.icmsValorUfRemetente) > 0) {
    erros.push('icmsValorUfRemetente deve ser zero: o DIFAL vai todo para a UF de destino');
  }

  const percentual = Number(item.fcpPercentualUfDestino || 0);
  if (percentual > 0 || Number(item.fcpValorUfDestino) > 0) {
    if (!percentual || !informado(item.fcpBaseCalculoUfDestino) || !informado(item.fcpValorUfDestino)) {
      erros.push('envie juntos fcpBaseCalculoUfDestino, fcpPercentualUfDestino e fcpValorUfDestino');
    } else {
      const esperado = (Number(item.fcpBaseCalculoUfDestino) * percentual) / 100;
      if (Math.abs(esperado - Number(item.fcpValorUfDestino)) > 0.0151) {
        erros.push(`fcpValorUfDestino (${item.fcpValorUfDestino}) difere do esperado (${esperado.toFixed(2)})`);
      }
    }
  }
  return erros;
}
