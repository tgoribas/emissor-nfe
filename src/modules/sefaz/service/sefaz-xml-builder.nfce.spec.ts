import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { SefazXmlBuilderService } from './sefaz-xml-builder.service';

const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '1', ambienteSefaz: '2',
} as any;
const item = {
  codigo: 'P1', descricao: 'Café', ncm: '09012100', cfop: '5102', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 10, icmsCst: '102',
};
const chave = '35261211222333000181650010000000011123456788';
const gerar = (extra = {}, emit = {}, csc?: any) =>
  new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(
    chave, 1, 1, { ...emitente, ...emit }, { modelo: '65', naturezaOperacao: 'VENDA', itens: [item, item], ...extra } as any, csc,
  );

describe('XML da NFC-e', () => {
  const xml = gerar();
  it('sai com os valores fixos do modelo 65', () => {
    expect(xml).toContain('<mod>65</mod>');
    expect(xml).toContain('<tpImp>4</tpImp>');
    expect(xml).toMatch(/<finNFe>1<\/finNFe>\s*<indFinal>1<\/indFinal>\s*<indPres>1<\/indPres>/);
    expect(xml).toContain('<idDest>1</idDest>');
    expect(xml).toContain('<modFrete>9</modFrete>');
  });
  it('não tem data de saída, destinatário nem cobrança', () => {
    expect(xml).not.toMatch(/<dhSaiEnt>|<dest>|<cobr>/);
  });
  it('em homologação, só o primeiro item leva a descrição exigida', () => {
    expect(xml.match(/<xProd>.*<\/xProd>/g)).toEqual([
      '<xProd>NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xProd>',
      '<xProd>Café</xProd>',
    ]);
    expect(gerar({}, { ambienteSefaz: '1' })).not.toContain('HOMOLOGACAO');
  });
  it('infNFeSupl vem depois de infNFe, com QR Code versão 3 sem CSC e 2 com CSC', () => {
    expect(xml).toMatch(/<\/infNFe>\s*<infNFeSupl><qrCode>https:.*\|3\|2<\/qrCode><urlChave>.*<\/urlChave><\/infNFeSupl>\s*<\/NFe>$/);
    expect(gerar({}, {}, { id: '000001', token: 'A'.repeat(36) })).toMatch(/\|2\|2\|1\|[A-F0-9]{40}<\/qrCode>/);
  });
  it('destinatário só com CPF', () => {
    expect(gerar({ destinatario: { cpfCnpj: '123.456.789-09' } })).toMatch(
      /<dest>\s*<CPF>12345678909<\/CPF>\s*<indIEDest>9<\/indIEDest>\s*<\/dest>/,
    );
  });
  it('troco', () => {
    const xmlTroco = gerar({ pagamentos: [{ formaPagamento: '01', valorPagamento: 50 }], valorTroco: 10 });
    expect(xmlTroco).toMatch(/<vPag>50.00<\/vPag>\s*<\/detPag><vTroco>10.00<\/vTroco><\/pag>/);
  });
});
