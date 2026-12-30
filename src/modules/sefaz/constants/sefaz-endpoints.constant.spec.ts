import { SefazServicoEnum } from '../enum/sefaz-servico.enum';
import { getSefazEndpoint } from './sefaz-endpoints.constant';

const { AUTORIZACAO, CONSULTA_PROTOCOLO, RECEPCAO_EVENTO } = SefazServicoEnum;

describe('getSefazEndpoint', () => {
  const { NODE_ENV } = process.env;
  afterEach(() => {
    delete process.env.SEFAZ_URL_TESTE;
    process.env.NODE_ENV = NODE_ENV;
  });

  it('sem modelo, continua na NF-e', () => {
    expect(getSefazEndpoint('1', 'SP', AUTORIZACAO)).toBe('https://nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx');
  });
  it.each([
    ['SP', '1', AUTORIZACAO, 'https://nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx'],
    ['MG', '2', CONSULTA_PROTOCOLO, 'https://hnfce.fazenda.mg.gov.br/nfce/services/NFeConsultaProtocolo4'],
    ['mt', '1', CONSULTA_PROTOCOLO, 'https://nfce.sefaz.mt.gov.br/nfcews/services/NfeConsulta4'],
    ['BA', '2', RECEPCAO_EVENTO, 'https://nfce-homologacao.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx'],
  ])('NFC-e de %s no ambiente %s', (uf, ambiente, servico, url) => {
    expect(getSefazEndpoint(ambiente as any, uf, servico, '65')).toBe(url);
  });
  it.each([
    ['AM', '1', CONSULTA_PROTOCOLO, 'https://nfe.sefaz.am.gov.br/services2/services/NfeConsulta4'],
    ['BA', '1', AUTORIZACAO, 'https://nfe.sefaz.ba.gov.br/webservices/NFeAutorizacao4/NFeAutorizacao4.asmx'],
    ['GO', '2', AUTORIZACAO, 'https://homolog.sefaz.go.gov.br/nfe/services/NFeAutorizacao4'],
    ['MA', '1', AUTORIZACAO, 'https://www.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx'],
    ['MG', '1', RECEPCAO_EVENTO, 'https://nfe.fazenda.mg.gov.br/nfe2/services/NFeRecepcaoEvento4'],
    ['MS', '2', AUTORIZACAO, 'https://hom.nfe.sefaz.ms.gov.br/ws/NFeAutorizacao4'],
    ['MT', '1', RECEPCAO_EVENTO, 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/RecepcaoEvento4'],
    ['PE', '1', AUTORIZACAO, 'https://nfe.sefaz.pe.gov.br/nfe-service/services/NFeAutorizacao4'],
    ['pr', '1', AUTORIZACAO, 'https://nfe.sefa.pr.gov.br/nfe/NFeAutorizacao4'],
    ['RS', '2', AUTORIZACAO, 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx'],
    ['SC', '1', RECEPCAO_EVENTO, 'https://nfe.svrs.rs.gov.br/ws/recepcaoevento/recepcaoevento4.asmx'],
  ])('NF-e de %s no ambiente %s', (uf, ambiente, servico, url) => {
    expect(getSefazEndpoint(ambiente as any, uf, servico)).toBe(url);
  });
  it('NF-e tem endereço de todos os serviços nas 27 UFs, e UF desconhecida não tem nenhum', () => {
    const ufs = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');
    for (const uf of ufs)
      for (const ambiente of ['1', '2'] as const)
        for (const servico of Object.values(SefazServicoEnum))
          expect(getSefazEndpoint(ambiente, uf, servico)).toMatch(/^https:\/\/[^ ]+4(\.asmx)?$/);
    expect(getSefazEndpoint('1', 'XX', AUTORIZACAO)).toBeUndefined();
  });
  it('SEFAZ_URL_TESTE troca o endereço fora de produção e é recusada em produção', () => {
    process.env.SEFAZ_URL_TESTE = 'https://127.0.0.1:8443/';
    expect(getSefazEndpoint('1', 'SP', AUTORIZACAO)).toBe('https://127.0.0.1:8443/NFeAutorizacao4');
    process.env.NODE_ENV = 'production';
    expect(() => getSefazEndpoint('1', 'SP', AUTORIZACAO)).toThrow('SEFAZ_URL_TESTE');
  });
});
