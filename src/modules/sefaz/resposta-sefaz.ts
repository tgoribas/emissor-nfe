/**
 * Leitura do XML devolvido pela SEFAZ. Trabalha sobre o texto, e não sobre o objeto do parser,
 * porque o parser converte protocolo e chave em número e perde dígitos (o nProt pode ter 17).
 */
export interface Protocolo {
  xml: string;
  chave?: string;
  cStat?: string;
  xMotivo?: string;
  numero?: string;
  dhRecbto?: string;
  digVal?: string;
}

export function lerTag(xml: string, tag: string): string | undefined {
  return xml?.match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`))?.[1].trim();
}

/** Recorta um grupo do XML, sem os prefixos de namespace que algumas UF usam. */
export function lerGrupo(xml: string, tag: string): string | undefined {
  const grupo = xml?.match(new RegExp(`<(?:(\\w+):)?${tag}(?:\\s[^>]*)?>[\\s\\S]*?</(?:\\w+:)?${tag}>`));
  if (!grupo) return undefined;
  return grupo[1] ? grupo[0].replace(new RegExp(`(</?)${grupo[1]}:`, 'g'), '$1') : grupo[0];
}

/** Desfaz o escape do XML em textos como xMotivo. */
export function lerTexto(xml: string, tag: string): string | undefined {
  return lerTag(xml, tag)
    ?.replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function lerProtocolo(xml: string): Protocolo | undefined {
  const protNFe = lerGrupo(xml, 'protNFe');
  if (!protNFe) return undefined;
  return {
    xml: protNFe,
    chave: lerTag(protNFe, 'chNFe'),
    cStat: lerTag(protNFe, 'cStat'),
    xMotivo: lerTexto(protNFe, 'xMotivo'),
    numero: lerTag(protNFe, 'nProt'),
    dhRecbto: lerTag(protNFe, 'dhRecbto'),
    digVal: lerTag(protNFe, 'digVal'),
  };
}

/** O protocolo vale para este XML? O digVal é o hash da nota que a SEFAZ autorizou. */
export function protocoloConfere(xmlAssinado: string, protocolo: Protocolo): boolean {
  return !protocolo.digVal || lerTag(xmlAssinado, 'DigestValue') === protocolo.digVal;
}

/** Nota com validade jurídica: a NFe assinada e o protocolo da SEFAZ. */
export function montarNfeProc(xmlAssinado: string, protocolo: Protocolo): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  ${xmlAssinado.replace(/<\?xml.*?\?>/, '').trim()}
  ${protocolo.xml}
</nfeProc>`;
}
