import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { SefazXmlBuilderService } from './sefaz-xml-builder.service';

const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '3', ambienteSefaz: '2',
} as any;
const item = (extra = {}) => ({
  codigo: 'P1', descricao: 'Produto', ncm: '84713012', cfop: '5102', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 50, ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra,
});
const gerar = (extra = {}, itens: any[] = [item()], uf = 'SP') =>
  new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(
    '35261211222333000181550010000000011123456788', 1, 1, emitente,
    {
      naturezaOperacao: 'VENDA', dataEmissao: '2026-12-29T10:00:00-03:00',
      destinatario: {
        cpfCnpj: '12345678909', nome: 'Cliente', logradouro: 'Rua Um', numero: '1', bairro: 'Centro',
        codigoMunicipioIbge: '3550308', uf, cep: '01310100',
      },
      itens, ...extra,
    } as any,
  );
const st = {
  cfop: '5401', icmsCst: '10', cest: '2106300', icmsBaseCalculo: 100, icmsAliquota: 18, icmsValorTotal: 18,
  icmsStMva: 40, icmsStBaseCalculo: 140, icmsStAliquota: 18, icmsStValor: 7.2,
  fcpStBaseCalculo: 140, fcpStPercentual: 2, fcpStValor: 2.8,
};

it('ICMS-ST entra nos totais, no valor da nota e no pagamento', () => {
  const xml = gerar({}, [item(st), item()]);
  expect(xml).toMatch(/<NCM>84713012<\/NCM>\s*<CEST>2106300<\/CEST>/);
  expect(xml).toMatch(/<vBCST>140.00<\/vBCST>\s*<vST>7.20<\/vST>\s*<vFCPST>2.80<\/vFCPST>/);
  expect(xml).toContain('<vNF>210.00</vNF>');
  expect(xml).toContain('<vPag>210.00</vPag>');
});

it('venda interestadual a consumidor leva o DIFAL ao item e aos totais, sem mudar o valor da nota', () => {
  const xml = gerar({}, [item({
    cfop: '6108', icmsBaseCalculo: 100, icmsAliquota: 12, icmsValorTotal: 12,
    icmsBaseCalculoUfDestino: 100, icmsAliquotaInternaUfDestino: 18, icmsValorUfDestino: 6,
  })], 'MG');
  expect(xml).toContain('<pICMSInter>12.00</pICMSInter>');
  expect(xml).toMatch(/<\/COFINS><ICMSUFDest>.*<\/ICMSUFDest><IBSCBS>/);
  expect(xml.match(/<vICMSUFDest>6.00<\/vICMSUFDest>/g)).toHaveLength(2);
  expect(xml).toContain('<vNF>100.00</vNF>');
});

it('venda em marketplace identifica o intermediador', () => {
  const xml = gerar({
    presencaComprador: '2', indicadorIntermediador: '1',
    intermediador: { cnpj: '11.222.333/0001-81', identificador: 'loja & cia' },
    pagamentos: [{ formaPagamento: '99', descricaoPagamento: 'Carteira', valorPagamento: 100 }],
    informacoesComplementares: 'x',
  });
  expect(xml).toMatch(/<indPres>2<\/indPres>\s*<indIntermed>1<\/indIntermed>\s*<procEmi>/);
  expect(xml).toMatch(/<\/pag>\s*<infIntermed><CNPJ>11222333000181<\/CNPJ><idCadIntTran>loja &amp; cia<\/idCadIntTran><\/infIntermed>\s*<infAdic>/);
  expect(xml).toMatch(/<tPag>99<\/tPag>\s*<xPag>Carteira<\/xPag>\s*<vPag>/);
});

it('valida a operação também na prévia', () => {
  expect(() => gerar({ presencaComprador: '2' })).toThrow();
});
