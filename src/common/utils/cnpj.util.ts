import { calcularDvChave } from './chave-acesso.util';

/** Confere os dígitos verificadores de um CNPJ numérico ou alfanumérico, com ou sem pontuação. */
export function cnpjValido(valor: string): boolean {
  const cnpj = (valor || '').replace(/[.\-/\s]/g, '').toUpperCase();
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^0+$/.test(cnpj)) return false;
  // O CNPJ usa o mesmo módulo 11 da chave de acesso
  const dv1 = calcularDvChave(cnpj.slice(0, 12));
  const dv2 = calcularDvChave(cnpj.slice(0, 13));
  return cnpj.endsWith(`${dv1}${dv2}`);
}
