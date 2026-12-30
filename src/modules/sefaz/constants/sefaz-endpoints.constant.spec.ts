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
  it('SEFAZ_URL_TESTE troca o endereço fora de produção e é recusada em produção', () => {
    process.env.SEFAZ_URL_TESTE = 'https://127.0.0.1:8443/';
    expect(getSefazEndpoint('1', 'SP', AUTORIZACAO)).toBe('https://127.0.0.1:8443/NFeAutorizacao4');
    process.env.NODE_ENV = 'production';
    expect(() => getSefazEndpoint('1', 'SP', AUTORIZACAO)).toThrow('SEFAZ_URL_TESTE');
  });
});
