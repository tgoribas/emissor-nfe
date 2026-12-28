import { arredondar, IbsCbsItem, TributoCalculado } from './ibs-cbs.calculator';

const v = (n: number) => n.toFixed(2);
const p = (n: number) => n.toFixed(4);

function gRed(t: TributoCalculado): string {
  return t.reducao === undefined
    ? ''
    : `<gRed><pRedAliq>${p(t.reducao)}</pRedAliq><pAliqEfet>${p(t.aliquotaEfetiva)}</pAliqEfet></gRed>`;
}

/** Grupo det/imposto/IBSCBS (UB12). */
export function buildIbsCbsItemXml(item?: IbsCbsItem): string {
  if (!item) return '';
  const { classificacao: c, tributacao: t } = item;
  const doacao = c.exigeIndDoacao ? '<indDoacao>1</indDoacao>' : '';
  const grupo = t
    ? `<gIBSCBS><vBC>${v(t.baseCalculo)}</vBC>` +
      `<gIBSUF><pIBSUF>${p(t.ibsUf.aliquota)}</pIBSUF>${gRed(t.ibsUf)}<vIBSUF>${v(t.ibsUf.valor)}</vIBSUF></gIBSUF>` +
      `<gIBSMun><pIBSMun>${p(t.ibsMun.aliquota)}</pIBSMun>${gRed(t.ibsMun)}<vIBSMun>${v(t.ibsMun.valor)}</vIBSMun></gIBSMun>` +
      `<vIBS>${v(t.valorIbs)}</vIBS>` +
      `<gCBS><pCBS>${p(t.cbs.aliquota)}</pCBS>${gRed(t.cbs)}<vCBS>${v(t.cbs.valor)}</vCBS></gCBS></gIBSCBS>`
    : '';
  return `<IBSCBS><CST>${c.cst}</CST><cClassTrib>${c.codigo}</cClassTrib>${doacao}${grupo}</IBSCBS>`;
}

/** Grupo total/IBSCBSTot (W34): obrigatório se algum item tiver IBSCBS. */
export function buildIbsCbsTotalXml(itens: (IbsCbsItem | undefined)[]): string {
  if (!itens.some(Boolean)) return '';
  const tributados = itens.flatMap((i) => (i?.tributacao ? [i.tributacao] : []));
  const soma = (campo: (t: (typeof tributados)[number]) => number) =>
    v(arredondar(tributados.reduce((total, t) => total + campo(t), 0), 2));

  return (
    `<IBSCBSTot><vBCIBSCBS>${soma((t) => t.baseCalculo)}</vBCIBSCBS>` +
    `<gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>${soma((t) => t.ibsUf.valor)}</vIBSUF></gIBSUF>` +
    `<gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>${soma((t) => t.ibsMun.valor)}</vIBSMun></gIBSMun>` +
    `<vIBS>${soma((t) => t.valorIbs)}</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>` +
    `<gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>${soma((t) => t.cbs.valor)}</vCBS>` +
    `<vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot>`
  );
}
