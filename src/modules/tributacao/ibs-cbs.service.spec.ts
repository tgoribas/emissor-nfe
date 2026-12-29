import { BadRequestException } from '@nestjs/common';
import { calcularDvChave } from '../../common/utils/chave-acesso.util';
import { IbsCbsService } from './ibs-cbs.service';

const chaveDe = (anoMes: string) => {
  const chave43 = `35${anoMes}1122233300018155001000000001112345678`;
  return `${chave43}${calcularDvChave(chave43)}`;
};
const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('IbsCbsService', () => {
  const service = new IbsCbsService();
  const ctx = { regimeTributario: '3', dataEmissao: '2026-12-28' };
  const semCodigo = { itens: [{}] } as any;

  it('bloqueia nota normal sem cClassTrib', () => {
    expect(() => service.calcularNota(semCodigo, ctx)).toThrow(BadRequestException);
  });
  it('dispensa o cClassTrib no ajuste', () => {
    expect(service.calcularNota({ ...semCodigo, finalidadeEmissao: '3' }, ctx)).toEqual([undefined]);
  });
  it.each(['2', '4'])('na finalidade %s, dispensa o cClassTrib só se a origem é anterior a 2027', (finalidadeEmissao) => {
    const nota = (anoMes: string) => ({ ...semCodigo, finalidadeEmissao, chaveNotaReferenciada: chaveDe(anoMes) });
    const em2027 = { ...ctx, dataEmissao: '2027-06-10' };
    expect(service.calcularNota(nota('2612'), em2027)).toEqual([undefined]);
    expect(() => service.calcularNota(nota('2701'), em2027)).toThrow(BadRequestException);
  });
  it('na devolução usa as alíquotas do ano da nota de origem de cada item', () => {
    const dto = {
      finalidadeEmissao: '4',
      itens: [item({ chaveNotaReferenciada: chaveDe('2612') }), item({ chaveNotaReferenciada: chaveDe('2701') })],
    } as any;
    const itens = service.calcularNota(dto, { ...ctx, dataEmissao: '2027-06-10' });
    expect(itens.map((i) => i.tributacao.cbs.aliquota)).toEqual([0.9, 10.4]);
  });
  it('devolve os erros de todos os itens de uma vez', () => {
    const dto = { itens: [item({ ibsCbsCst: '200' }), item({ ibsCbsBaseCalculo: undefined })] } as any;
    try {
      service.calcularNota(dto, ctx);
      throw new Error('deveria falhar');
    } catch (e) {
      expect(e.getResponse().message).toHaveLength(2);
    }
  });
  it('não gera o grupo para o Simples Nacional', () => {
    expect(service.calcularNota({ itens: [item()] } as any, { ...ctx, regimeTributario: '1' })).toEqual([undefined]);
  });
});
