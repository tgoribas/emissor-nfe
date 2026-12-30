import { buildIcmsItemXml, errosIcms, totalizarIcms } from './icms';

const st = { cest: '2106300', icmsStMva: 40, icmsStBaseCalculo: 140, icmsStAliquota: 18, icmsStValor: 7.2 };
const proprio = { icmsBaseCalculo: 100, icmsAliquota: 18, icmsValorTotal: 18 };
const retido = { icmsStRetidoBaseCalculo: 140, icmsStRetidoAliquota: 18, icmsStRetidoValor: 7.2 };
const xml = (item: any, regime = '3') => buildIcmsItemXml(item, regime);

describe('buildIcmsItemXml', () => {
  it('CST 10: ICMS próprio e ST com MVA', () => {
    expect(xml({ icmsCst: '10', ...proprio, ...st })).toBe(
      '<ICMS><ICMS10><orig>0</orig><CST>10</CST>' +
        '<modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS>' +
        '<modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST>' +
        '</ICMS10></ICMS>',
    );
  });
  it('CST 30: só ST', () => {
    const x = xml({ icmsCst: '30', ...st });
    expect(x).toContain('<ICMS30><orig>0</orig><CST>30</CST><modBCST>');
    expect(x).not.toContain('<vBC>');
  });
  it('CST 60: valores retidos na operação anterior e ICMS efetivo', () => {
    expect(xml({ icmsCst: '60', ...retido, icmsSubstitutoValor: 18,
      icmsEfetivoBaseCalculo: 200, icmsEfetivoAliquota: 18, icmsEfetivoValor: 36 })).toBe(
      '<ICMS><ICMS60><orig>0</orig><CST>60</CST>' +
        '<vBCSTRet>140.00</vBCSTRet><pST>18.0000</pST><vICMSSubstituto>18.00</vICMSSubstituto><vICMSSTRet>7.20</vICMSSTRet>' +
        '<pRedBCEfet>0.0000</pRedBCEfet><vBCEfet>200.00</vBCEfet><pICMSEfet>18.0000</pICMSEfet><vICMSEfet>36.00</vICMSEfet>' +
        '</ICMS60></ICMS>',
    );
  });
  it('CST 60 sem valores retidos', () => {
    expect(xml({ icmsCst: '60' })).toBe('<ICMS><ICMS60><orig>0</orig><CST>60</CST></ICMS60></ICMS>');
  });
  it('CST 70: redução da base própria e da ST', () => {
    const x = xml({ icmsCst: '70', ...proprio, icmsReducaoBaseCalculo: 33.33, ...st, icmsStReducaoBaseCalculo: 10 });
    expect(x).toContain('<modBC>3</modBC><pRedBC>33.3300</pRedBC><vBC>');
    expect(x).toContain('<pMVAST>40.0000</pMVAST><pRedBCST>10.0000</pRedBCST><vBCST>');
  });
  it('CST 90: cada grupo só aparece se informado', () => {
    expect(xml({ icmsCst: '90' })).toBe('<ICMS><ICMS90><orig>0</orig><CST>90</CST></ICMS90></ICMS>');
    expect(xml({ icmsCst: '90', ...st })).toContain('<CST>90</CST><modBCST>');
    expect(xml({ icmsCst: '90', ...proprio, icmsReducaoBaseCalculo: 10 })).toContain('<vBC>100.00</vBC><pRedBC>10.0000</pRedBC><pICMS>');
  });
  it('FCP próprio e da ST', () => {
    const fcp = { fcpPercentual: 2, fcpValor: 2 };
    expect(xml({ icmsCst: '00', ...proprio, ...fcp })).toContain('</vICMS><pFCP>2.0000</pFCP><vFCP>2.00</vFCP></ICMS00>');
    expect(xml({ icmsCst: '10', ...proprio, ...st, ...fcp, fcpBaseCalculo: 100, fcpStBaseCalculo: 140, fcpStPercentual: 2, fcpStValor: 0.8 }))
      .toMatch(/<vBCFCP>100.00<\/vBCFCP><pFCP>2.0000<\/pFCP><vFCP>2.00<\/vFCP><modBCST>.*<vBCFCPST>140.00<\/vBCFCPST><pFCPST>2.0000<\/pFCPST><vFCPST>0.80<\/vFCPST><\/ICMS10>/);
  });
  it('mantém o Simples Nacional', () => {
    expect(xml({}, '1')).toBe('<ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>');
  });
});

describe('totalizarIcms', () => {
  it('soma só o que aparece nos itens', () => {
    const itens = [
      { icmsCst: '10', ...proprio, ...st, fcpStPercentual: 2, fcpStValor: 0.8 },
      { icmsCst: '60', ...proprio, ...st, ...retido, fcpStRetidoPercentual: 2, fcpStRetidoValor: 0.5 },
    ] as any[];
    expect(totalizarIcms(itens, '3')).toEqual({
      vBC: 100, vICMS: 18, vFCP: 0, vBCST: 140, vST: 7.2, vFCPST: 0.8, vFCPSTRet: 0.5,
    });
  });
});

