import { XMLParser } from 'fast-xml-parser';
import { SefazService } from './sefaz.service';

const CHAVE = '35261211222333000181550010000000011123456780';

/** Transmite um cancelamento e devolve o que o emissor entendeu da resposta da SEFAZ. */
function cancelarCom(cStat: string) {
  const rawXml = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg><retEnvEvento versao="1.00"><cStat>128</cStat><xMotivo>Lote de evento processado</xMotivo><retEvento versao="1.00"><infEvento><cStat>${cStat}</cStat><xMotivo>motivo</xMotivo><chNFe>${CHAVE}</chNFe><tpEvento>110111</tpEvento><nProt>135260000000001</nProt></infEvento></retEvento></retEnvEvento></nfeResultMsg></soap:Body></soap:Envelope>`;
  const data = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true }).parse(rawXml);
  const service = new SefazService(
    { buildEventoXml: () => '<evento/>', buildEnvEventoXml: () => '<envEvento/>' } as any,
    { signXml: (xml: string) => xml } as any,
    { sendSoapRequest: async () => ({ rawXml, data }) } as any,
    { getCertificadoPem: async () => ({}) } as any,
    { findByIdAndTenant: async () => ({ id: 'e', uf: 'SP', cnpj: '1', codigoMunicipioIbge: '3550308' }) } as any,
  );
  return service.transmitirEvento('e', 't', CHAVE, '110111', 1, '<descEvento>Cancelamento</descEvento>');
}

describe('SefazService.transmitirEvento', () => {
  it.each([
    ['135', true],
    ['136', true],
    ['155', true], // homologado fora do prazo: a nota está cancelada na SEFAZ
    ['501', false], // prazo de cancelamento superior ao previsto
    ['573', false], // duplicidade de evento
  ])('evento com cStat %s: sucesso = %s', async (cStat, sucesso) => {
    expect(await cancelarCom(cStat)).toMatchObject({ sucesso, cStat, nProtEvento: '135260000000001' });
  });
});
