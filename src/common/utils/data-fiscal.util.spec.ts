import { formatarDataFiscal, parseDataFiscal } from './data-fiscal.util';

describe('data fiscal', () => {
  it('preserva o instante ao formatar em -03:00', () => {
    expect(formatarDataFiscal(new Date('2026-12-31T23:30:00-03:00'))).toBe('2026-12-31T23:30:00-03:00');
  });
  it('trata data sem hora como meia-noite de Brasília', () => {
    expect(formatarDataFiscal(parseDataFiscal('2027-01-01'))).toBe('2027-01-01T00:00:00-03:00');
  });
});
