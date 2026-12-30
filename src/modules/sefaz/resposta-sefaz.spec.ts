import { lerProtocolo, lerTexto, montarNfeProc, protocoloConfere } from './resposta-sefaz';

const prot = (p = '') =>
  `<${p}protNFe versao="4.00"><${p}infProt><${p}chNFe>35</${p}chNFe><${p}dhRecbto>2026-12-29T10:00:00-03:00</${p}dhRecbto>` +
  `<${p}nProt>13526000000000123</${p}nProt><${p}digVal>abc=</${p}digVal><${p}cStat>100</${p}cStat>` +
  `<${p}xMotivo>Autorizado &amp; ok</${p}xMotivo></${p}infProt></${p}protNFe>`;

describe('lerProtocolo', () => {
  it('mantém os 17 dígitos do protocolo', () => {
    expect(lerProtocolo(`<x>${prot()}</x>`)).toMatchObject({
      cStat: '100', numero: '13526000000000123', digVal: 'abc=', xMotivo: 'Autorizado & ok',
    });
  });
  it('tira o prefixo de namespace, que ficaria sem declaração no nfeProc', () => {
    expect(lerProtocolo(`<x>${prot('ns2:')}</x>`).xml).toBe(prot());
  });
  it('sem protNFe, devolve undefined', () => {
    expect(lerProtocolo('<retEnviNFe><cStat>105</cStat></retEnviNFe>')).toBeUndefined();
    expect(lerProtocolo(undefined)).toBeUndefined();
  });
});

it('não confunde tags com o mesmo começo', () => {
  expect(lerTexto('<cStatus>1</cStatus><cStat>204</cStat>', 'cStat')).toBe('204');
});

it('só junta o protocolo ao XML com o mesmo hash', () => {
  const protocolo = lerProtocolo(prot());
  expect(protocoloConfere('<DigestValue>abc=</DigestValue>', protocolo)).toBe(true);
  expect(protocoloConfere('<DigestValue>outro=</DigestValue>', protocolo)).toBe(false);
  expect(montarNfeProc('<?xml version="1.0"?><NFe/>', protocolo)).toMatch(/versao="4.00">\s*<NFe\/>\s*<protNFe/);
});
