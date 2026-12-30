import { CODIGO_UF } from '../../../common/utils/uf.util';
import { buildInfNfeSuplXml, parametrosQrCode } from './nfce-supl.xml';

const chave = '28170800156225000131650110000151341562040824';
// Padrões do schema oficial (PL_010i, leiauteNFe_v4.00.xsd)
const V2 = /^https?:\/\/.*\?p=\d{34}[134]\d{9}\|2\|[12]\|(0|[1-9]\d{0,5})\|[A-F0-9]{40}$/;
const V3 = /^https?:\/\/.*\?p=\d{34}[134]\d{9}\|3\|[12]$/;
const csc = { id: '000001', token: 'SEU-CODIGO-CSC-CONTRIBUINTE-36-CARACTERES' };

describe('QR Code da NFC-e', () => {
  it('versão 2: confere com o exemplo do manual oficial (item 4.3.6.1)', () => {
    expect(parametrosQrCode(chave, '1', csc)).toBe(`${chave}|2|1|1|DC6AE2C2B9A992BE59679AC365E29922DE6B7511`);
  });
  it('versão 3: sem CSC', () => {
    expect(parametrosQrCode(chave, '2')).toBe(`${chave}|3|2`);
  });
  it.each(Object.keys(CODIGO_UF))('%s tem os endereços no formato do schema, nos dois ambientes', (uf) => {
    for (const ambiente of ['1', '2'] as const) {
      const ler = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}>(.*)</${tag}>`))[1];
      const v3 = buildInfNfeSuplXml(chave, uf, ambiente);
      expect(ler(v3, 'qrCode')).toMatch(V3);
      expect(ler(buildInfNfeSuplXml(chave, uf, ambiente, csc), 'qrCode')).toMatch(V2);
      expect(ler(v3, 'urlChave').length).toBeGreaterThanOrEqual(21);
      expect(ler(v3, 'urlChave').length).toBeLessThanOrEqual(85);
    }
  });
});
