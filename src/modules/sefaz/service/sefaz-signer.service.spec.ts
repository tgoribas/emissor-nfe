import * as crypto from 'crypto';
import * as forge from 'node-forge';
import { SefazSignerService } from './sefaz-signer.service';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const outra = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const certificado = (nome: string, chavePublica: string) => {
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(chavePublica);
  cert.serialNumber = '01';
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  cert.setSubject([{ name: 'commonName', value: nome }]);
  cert.setIssuer([{ name: 'commonName', value: nome }]);
  cert.sign(forge.pki.privateKeyFromPem(privateKey), forge.md.sha256.create());
  return cert;
};
// Como nos certificados A1 reais: o do emitente vem junto com o intermediário
const pfx = Buffer.from(
  forge.asn1
    .toDer(
      forge.pkcs12.toPkcs12Asn1(
        forge.pki.privateKeyFromPem(privateKey),
        [certificado('EMITENTE', publicKey), certificado('AC INTERMEDIARIA', outra.publicKey)],
        '123',
      ),
    )
    .getBytes(),
  'binary',
);
const sha1 = (texto: string) => crypto.createHash('sha1').update(texto, 'utf8').digest('base64');

describe('SefazSignerService', () => {
  const ns = 'http://www.portalfiscal.inf.br/nfe';
  const assinado = new SefazSignerService().signXml(
    `<?xml version="1.0" encoding="UTF-8"?>
<NFe xmlns="${ns}">
  <infNFe Id="NFe1" versao="4.00">
    <xNome>D&apos;Ávila &amp; Cia &quot;A&quot;</xNome>
  </infNFe>
</NFe>`,
    pfx,
    '123',
  );

  it('calcula o hash sobre a forma canônica (C14N), com o namespace herdado', () => {
    const canonico = `<infNFe xmlns="${ns}" Id="NFe1" versao="4.00"><xNome>D'Ávila &amp; Cia "A"</xNome></infNFe>`;
    expect(assinado).toContain(`<DigestValue>${sha1(canonico)}</DigestValue>`);
  });
  it('não deixa espaços entre as tags, que seriam removidos no envio', () => {
    expect(assinado).not.toMatch(/>\s+</);
  });
  it('usa o certificado do emitente, não o intermediário', () => {
    const der = assinado.match(/<X509Certificate>(.*?)<\/X509Certificate>/)[1];
    expect(new crypto.X509Certificate(Buffer.from(der, 'base64')).subject).toBe('CN=EMITENTE');
  });
  it('gera uma assinatura que confere com a chave pública', () => {
    const signedInfo = assinado.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0];
    const valor = assinado.match(/<SignatureValue>(.*?)<\/SignatureValue>/)[1];
    expect(crypto.createVerify('RSA-SHA1').update(signedInfo, 'utf8').verify(publicKey, valor, 'base64')).toBe(true);
  });
});

it('assina o pedido de inutilização dentro de inutNFe', () => {
  const ns = 'http://www.portalfiscal.inf.br/nfe';
  const xml = new SefazSignerService().signXml(
    `<inutNFe xmlns="${ns}" versao="4.00"><infInut Id="ID1"><xServ>INUTILIZAR</xServ></infInut></inutNFe>`, pfx, '123',
  );
  expect(xml).toContain(`<DigestValue>${sha1(`<infInut xmlns="${ns}" Id="ID1"><xServ>INUTILIZAR</xServ></infInut>`)}</DigestValue>`);
  expect(xml).toMatch(/<\/infInut><Signature.*<\/Signature><\/inutNFe>$/);
});

it('deixa infNFeSupl fora do hash e antes da assinatura', () => {
  const ns = 'http://www.portalfiscal.inf.br/nfe';
  const xml = new SefazSignerService().signXml(
    `<NFe xmlns="${ns}"><infNFe Id="NFe1"><a>1</a></infNFe><infNFeSupl><qrCode>x</qrCode></infNFeSupl></NFe>`, pfx, '123',
  );
  expect(xml).toContain(`<DigestValue>${sha1(`<infNFe xmlns="${ns}" Id="NFe1"><a>1</a></infNFe>`)}</DigestValue>`);
  expect(xml).toMatch(/<\/infNFe><infNFeSupl>.*<\/infNFeSupl><Signature.*<\/Signature><\/NFe>$/);
});
