const TRES_HORAS_MS = 3 * 60 * 60 * 1000;

/** Interpreta a data recebida; "AAAA-MM-DD" vale meia-noite no horário de Brasília. */
export function parseDataFiscal(valor?: string): Date {
  if (!valor) return new Date();
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(valor) ? `${valor}T00:00:00-03:00` : valor);
}

/** Formata no padrão da SEFAZ (AAAA-MM-DDThh:mm:ss-03:00), preservando o instante. */
export function formatarDataFiscal(data: Date): string {
  return new Date(data.getTime() - TRES_HORAS_MS).toISOString().replace(/\.\d{3}Z$/, '-03:00');
}
