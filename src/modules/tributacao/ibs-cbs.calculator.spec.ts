import { calcularIbsCbsItem } from './ibs-cbs.calculator';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('calcularIbsCbsItem', () => {
  it('usa as alíquotas de 2026', () => {
    const { tributacao: t } = calcularIbsCbsItem(item(), '2026-12-31', '1');
    expect([t.ibsUf.valor, t.ibsMun.valor, t.valorIbs, t.cbs.valor]).toEqual([0.1, 0, 0.1, 0.9]);
  });
  it('usa as alíquotas de 2027', () => {
    const { tributacao: t } = calcularIbsCbsItem(item(), '2027-01-01', '1');
    expect([t.ibsUf.valor, t.ibsMun.valor, t.valorIbs, t.cbs.valor]).toEqual([0.05, 0.05, 0.1, 10.4]);
  });
  it('aplica a redução da tabela (200003, cesta básica: 100%)', () => {
    const { tributacao: t } = calcularIbsCbsItem(
      item({ ibsCbsClassificacaoTributaria: '200003' }), '2026-12-28', '1');
    expect(t.cbs).toEqual({ aliquota: 0.9, reducao: 100, aliquotaEfetiva: 0, valor: 0 });
  });
  it('dispensa base quando o CST não tem tributação', () => {
    const r = calcularIbsCbsItem(
      { ibsCbsClassificacaoTributaria: '410999' } as any, '2026-12-28', '1');
    expect(r.tributacao).toBeUndefined();
  });
  it.each([
    [{ ibsCbsBaseCalculo: undefined }, 'ibsCbsBaseCalculo é obrigatório'],
    [{ cbsAliquota: 0.8 }, 'cbsAliquota informado'],
    [{ cbsValor: 5 }, 'cbsValor informado'],
  ])('recusa %j', (extra, motivo) => {
    expect(() => calcularIbsCbsItem(item(extra), '2026-12-28', '1')).toThrow(motivo);
  });
  it('na devolução mantém a alíquota da nota de origem', () => {
    const { tributacao: t } = calcularIbsCbsItem(item({ cbsAliquota: 0.9 }), '2027-03-10', '4');
    expect(t.cbs.valor).toBe(0.9);
  });
  it('falha se o ano não tem alíquota cadastrada', () => {
    expect(() => calcularIbsCbsItem(item(), '2028-01-01', '1')).toThrow('não cadastradas para 2028');
  });
});
