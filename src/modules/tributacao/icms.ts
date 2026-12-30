import { ItemNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';

const CST_COM_ICMS_PROPRIO = ['00', '10', '20', '70', '90'];
const CST_COM_ST = ['10', '30', '70', '90'];
const CST_ISENTO = ['40', '41', '50'];
const CST_SUPORTADOS = [...CST_COM_ICMS_PROPRIO, '30', '60', ...CST_ISENTO];
/** CSOSN aceitos e o grupo de cada um: no schema, 103, 300 e 400 saem dentro de ICMSSN102. */
const GRUPO_CSOSN: Record<string, string> = {
  '101': 'ICMSSN101',
  '102': 'ICMSSN102',
  '103': 'ICMSSN102',
  '300': 'ICMSSN102',
  '400': 'ICMSSN102',
  '500': 'ICMSSN500',
  '900': 'ICMSSN900',
};

export interface TotaisIcms {
  vBC: number;
  vICMS: number;
  vFCP: number;
  vBCST: number;
  vST: number;
  vFCPST: number;
  vFCPSTRet: number;
}

const isSimples = (regime?: string) => regime === '1' || regime === '2';
const cstDe = (item: ItemNfeDto) => item.icmsCst || '00';
const csosnDe = (item: ItemNfeDto) => item.icmsCst || '102';
const informado = (valor?: number) => valor !== undefined && valor !== null;
const v = (tag: string, valor?: number) => `<${tag}>${Number(valor || 0).toFixed(2)}</${tag}>`;
const p = (tag: string, valor?: number) => `<${tag}>${Number(valor || 0).toFixed(4)}</${tag}>`;

function fcpXml(sufixo: string, base?: number, percentual?: number, valor?: number, comBase = true): string {
  // A SEFAZ recusa FCP com percentual zero (rejeições 880 e 881)
  if (!percentual) return '';
  return `${comBase ? v(`vBCFCP${sufixo}`, base) : ''}${p(`pFCP${sufixo}`, percentual)}${v(`vFCP${sufixo}`, valor)}`;
}

function proprioXml(item: ItemNfeDto, cst: string): string {
  const modBC = `<modBC>${item.icmsModBc || '3'}</modBC>`;
  const vBC = v('vBC', item.icmsBaseCalculo);
  const pRedBC = p('pRedBC', item.icmsReducaoBaseCalculo);
  let base = modBC + vBC;
  if (cst === '20' || cst === '70') base = modBC + pRedBC + vBC;
  if (cst === '90' && item.icmsReducaoBaseCalculo) base = modBC + vBC + pRedBC;
  const fcp = fcpXml('', item.fcpBaseCalculo, item.fcpPercentual, item.fcpValor, cst !== '00');
  return `${base}${p('pICMS', item.icmsAliquota)}${v('vICMS', item.icmsValorTotal)}${fcp}`;
}

function stXml(item: ItemNfeDto): string {
  return (
    `<modBCST>${item.icmsStModBc || '4'}</modBCST>` +
    (informado(item.icmsStMva) ? p('pMVAST', item.icmsStMva) : '') +
    (item.icmsStReducaoBaseCalculo ? p('pRedBCST', item.icmsStReducaoBaseCalculo) : '') +
    v('vBCST', item.icmsStBaseCalculo) +
    p('pICMSST', item.icmsStAliquota) +
    v('vICMSST', item.icmsStValor) +
    fcpXml('ST', item.fcpStBaseCalculo, item.fcpStPercentual, item.fcpStValor)
  );
}

function retidoXml(item: ItemNfeDto): string {
  const retido = informado(item.icmsStRetidoBaseCalculo)
    ? v('vBCSTRet', item.icmsStRetidoBaseCalculo) +
      p('pST', item.icmsStRetidoAliquota) +
      (informado(item.icmsSubstitutoValor) ? v('vICMSSubstituto', item.icmsSubstitutoValor) : '') +
      v('vICMSSTRet', item.icmsStRetidoValor)
    : '';
  const efetivo = informado(item.icmsEfetivoBaseCalculo)
    ? p('pRedBCEfet', item.icmsEfetivoReducaoBaseCalculo) +
      v('vBCEfet', item.icmsEfetivoBaseCalculo) +
      p('pICMSEfet', item.icmsEfetivoAliquota) +
      v('vICMSEfet', item.icmsEfetivoValor)
    : '';
  const fcp = fcpXml('STRet', item.fcpStRetidoBaseCalculo, item.fcpStRetidoPercentual, item.fcpStRetidoValor);
  return retido + fcp + efetivo;
}

const temProprio = (item: ItemNfeDto, cst: string) =>
  CST_COM_ICMS_PROPRIO.includes(cst) && (cst !== '90' || informado(item.icmsBaseCalculo));
const temSt = (item: ItemNfeDto, cst: string) =>
  CST_COM_ST.includes(cst) && (cst !== '90' || informado(item.icmsStBaseCalculo));

/** Grupo det/imposto/ICMS. */
export function buildIcmsItemXml(item: ItemNfeDto, regime?: string): string {
  const orig = `<orig>${item.origem || '0'}</orig>`;
  if (isSimples(regime)) {
    const csosn = csosnDe(item);
    const grupo = GRUPO_CSOSN[csosn];
    const credito =
      csosn === '101' ? p('pCredSN', item.icmsPercentualCreditoSn) + v('vCredICMSSN', item.icmsValorCreditoSn) : '';
    return `<ICMS><${grupo}>${orig}<CSOSN>${csosn}</CSOSN>${credito}</${grupo}></ICMS>`;
  }
  const cst = cstDe(item);
  const grupo = `ICMS${CST_ISENTO.includes(cst) ? '40' : cst}`;
  const valores =
    (temProprio(item, cst) ? proprioXml(item, cst) : '') +
    (temSt(item, cst) ? stXml(item) : '') +
    (cst === '60' ? retidoXml(item) : '');
  return `<ICMS><${grupo}>${orig}<CST>${cst}</CST>${valores}</${grupo}></ICMS>`;
}

/** Totais de ICMS da nota. Considera só os valores que saem no XML dos itens. */
export function totalizarIcms(itens: ItemNfeDto[], regime?: string): TotaisIcms {
  const t: TotaisIcms = { vBC: 0, vICMS: 0, vFCP: 0, vBCST: 0, vST: 0, vFCPST: 0, vFCPSTRet: 0 };
  if (isSimples(regime)) return t;
  for (const item of itens) {
    const cst = cstDe(item);
    if (temProprio(item, cst)) {
      t.vBC += Number(item.icmsBaseCalculo || 0);
      t.vICMS += Number(item.icmsValorTotal || 0);
      if (item.fcpPercentual) t.vFCP += Number(item.fcpValor || 0);
    }
    if (temSt(item, cst)) {
      t.vBCST += Number(item.icmsStBaseCalculo || 0);
      t.vST += Number(item.icmsStValor || 0);
      if (item.fcpStPercentual) t.vFCPST += Number(item.fcpStValor || 0);
    }
    if (cst === '60' && item.fcpStRetidoPercentual) t.vFCPSTRet += Number(item.fcpStRetidoValor || 0);
  }
  return t;
}

const temCreditoSn = (item: ItemNfeDto) =>
  informado(item.icmsPercentualCreditoSn) || informado(item.icmsValorCreditoSn);
const CREDITO_SO_NO_101 =
  'icmsPercentualCreditoSn e icmsValorCreditoSn só são aceitos no Simples Nacional, com icmsCst 101';

function errosCsosn(item: ItemNfeDto): string[] {
  const csosn = csosnDe(item);
  if (!GRUPO_CSOSN[csosn]) {
    return [`icmsCst ${csosn} não é suportado no Simples Nacional; use ${Object.keys(GRUPO_CSOSN).join(', ')}`];
  }
  if (csosn !== '101') return temCreditoSn(item) ? [CREDITO_SO_NO_101] : [];
  return informado(item.icmsPercentualCreditoSn) && informado(item.icmsValorCreditoSn)
    ? []
    : ['icmsCst 101: envie icmsPercentualCreditoSn e icmsValorCreditoSn'];
}

/** Problemas de ICMS do item que a SEFAZ recusaria. */
export function errosIcms(item: ItemNfeDto, regime?: string): string[] {
  if (isSimples(regime)) return errosCsosn(item);
  const cst = cstDe(item);
  if (temCreditoSn(item)) return [CREDITO_SO_NO_101];
  if (!CST_SUPORTADOS.includes(cst)) {
    return [`icmsCst ${cst} não é suportado; use ${[...CST_SUPORTADOS].sort().join(', ')}`];
  }

  const erros: string[] = [];
  const st = [item.icmsStBaseCalculo, item.icmsStAliquota, item.icmsStValor];
  const retido = [item.icmsStRetidoBaseCalculo, item.icmsStRetidoAliquota, item.icmsStRetidoValor];

  if (item.cest && !/^\d{7}$/.test(item.cest)) erros.push('cest deve ter 7 dígitos, sem pontos');
  if (!item.cest && (['10', '30', '60', '70'].includes(cst) || (cst === '90' && item.icmsStValor))) {
    erros.push(`cest é obrigatório para o icmsCst ${cst}`);
  }

  if (!CST_COM_ST.includes(cst)) {
    if (st.some(informado)) erros.push(`icmsCst ${cst} não admite ICMS-ST; use 10, 30, 70 ou 90`);
  } else if (cst !== '90' || st.some(informado)) {
    if (!st.every(informado)) {
      erros.push(`icmsCst ${cst}: envie icmsStBaseCalculo, icmsStAliquota e icmsStValor`);
    }
    if (!item.icmsStModBc && !informado(item.icmsStMva)) {
      erros.push('envie icmsStModBc, ou icmsStMva se a base usa margem de valor agregado');
    } else if (item.icmsStModBc && (item.icmsStModBc === '4') !== informado(item.icmsStMva)) {
      erros.push('icmsStMva deve ser enviado se, e somente se, icmsStModBc for 4');
    }
  }

  const fcps: [string, number, number, number][] = [
    ['fcp', item.fcpBaseCalculo, item.fcpPercentual, item.fcpValor],
    ['fcpSt', item.fcpStBaseCalculo, item.fcpStPercentual, item.fcpStValor],
    ['fcpStRetido', item.fcpStRetidoBaseCalculo, item.fcpStRetidoPercentual, item.fcpStRetidoValor],
  ];
  const admite = { fcp: CST_COM_ICMS_PROPRIO, fcpSt: CST_COM_ST, fcpStRetido: ['60'] };
  for (const [campo, base, percentual, valor] of fcps) {
    if (!percentual && !valor) continue;
    if (!admite[campo].includes(cst)) {
      erros.push(`icmsCst ${cst} não admite FCP em ${campo}Valor`);
    } else if (campo === 'fcp' && cst === '00') {
      if (!percentual || !informado(valor)) erros.push('envie juntos fcpPercentual e fcpValor');
    } else if (!percentual || !informado(valor) || !informado(base)) {
      erros.push(`envie juntos ${campo}BaseCalculo, ${campo}Percentual e ${campo}Valor`);
    }
  }

  if (cst === '60' && retido.some(informado) && !retido.every(informado)) {
    erros.push('envie juntos icmsStRetidoBaseCalculo, icmsStRetidoAliquota e icmsStRetidoValor');
  }
  return erros;
}
