import { SefazXmlBuilderService } from './sefaz-xml-builder.service';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';

const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '3', ambienteSefaz: '2',
} as any;
const dto = {
  naturezaOperacao: 'VENDA',
  dataEmissao: '2026-12-31T23:30:00-03:00',
  destinatario: {
    cpfCnpj: '12345678909', nome: 'X', logradouro: 'Rua Um', numero: '1', bairro: 'Centro',
    codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100',
  },
  itens: [{
    codigo: 'P1', descricao: 'Produto', ncm: '84713012', cfop: '5102', unidadeComercial: 'UN',
    quantidadeComercial: 2, valorUnitario: 50,
    ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100,
  }],
} as any;
const chave = '35261211222333000181550010000000011123456780';

describe('SefazXmlBuilderService: IBS/CBS', () => {
  const xml = new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(chave, 1, 1, emitente, dto);

  it('coloca IBSCBS no fim de imposto e IBSCBSTot depois de ICMSTot', () => {
    expect(xml).toMatch(/<\/COFINS><IBSCBS>.*<\/IBSCBS><\/imposto>/);
    expect(xml).toMatch(/<\/ICMSTot>\s*<IBSCBSTot>.*<\/IBSCBSTot>\s*<\/total>/);
  });
  it('mantém o instante de emissão e usa a alíquota do mesmo dia', () => {
    expect(xml).toContain('<dhEmi>2026-12-31T23:30:00-03:00</dhEmi>');
    expect(xml).toContain('<pCBS>0.9000</pCBS>');
  });
  it('não soma IBS/CBS em vNF', () => {
    expect(xml).toContain('<vNF>100.00</vNF>');
  });
});
