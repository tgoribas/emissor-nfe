/**
 * Produção no leiaute 1.02 (NT 009). O endereço antigo, /SefinNacional, só aceita o leiaute 1.01.
 */
const URLS = {
  '1': 'https://sefin.nfse.gov.br/v2',
  '2': 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
};

/** Mesma regra da NF-e: SEFAZ_FORCE_HOMOLOGACAO=true vence o cadastro do emitente. */
export function ambienteEfetivo(ambienteEmitente?: string): '1' | '2' {
  if (process.env.SEFAZ_FORCE_HOMOLOGACAO === 'true') return '2';
  return (ambienteEmitente || process.env.SEFAZ_DEFAULT_AMBIENTE) === '1' ? '1' : '2';
}

/** Endereço do servidor falso, só fora de produção. Em produção a variável impede a aplicação de subir. */
export function urlDeTeste(): string | undefined {
  const url = process.env.NFSE_URL_TESTE?.trim();
  if (!url) return undefined;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NFSE_URL_TESTE não é permitida com NODE_ENV=production. Remova a variável.');
  }
  return url.replace(/\/+$/, '');
}

export function urlSefin(ambiente: '1' | '2'): string {
  return urlDeTeste() || URLS[ambiente];
}
