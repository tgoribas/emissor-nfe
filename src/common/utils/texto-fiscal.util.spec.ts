import { caracteresInvalidos, escaparXml, normalizarTexto } from './texto-fiscal.util';

it.each([
  ['LTDA – EPP', 'LTDA - EPP'],
  ['“Aço” d’água…', '"Aço" d\'água...'],
  ['linha 1\r\n  linha 2\tfim ', 'linha 1 linha 2 fim'],
  ['sem\u00A0quebra\u200B', 'sem quebra'],
  ['Jacarei\u0301', 'Jacareí'],
  ['Peça 2  x 3 º ½', 'Peça 2  x 3 º ½'],
])('normaliza %j', (texto, esperado) => {
  expect(normalizarTexto(texto)).toBe(esperado);
  expect(caracteresInvalidos(texto)).toEqual([]);
});

it('aponta o que não tem substituto', () => {
  expect(caracteresInvalidos('Kit 🎁 € 🎁')).toEqual(['🎁', '€']);
});

it('escapa depois de normalizar', () => {
  expect(escaparXml('A & B – “C”')).toBe('A &amp; B - &quot;C&quot;');
  expect(escaparXml(undefined)).toBe('');
});
