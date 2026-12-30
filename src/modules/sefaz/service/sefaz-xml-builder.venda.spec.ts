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

it('entrega em outra UF define o destino da operação e o DIFAL', () => {
  const xml = gerar({
    entrega: {
      nome: 'Bia & Cia', cpfCnpj: '111.444.777-35', logradouro: 'Rua Dois', numero: '9', complemento: 'Ap 1', bairro: 'Centro',
      codigoMunicipioIbge: '2927408', municipio: 'Salvador', uf: 'BA', cep: '40020-000', telefone: '(71) 3333-4444',
    },
  }, [item({
    cfop: '6108', icmsBaseCalculo: 100, icmsAliquota: 7, icmsValorTotal: 7,
    icmsBaseCalculoUfDestino: 100, icmsAliquotaInternaUfDestino: 20.5, icmsValorUfDestino: 13.5,
  })]);
  expect(xml).toContain('<idDest>2</idDest>');
  expect(xml).toContain('<pICMSInter>7.00</pICMSInter>');
  expect(xml).toMatch(/<\/dest>\s*<entrega><CPF>11144477735<\/CPF><xNome>Bia &amp; Cia<\/xNome><xLgr>Rua Dois<\/xLgr><nro>9<\/nro><xCpl>Ap 1<\/xCpl><xBairro>Centro<\/xBairro><cMun>2927408<\/cMun><xMun>Salvador<\/xMun><UF>BA<\/UF><CEP>40020000<\/CEP><cPais>1058<\/cPais><xPais>Brasil<\/xPais><fone>7133334444<\/fone><\/entrega>\s*<det /);
});

it('entrega sem documento usa o do comprador, sem nome', () => {
  const xml = gerar({
    entrega: { logradouro: 'Rua Dois', numero: '9', bairro: 'Centro', codigoMunicipioIbge: '3550308', municipio: 'São Paulo', uf: 'SP', cep: '01310100' },
  });
  expect(xml).toContain('<entrega><CPF>12345678909</CPF><xLgr>');
  expect(xml).toContain('<idDest>1</idDest>');
});

it('valida a operação também na prévia', () => {
  expect(() => gerar({ presencaComprador: '2' })).toThrow();
});

it('PIX e cartão levam o grupo card; boleto não', () => {
  const xml = gerar({
    pagamentos: [
      { formaPagamento: '17', valorPagamento: 40 },
      {
        formaPagamento: '03', valorPagamento: 30, tipoIntegracao: '1', bandeira: '01',
        cnpjInstituicaoPagamento: '11.222.333/0001-81', codigoAutorizacao: 'A1',
      },
      { formaPagamento: '15', valorPagamento: 30 },
    ],
  });
  expect(xml).toMatch(/<vPag>40.00<\/vPag>\s*<card><tpIntegra>2<\/tpIntegra><\/card>\s*<\/detPag>/);
  expect(xml).toContain('<card><tpIntegra>1</tpIntegra><CNPJ>11222333000181</CNPJ><tBand>01</tBand><cAut>A1</cAut></card>');
  expect(xml.match(/<card>/g)).toHaveLength(2);
});

it('troca o travessão e usa o município do emitente', () => {
  const builder = new SefazXmlBuilderService(new IbsCbsService());
  const dto = {
    naturezaOperacao: 'VENDA – BALCÃO', dataEmissao: '2026-12-29T10:00:00-03:00', itens: [item()],
    destinatario: { cpfCnpj: '12345678909', nome: 'C', logradouro: 'R', numero: '1', bairro: 'C', codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100' },
  } as any;
  const xml = builder.buildNfeXml('35261211222333000181550010000000011123456788', 1, 1,
    { ...emitente, razaoSocial: 'TESTE LTDA – EPP', municipio: 'Jacareí' }, dto);
  expect(xml).toContain('<natOp>VENDA - BALCÃO</natOp>');
  expect(xml).toContain('<xNome>TESTE LTDA - EPP</xNome>');
  expect(xml).toMatch(/<cMun>3550308<\/cMun>\s*<xMun>Jacareí<\/xMun>/);
});

it('recusa texto sem substituto', () => {
  expect(() => gerar({ informacoesComplementares: 'Obrigado 🎁' })).toThrow();
});
