/** 120 = autorizada com alerta (NT 2026.002); 150 = autorizada fora do prazo. */
export const CSTAT_AUTORIZADA = ['100', '120', '150'];
/** 151 e 155 = cancelamento fora do prazo. */
export const CSTAT_CANCELADA = ['101', '151', '155'];
/** Evento aceito. 136 = registrado sem vínculo com a nota; 155 = cancelamento homologado fora do prazo. */
export const CSTAT_EVENTO_ACEITO = ['135', '136', '155'];
export const CSTAT_DENEGADA = ['110', '205', '301', '302', '303'];
export const CSTAT_DUPLICIDADE = '204';
export const CSTAT_NAO_CONSTA = '217';
export const CSTAT_INUTILIZADA = '102';
/** Código do emissor para resposta que não traz cStat; a SEFAZ usa o mesmo para erro não catalogado. */
export const CSTAT_ILEGIVEL = '999';
/** A SEFAZ recebeu o lote, mas ainda não disse o resultado da nota (103, 104 sem protocolo e 105). */
export const CSTAT_SEM_RESULTADO = ['103', '104', '105', CSTAT_ILEGIVEL];
