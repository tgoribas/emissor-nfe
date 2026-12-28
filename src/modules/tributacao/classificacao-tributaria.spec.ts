import { obterClassificacao } from './classificacao-tributaria';

describe('obterClassificacao', () => {
  it.each([
    ['999999', undefined, 'não existe'],
    ['000001', '200', 'exige CST 000'],
    ['000002', undefined, 'não é permitido em NF-e'],
    ['510001', undefined, 'ainda não suportado'],
    ['550001', undefined, 'ainda não suportado'],
  ])('recusa %s (CST %s)', (codigo, cst, motivo) => {
    expect(() => obterClassificacao(codigo, cst, '2026-12-28')).toThrow(motivo);
  });
});
