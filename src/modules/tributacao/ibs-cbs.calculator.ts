import { ItemNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import { ClassificacaoTributaria, obterClassificacao } from './classificacao-tributaria';
import { obterAliquotas } from './aliquotas-ibs-cbs';

export interface TributoCalculado {
  aliquota: number;
  reducao?: number;
  aliquotaEfetiva: number;
  valor: number;
}

export interface IbsCbsItem {
  classificacao: ClassificacaoTributaria;
  /** Ausente quando o CST não admite o grupo gIBSCBS (ex.: 410). */
  tributacao?: {
    baseCalculo: number;
    ibsUf: TributoCalculado;
    ibsMun: TributoCalculado;
    cbs: TributoCalculado;
    valorIbs: number;
  };
}

export function arredondar(valor: number, casas: number): number {
  const fator = 10 ** casas;
  return Math.round(Number((valor * fator).toFixed(6))) / fator;
}

function calcularTributo(
  base: number,
  aliquota: number,
  classificacao: ClassificacaoTributaria,
  percentualReducao: number,
): TributoCalculado {
  const reducao = classificacao.reducaoAliquota ? percentualReducao : undefined;
  const aliquotaEfetiva = arredondar(aliquota * (1 - (reducao ?? 0) / 100), 4);
  return { aliquota, reducao, aliquotaEfetiva, valor: arredondar((base * aliquotaEfetiva) / 100, 2) };
}

function conferir(nome: string, informado: number | undefined, esperado: number, tolerancia: number) {
  if (informado !== undefined && Math.abs(informado - esperado) > tolerancia + 1e-9) {
    throw new Error(`${nome} informado (${informado}) difere do esperado (${esperado})`);
  }
}

/**
 * Calcula IBS/CBS do item. `dataEmissao` é o dia fiscal (AAAA-MM-DD) usado em dhEmi.
 * `anoMesOrigem` (AAAA-MM) é o da nota referenciada em complementar e devolução.
 */
export function calcularIbsCbsItem(
  item: ItemNfeDto,
  dataEmissao: string,
  finalidade: string,
  anoMesOrigem?: string,
): IbsCbsItem {
  const classificacao = obterClassificacao(
    item.ibsCbsClassificacaoTributaria,
    item.ibsCbsCst,
    dataEmissao,
  );
  if (!classificacao.exigeTributacao) return { classificacao };

  const base = item.ibsCbsBaseCalculo;
  if (base === undefined || base < 0) {
    throw new Error(`ibsCbsBaseCalculo é obrigatório para o cClassTrib ${classificacao.codigo}`);
  }

  // Complementar e devolução seguem a nota de origem; nas demais a alíquota é a da tabela.
  const segueOrigem = finalidade === '2' || finalidade === '4';
  // Antes de 2026 não havia IBS/CBS: vale a data de emissão.
  const padrao = obterAliquotas(anoMesOrigem >= '2026' ? anoMesOrigem : dataEmissao);
  const aliquota = (nome: string, informada: number | undefined, tabela: number) => {
    if (segueOrigem) return informada ?? tabela;
    conferir(nome, informada, tabela, 0);
    return tabela;
  };

  const pUf = aliquota('ibsUfAliquota', item.ibsUfAliquota, padrao.ibsUf);
  const pMun = aliquota('ibsMunAliquota', item.ibsMunAliquota, padrao.ibsMun);
  const pCbs = aliquota('cbsAliquota', item.cbsAliquota, padrao.cbs);

  const ibsUf = calcularTributo(base, pUf, classificacao, classificacao.reducaoIbs);
  const ibsMun = calcularTributo(base, pMun, classificacao, classificacao.reducaoIbs);
  const cbs = calcularTributo(base, pCbs, classificacao, classificacao.reducaoCbs);
  conferir('ibsUfValor', item.ibsUfValor, ibsUf.valor, 0.01);
  conferir('ibsMunValor', item.ibsMunValor, ibsMun.valor, 0.01);
  conferir('cbsValor', item.cbsValor, cbs.valor, 0.01);

  return {
    classificacao,
    tributacao: { baseCalculo: base, ibsUf, ibsMun, cbs, valorIbs: arredondar(ibsUf.valor + ibsMun.valor, 2) },
  };
}
