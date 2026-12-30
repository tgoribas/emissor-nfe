import { formatarDataFiscal } from './data-fiscal.util';

export interface ChaveAcesso {
  uf: string;
  /** Mês de emissão (AAAA-MM). */
  anoMes: string;
  /** CNPJ (14 posições) ou CPF (11). */
  emitente: string;
  modelo: string;
}

/** Módulo 11. O CNPJ alfanumérico usa o código ASCII menos 48; nos dígitos o valor não muda. */
export function calcularDvChave(chave43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += (chave43.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Monta a chave de acesso de 44 dígitos, com o mês de emissão no horário de Brasília, como no dhEmi. */
export function montarChaveAcesso(dados: {
  codigoUf: string;
  dataEmissao: Date;
  cnpj: string;
  modelo: string;
  serie: number;
  numero: number;
  tipoEmissao: string;
  codigoNumerico: string;
}): string {
  const [ano, mes] = formatarDataFiscal(dados.dataEmissao).split('-');
  const chave43 =
    dados.codigoUf +
    ano.slice(2) +
    mes +
    dados.cnpj.replace(/\D/g, '').padStart(14, '0') +
    dados.modelo +
    String(dados.serie).padStart(3, '0') +
    String(dados.numero).padStart(9, '0') +
    dados.tipoEmissao +
    dados.codigoNumerico.padStart(8, '0');
  return `${chave43}${calcularDvChave(chave43)}`;
}

/** Valida e interpreta a chave de uma nota referenciada (NF-e, NFC-e ou CF-e SAT). */
export function lerChaveAcesso(chave: string): ChaveAcesso {
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(chave)) {
    throw new Error(`chave de acesso ${chave} inválida: envie 44 caracteres, sem espaços ou pontuação`);
  }
  if (calcularDvChave(chave.slice(0, 43)) !== Number(chave[43])) {
    throw new Error(`chave de acesso ${chave} com dígito verificador inválido`);
  }
  const modelo = chave.slice(20, 22);
  if (!['55', '65', '59'].includes(modelo)) {
    throw new Error(`chave de acesso ${chave} é do modelo ${modelo}; use NF-e (55), NFC-e (65) ou CF-e (59)`);
  }
  const serie = Number(chave.slice(22, 25));
  const emitidaPorCpf = modelo === '55' && serie >= 920 && serie <= 969;
  return {
    uf: chave.slice(0, 2),
    anoMes: `20${chave.slice(2, 4)}-${chave.slice(4, 6)}`,
    emitente: chave.slice(emitidaPorCpf ? 9 : 6, 20),
    modelo,
  };
}
