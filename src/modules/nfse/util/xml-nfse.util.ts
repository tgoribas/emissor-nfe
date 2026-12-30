import { normalizarTexto } from '../../../common/utils/texto-fiscal.util';

export const NAMESPACE_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
export const VERSAO_LEIAUTE = '1.02';
export const VERSAO_APLICATIVO = 'emissor-1.0';

/**
 * Texto já na forma canônica (C14N): só &, < e > são escapados. Assim o XML montado
 * aqui é igual ao que o verificador da assinatura calcula.
 */
export function textoXml(valor: string): string {
  return normalizarTexto(valor).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Tag com texto. Valor ausente ou vazio não gera a tag, pois o schema recusa tags vazias. */
export function tag(nome: string, valor?: string | number | null): string {
  if (valor === undefined || valor === null) return '';
  const texto = textoXml(String(valor));
  return texto ? `<${nome}>${texto}</${nome}>` : '';
}

/** Tag com outras tags dentro. Sem conteúdo, some. */
export function grupo(nome: string, ...partes: string[]): string {
  const conteudo = partes.join('');
  return conteudo ? `<${nome}>${conteudo}</${nome}>` : '';
}

/** Valor com 2 casas. Zero e ausente não geram a tag: o leiaute exige valores maiores que zero. */
export function dinheiro(nome: string, valor?: number | null): string {
  return valor ? tag(nome, valor.toFixed(2)) : '';
}

export function percentual(nome: string, valor?: number | null): string {
  return valor === undefined || valor === null ? '' : tag(nome, valor.toFixed(2));
}
