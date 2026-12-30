import { SefazServicoEnum } from '../enum/sefaz-servico.enum';
import { getNfceEndpoint } from './sefaz-endpoints-nfce.constant';
import { getNfeEndpoint } from './sefaz-endpoints-nfe.constant';

/**
 * Endereço de um servidor de teste no lugar da SEFAZ (ver scripts/servidor-falso-sefaz.js).
 * Em produção a variável é recusada: uma nota "autorizada" por ele não tem validade.
 */
export function lerUrlTeste(): string | undefined {
  const url = process.env.SEFAZ_URL_TESTE?.trim();
  if (url && process.env.NODE_ENV === 'production') {
    throw new Error('SEFAZ_URL_TESTE não é aceita com NODE_ENV=production. Remova a variável do ambiente.');
  }
  return url ? url.replace(/\/+$/, '') : undefined;
}

/**
 * Retorna a URL do WebService da SEFAZ para a UF, o Serviço e o modelo (55 ou 65) informados.
 * Sem endereço (UF desconhecida), quem chama recusa o envio.
 */
export function getSefazEndpoint(
  ambiente: '1' | '2',
  uf: string,
  servico: SefazServicoEnum,
  modelo = '55',
): string | undefined {
  const urlTeste = lerUrlTeste();
  if (urlTeste) return `${urlTeste}/${servico}`;
  if (modelo === '65') return getNfceEndpoint(ambiente, uf, servico);
  return getNfeEndpoint(ambiente, uf, servico);
}