describe('errosIcms', () => {
  it.each([
    [{ icmsCst: '10', ...proprio, ...st }],
    [{ icmsCst: '60', cest: '2106300' }],
    [{ icmsCst: '90' }],
    [{}],
  ])('aceita %j', (item) => {
    expect(errosIcms(item as any, '3')).toEqual([]);
  });
  it.each([
    [{ icmsCst: '51' }, 'icmsCst 51 não é suportado'],
    [{ icmsCst: '60' }, 'cest é obrigatório'],
    [{ icmsCst: '60', cest: '123' }, 'cest deve ter 7 dígitos'],
    [{ icmsCst: '10', cest: '2106300' }, 'envie icmsStBaseCalculo, icmsStAliquota e icmsStValor'],
    [{ icmsCst: '10', ...st, icmsStMva: undefined }, 'envie icmsStModBc'],
    [{ icmsCst: '10', ...st, icmsStModBc: '4', icmsStMva: undefined }, 'icmsStMva'],
    [{ icmsCst: '10', ...st, icmsStModBc: '6' }, 'icmsStMva'],
    [{ icmsCst: '60', cest: '2106300', icmsStRetidoValor: 1 }, 'icmsStRetidoBaseCalculo, icmsStRetidoAliquota e icmsStRetidoValor'],
    [{ icmsCst: '00', icmsStValor: 5 }, 'não admite ICMS-ST'],
    [{ icmsCst: '00', fcpValor: 2 }, 'envie juntos fcpPercentual e fcpValor'],
    [{ icmsCst: '20', fcpPercentual: 2, fcpValor: 2 }, 'envie juntos fcpBaseCalculo, fcpPercentual e fcpValor'],
    [{ icmsCst: '10', ...st, fcpStValor: 2 }, 'fcpStBaseCalculo, fcpStPercentual e fcpStValor'],
    [{ icmsCst: '60', cest: '2106300', fcpStRetidoPercentual: 2 }, 'fcpStRetidoValor'],
    [{ icmsCst: '40', fcpPercentual: 2, fcpValor: 2 }, 'não admite FCP'],
    [{ icmsCst: '90', icmsStBaseCalculo: 1, icmsStAliquota: 18, icmsStValor: 1, icmsStMva: 40 }, 'cest é obrigatório'],
  ])('recusa %j', (item, motivo) => {
    expect(errosIcms(item as any, '3').join(' | ')).toContain(motivo);
  });
  it('aceita o CSOSN 500 sem valores', () => {
    expect(errosIcms({ icmsCst: '500' } as any, '1')).toEqual([]);
  });
});

describe('Simples Nacional (CSOSN)', () => {
  it.each([
    ['102', '<ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>'],
    ['103', '<ICMS><ICMSSN102><orig>0</orig><CSOSN>103</CSOSN></ICMSSN102></ICMS>'],
    ['300', '<ICMS><ICMSSN102><orig>0</orig><CSOSN>300</CSOSN></ICMSSN102></ICMS>'],
    ['400', '<ICMS><ICMSSN102><orig>0</orig><CSOSN>400</CSOSN></ICMSSN102></ICMS>'],
    ['500', '<ICMS><ICMSSN500><orig>0</orig><CSOSN>500</CSOSN></ICMSSN500></ICMS>'],
    ['900', '<ICMS><ICMSSN900><orig>0</orig><CSOSN>900</CSOSN></ICMSSN900></ICMS>'],
  ])('%s sai no grupo do schema', (icmsCst, esperado) => {
    expect(xml({ icmsCst }, '1')).toBe(esperado);
    expect(errosIcms({ icmsCst } as any, '1')).toEqual([]);
  });
  it('101 leva o crédito do adquirente', () => {
    const item = { icmsCst: '101', icmsPercentualCreditoSn: 1.25, icmsValorCreditoSn: 1.25 };
    expect(errosIcms(item as any, '1')).toEqual([]);
    expect(xml(item, '1')).toBe(
      '<ICMS><ICMSSN101><orig>0</orig><CSOSN>101</CSOSN><pCredSN>1.2500</pCredSN><vCredICMSSN>1.25</vCredICMSSN></ICMSSN101></ICMS>',
    );
    expect(errosIcms({ icmsCst: '101' } as any, '1')[0]).toContain('icmsPercentualCreditoSn');
  });
  it.each(['201', '202', '203', '00', '60'])('recusa %s com os valores aceitos', (icmsCst) => {
    expect(errosIcms({ icmsCst } as any, '1')[0]).toContain('use 101, 102, 103, 300, 400, 500, 900');
  });
  it('recusa o crédito fora do 101', () => {
    expect(errosIcms({ icmsCst: '102', icmsValorCreditoSn: 1 } as any, '1')[0]).toContain('só são aceitos');
    expect(errosIcms({ icmsCst: '00', icmsValorCreditoSn: 1 } as any, '3')[0]).toContain('só são aceitos');
  });
});
