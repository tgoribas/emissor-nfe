import { Injectable, BadRequestException } from '@nestjs/common';
import * as forge from 'node-forge';
import * as crypto from 'crypto';

@Injectable()
export class SefazSignerService {
  /**
   * Assina digitalmente um XML de NF-e, Evento ou Inutilização no padrão XMLDSig / RSA-SHA1 exigido pela SEFAZ
   */
  signXml(xmlOriginal: string, pfxBuffer: Buffer, passphrase: string): string {
    try {
      // O envio remove os espaços entre as tags; removê-los depois de assinar invalidaria o hash
      const xml = xmlOriginal.replace(/\r/g, '').replace(/>\s+</g, '><').trim();

      // 1. Decodifica o arquivo PKCS#12 (PFX)
      const pfxAsn1 = forge.asn1.fromDer(pfxBuffer.toString('binary'));
      const pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, passphrase);

      // 2. Extrai a Chave Privada e o Certificado X.509
      let privateKey: forge.pki.rsa.PrivateKey | null = null;
      const certificados: forge.pki.Certificate[] = [];

      for (const safeContent of pfx.safeContents) {
        for (const safeBag of safeContent.safeBags) {
          if (safeBag.key) privateKey = safeBag.key as forge.pki.rsa.PrivateKey;
          if (safeBag.cert) certificados.push(safeBag.cert);
        }
      }

      // O PFX traz também os intermediários: vale o certificado que forma par com a chave privada
      const certificado = certificados.find(
        (c) => privateKey && (c.publicKey as forge.pki.rsa.PublicKey).n.equals(privateKey.n),
      );
      if (!privateKey || !certificado) {
        throw new Error('Não foi possível extrair a chave privada ou o certificado X.509 do PFX.');
      }
      const privateKeyPem = forge.pki.privateKeyToPem(privateKey);
      const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(certificado)).getBytes();
      const certBase64 = Buffer.from(certDer, 'binary').toString('base64');

      // 3. Localiza a tag que será assinada (<infNFe>, <infEvento> ou <infInut>)
      const tagMatch = xml.match(/<(infNFe|infEvento|infInut)\s+Id="([^"]+)"[^>]*>[\s\S]*?<\/\1>/);
      if (!tagMatch) {
        throw new Error('Tag infNFe, infEvento ou infInut com atributo Id não encontrada no XML');
      }

      const [tagConteudo, nomeTag, uriId] = tagMatch;

      // Canonicalização C14N: a tag leva o namespace herdado do pai, e aspas em texto ficam literais
      const namespace = xml.match(/<(?:NFe|evento|inutNFe)\s[^>]*xmlns="([^"]+)"/)?.[1];
      if (!namespace) throw new Error('Namespace da NF-e não encontrado no XML');
      const c14nTag = tagConteudo
        .replace(`<${nomeTag} `, `<${nomeTag} xmlns="${namespace}" `)
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");

      // 4. DigestValue (SHA-1 em Base64)
      const hash = crypto.createHash('sha1');
      hash.update(c14nTag, 'utf8');
      const digestValue = hash.digest('base64');

      // 5. Constrói o SignedInfo
      const signedInfo = `<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod><SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"></SignatureMethod><Reference URI="#${uriId}"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms><DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"></DigestMethod><DigestValue>${digestValue}</DigestValue></Reference></SignedInfo>`;

      // 6. SignatureValue (RSA-SHA1)
      const signer = crypto.createSign('RSA-SHA1');
      signer.update(signedInfo, 'utf8');
      const signatureValue = signer.sign(privateKeyPem, 'base64');

      // 7. Monta o bloco <Signature>
      const signatureXml = `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">${signedInfo}<SignatureValue>${signatureValue}</SignatureValue><KeyInfo><X509Data><X509Certificate>${certBase64}</X509Certificate></X509Data></KeyInfo></Signature>`;

      // 8. Insere a assinatura antes do fechamento da tag pai (</NFe>, </evento> ou </inutNFe>)
      if (xml.includes('</NFe>')) {
        return xml.replace('</NFe>', `${signatureXml}</NFe>`);
      } else if (xml.includes('</evento>')) {
        return xml.replace('</evento>', `${signatureXml}</evento>`);
      } else if (xml.includes('</inutNFe>')) {
        return xml.replace('</inutNFe>', `${signatureXml}</inutNFe>`);
      }

      return `${xml}${signatureXml}`;
    } catch (error) {
      throw new BadRequestException(`Erro na assinatura digital do XML: ${error.message}`);
    }
  }
}
