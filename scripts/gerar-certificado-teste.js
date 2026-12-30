/**
 * Gera um certificado A1 autoassinado, só para testes. Não tem valor fiscal e a SEFAZ o recusa.
 *
 * Uso: node scripts/gerar-certificado-teste.js [arquivo.pfx] [senha] [cnpj]
 *
 * Mostra no fim o corpo pronto para POST /api/v1/certificados/upload (falta só o emitenteId).
 */
const fs = require('fs');
const forge = require('node-forge');

const [arquivo = 'certificado-teste.pfx', senha = 'teste123', cnpj = '11222333000181'] = process.argv.slice(2);

const chaves = forge.pki.rsa.generateKeyPair(2048);
const certificado = forge.pki.createCertificate();
certificado.publicKey = chaves.publicKey;
certificado.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
certificado.validity.notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
certificado.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
const nome = [
  { name: 'commonName', value: `EMPRESA DE TESTE:${cnpj}` },
  { name: 'organizationName', value: 'Certificado de teste sem validade' },
  { name: 'countryName', value: 'BR' },
];
certificado.setSubject(nome);
certificado.setIssuer(nome);
certificado.sign(chaves.privateKey, forge.md.sha256.create());

const pfx = forge.asn1
  .toDer(forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [certificado], senha, { algorithm: '3des' }))
  .getBytes();
fs.writeFileSync(arquivo, Buffer.from(pfx, 'binary'), { mode: 0o600 });
console.error(`Certificado gravado em ${arquivo} (senha: ${senha})`);
console.log(JSON.stringify({ arquivoPfxBase64: Buffer.from(pfx, 'binary').toString('base64'), senha }));
