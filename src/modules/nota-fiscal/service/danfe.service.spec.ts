import { incluirLocais } from './danfe.service';

const entrega =
  '<entrega><CPF>11144477735</CPF><xNome>Bia &amp; Cia</xNome><xLgr>Rua Dois</xLgr><nro>9</nro><xCpl>Ap 1</xCpl>' +
  '<xBairro>Centro</xBairro><cMun>3106200</cMun><xMun>Belo Horizonte</xMun><UF>MG</UF><CEP>30130002</CEP></entrega>';
const texto = 'Local de entrega: Bia &amp; Cia, Rua Dois, 9, Ap 1, Centro, Belo Horizonte/MG, CEP 30130002';

describe('incluirLocais', () => {
  it('sem entrega, não altera o XML', () => {
    const xml = '<NFe><infNFe><dest/></infNFe></NFe>';
    expect(incluirLocais(xml)).toBe(xml);
  });
  it('põe o endereço nas informações complementares do DANFE', () => {
    expect(incluirLocais(`<infNFe>${entrega}</infNFe>`)).toBe(
      `<infNFe>${entrega}<infAdic><infCpl>${texto}</infCpl></infAdic></infNFe>`,
    );
  });
  it('faz o mesmo com o local de retirada', () => {
    const retirada = entrega.replace(/entrega>/g, 'retirada>');
    expect(incluirLocais(`<infNFe>${retirada}</infNFe>`)).toContain(`<infCpl>${texto.replace('entrega', 'retirada')}</infCpl>`);
  });
  it('preserva os textos que a nota já tem', () => {
    expect(incluirLocais(`<infNFe>${entrega}<infAdic><infCpl>Pedido $1</infCpl></infAdic></infNFe>`)).toContain(
      `<infCpl>${texto} | Pedido $1</infCpl>`,
    );
    expect(incluirLocais(`<infNFe>${entrega}<infAdic><infAdFisco>x</infAdFisco></infAdic></infNFe>`)).toContain(
      `<infAdFisco>x</infAdFisco><infCpl>${texto}</infCpl></infAdic>`,
    );
  });
});
