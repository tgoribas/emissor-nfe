import { calcularDvChave } from '../../../common/utils/chave-acesso.util';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { SefazXmlBuilderService } from './sefaz-xml-builder.service';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;
const propria = comDv('3526121122233300018155001000000001112345678');
const fornecedor = comDv('3526124455566600018155001000000001112345678');
const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '3', ambienteSefaz: '2',
} as any;
const item = (extra = {}) => ({
  codigo: 'P1', descricao: 'Produto', ncm: '84713012', cfop: '5202', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 50, ...extra,
});
const gerar = (extra = {}, itens: any[] = [item()]) =>
  new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(
    comDv('3526121122233300018155001000000002112345678'), 2, 1, emitente,
    {
      naturezaOperacao: 'DEVOLUCAO', dataEmissao: '2026-12-29T10:00:00-03:00', finalidadeEmissao: '4',
      destinatario: {
        cpfCnpj: '44555666000181', nome: 'Fornecedor', logradouro: 'Rua Um', numero: '1', bairro: 'Centro',
        codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100',
      },
      itens, ...extra,
    } as any,
  );

describe('SefazXmlBuilderService: nota de origem', () => {
  it('põe a chave da nota no fim de ide', () => {
    expect(gerar({ chaveNotaReferenciada: fornecedor })).toMatch(
      new RegExp(`</verProc>\\s*<NFref><refNFe>${fornecedor}</refNFe></NFref>\\s*</ide>`),
    );
  });
  it('põe a chave do item no fim de det', () => {
    const xml = gerar({}, [item({ chaveNotaReferenciada: fornecedor, numeroItemReferenciado: 3 })]);
    expect(xml).toMatch(
      new RegExp(`<DFeReferenciado><chaveAcesso>${fornecedor}</chaveAcesso><nItem>3</nItem></DFeReferenciado>\\s*</det>`),
    );
    expect(xml).not.toContain('<NFref>');
  });
  it('valida a finalidade também na prévia', () => {
    expect(() => gerar()).toThrow();
  });
  it('devolução sai sem pagamento', () => {
    expect(gerar({ chaveNotaReferenciada: fornecedor })).toMatch(
      /<pag>\s*<detPag>\s*<tPag>90<\/tPag>\s*<vPag>0.00<\/vPag>\s*<\/detPag>\s*<\/pag>/,
    );
  });
  it('complementar só de imposto sai sem pagamento e com indPres 0', () => {
    const xml = gerar(
      { finalidadeEmissao: '2', chaveNotaReferenciada: propria },
      [item({ cfop: '5102', quantidadeComercial: 0, valorUnitario: 0, icmsValorTotal: 18 })],
    );
    expect(xml).toContain('<tPag>90</tPag>');
    expect(xml).toContain('<indPres>0</indPres>');
    expect(xml).toContain('<vNF>0.00</vNF>');
    expect(xml).toContain('<vICMS>18.00</vICMS>');
  });
  it('complementar de preço mantém o pagamento informado', () => {
    const xml = gerar(
      { finalidadeEmissao: '2', chaveNotaReferenciada: propria, pagamentos: [{ formaPagamento: '15', valorPagamento: 100 }] },
      [item({ cfop: '5102' })],
    );
    expect(xml).toContain('<tPag>15</tPag>');
  });
});

describe('SefazXmlBuilderService: IPI devolvido', () => {
  const xml = gerar({ chaveNotaReferenciada: fornecedor }, [
    item({ percentualDevolvido: 50, ipiDevolvidoValor: 10, informacoesAdicionais: 'Produto com defeito' }),
  ]);
  it('põe impostoDevol e o motivo depois de imposto', () => {
    expect(xml).toMatch(
      /<\/imposto>\s*<impostoDevol><pDevol>50.00<\/pDevol><IPI><vIPIDevol>10.00<\/vIPIDevol><\/IPI><\/impostoDevol><infAdProd>Produto com defeito<\/infAdProd>/,
    );
  });
  it('soma o IPI devolvido ao total da nota', () => {
    expect(xml).toContain('<vIPIDevol>10.00</vIPIDevol>\n        <vPIS>');
    expect(xml).toContain('<vNF>110.00</vNF>');
  });
});
