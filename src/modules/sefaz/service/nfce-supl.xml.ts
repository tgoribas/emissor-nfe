import * as crypto from 'crypto';
import type { Csc } from '../../emitente/emitente.service';
import { NFCE_CONSULTA } from '../constants/nfce-consulta.constant';

/**
 * Parâmetros do QR Code de emissão on-line.
 * Versão 3 (NT 2025.001): só chave, versão e ambiente, sem CSC.
 * Versão 2: com o CSC, ainda aceita para emitente com CNPJ (Manual DANFE NFC-e e QR Code 6.1, item 4.3).
 */
export function parametrosQrCode(chaveAcesso: string, tpAmb: string, csc?: Csc): string {
  if (!csc) return `${chaveAcesso}|3|${tpAmb}`;
  // O identificador vai sem os zeros à esquerda
  const parametros = `${chaveAcesso}|2|${tpAmb}|${Number(csc.id)}`;
  const hash = crypto.createHash('sha1').update(parametros + csc.token).digest('hex').toUpperCase();
  return `${parametros}|${hash}`;
}

/** Grupo infNFeSupl (ZX01). Fica entre infNFe e Signature, fora da parte assinada. */
export function buildInfNfeSuplXml(chaveAcesso: string, uf: string, tpAmb: '1' | '2', csc?: Csc): string {
  const { qrCode, urlChave } = NFCE_CONSULTA[uf.toUpperCase()][tpAmb];
  return (
    `<infNFeSupl><qrCode>${qrCode}?p=${parametrosQrCode(chaveAcesso, tpAmb, csc)}</qrCode>` +
    `<urlChave>${urlChave}</urlChave></infNFeSupl>`
  );
}
