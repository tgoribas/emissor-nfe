import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { NAMESPACE_NFSE } from '../util/xml-nfse.util';

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const ALGORITMOS = {
  sha1: {
    assinatura: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    resumo: 'http://www.w3.org/2000/09/xmldsig#sha1',
  },
  sha256: {
    assinatura: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    resumo: 'http://www.w3.org/2001/04/xmlenc#sha256',
  },
};

/** Assina a DPS e o pedido de evento (XMLDSig enveloped). */
@Injectable()
export class NfseSignerService {
  /**
   * O manual oficial pede RSA-SHA1. NFSE_ASSINATURA_SHA256=true troca para SHA-256,
   * caso o sistema nacional passe a recusar SHA-1 (rejeição E0714).
   */
  assinar(xml: string, tagAssinada: 'infDPS' | 'infPedReg', keyPem: string, certPem: string) {
    const hash = process.env.NFSE_ASSINATURA_SHA256 === 'true' ? 'sha256' : 'sha1';
    const trecho = xml.match(new RegExp(`<${tagAssinada} Id="([^"]+)">[\\s\\S]*</${tagAssinada}>`));
    if (!trecho) throw new Error(`Tag ${tagAssinada} com atributo Id não encontrada no XML`);
    const [conteudo, id] = trecho;

    // O montador já escreve o XML na forma canônica; só falta o namespace herdado da raiz
    const canonico = conteudo.replace(`<${tagAssinada} `, `<${tagAssinada} xmlns="${NAMESPACE_NFSE}" `);
    const resumo = crypto.createHash(hash).update(canonico, 'utf8').digest('base64');

    const signedInfo =
      `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">` +
      `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>` +
      `<SignatureMethod Algorithm="${ALGORITMOS[hash].assinatura}"></SignatureMethod>` +
      `<Reference URI="#${id}"><Transforms><Transform Algorithm="${ENVELOPED}"></Transform>` +
      `<Transform Algorithm="${C14N}"></Transform></Transforms>` +
      `<DigestMethod Algorithm="${ALGORITMOS[hash].resumo}"></DigestMethod>` +
      `<DigestValue>${resumo}</DigestValue></Reference></SignedInfo>`;
    const valor = crypto.createSign(hash).update(signedInfo, 'utf8').sign(keyPem, 'base64');

    // Só o certificado do titular, que o CertificadoService entrega em primeiro lugar
    const certificado = certPem
      .match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/)[1]
      .replace(/\s/g, '');
    const assinatura =
      `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfo}` +
      `<SignatureValue>${valor}</SignatureValue>` +
      `<KeyInfo><X509Data><X509Certificate>${certificado}</X509Certificate></X509Data></KeyInfo></Signature>`;

    const fim = trecho.index + conteudo.length;
    return { xml: xml.slice(0, fim) + assinatura + xml.slice(fim), resumo };
  }
}
