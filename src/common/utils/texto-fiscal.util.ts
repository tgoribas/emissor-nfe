const SUBSTITUICOES: [RegExp, string][] = [
  [/[\u2010-\u2015\u2212\u2022]/g, '-'], // travessões, sinal de menos e marcador de lista
  [/[\u2018-\u201B\u2032]/g, "'"],
  [/[\u201C-\u201F\u2033]/g, '"'],
  [/\u2026/g, '...'],
  [/[\u200B-\u200D\u2060\uFEFF]/g, ''], // espaços invisíveis
  [/\s*[\r\n\u2028\u2029]+\s*/g, ' '],
  [/[^\S ]|[\u0000-\u001F\u007F-\u009F]/g, ' '],
];

/** Troca a pontuação de editores de texto e as quebras de linha, que o schema da NF-e recusa (rejeição 225). */
export function normalizarTexto(texto: string): string {
  return SUBSTITUICOES.reduce((t, [de, para]) => t.replace(de, para), String(texto).normalize('NFC')).trim();
}

/** Caracteres que continuam fora do conjunto aceito pela SEFAZ (espaço até ÿ), como emojis. */
export function caracteresInvalidos(texto: string): string[] {
  return [...new Set(normalizarTexto(texto).match(/[^ -ÿ]/gu) || [])];
}

/** Texto normalizado e escapado para uso no XML da nota ou do evento. */
export function escaparXml(texto: string): string {
  if (!texto) return '';
  return normalizarTexto(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
