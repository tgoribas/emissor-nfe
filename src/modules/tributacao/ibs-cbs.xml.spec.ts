import { calcularIbsCbsItem } from './ibs-cbs.calculator';
import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from './ibs-cbs.xml';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('XML', () => {
  it('monta o item na ordem do leiaute', () => {
    const xml = buildIbsCbsItemXml(calcularIbsCbsItem(item(), '2026-12-28', '1'));
    expect(xml).toBe(
      '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>100.00</vBC>' +
        '<gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.10</vIBSUF></gIBSUF>' +
        '<gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS>' +
        '<gCBS><pCBS>0.9000</pCBS><vCBS>0.90</vCBS></gCBS></gIBSCBS></IBSCBS>',
    );
  });
  it('informa indDoacao quando a tabela exige', () => {
    const r = calcularIbsCbsItem(
      { ibsCbsClassificacaoTributaria: '410003' } as any, '2026-12-28', '1');
    expect(buildIbsCbsItemXml(r)).toContain('<cClassTrib>410003</cClassTrib><indDoacao>1</indDoacao>');
  });
  it('soma os valores já arredondados dos itens', () => {
    const itens = [33.33, 33.33, 33.34].map((b) =>
      calcularIbsCbsItem(item({ ibsCbsBaseCalculo: b }), '2026-12-28', '1'));
    const xml = buildIbsCbsTotalXml([...itens, undefined]);
    expect(xml).toContain('<vBCIBSCBS>100.00</vBCIBSCBS>');
    expect(xml).toContain('<vCBS>0.90</vCBS>');
    expect(xml).toContain('<vIBS>0.09</vIBS>');
  });
  it('omite o total quando nenhum item tem IBSCBS', () => {
    expect(buildIbsCbsTotalXml([undefined])).toBe('');
  });
});
