import { BadRequestException } from '@nestjs/common';
import { IbsCbsService } from './ibs-cbs.service';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('IbsCbsService', () => {
  const service = new IbsCbsService();
  const ctx = { regimeTributario: '3', dataEmissao: '2026-12-28' };
  const semCodigo = { itens: [{}] } as any;

  it('bloqueia nota normal sem cClassTrib', () => {
    expect(() => service.calcularNota(semCodigo, ctx)).toThrow(BadRequestException);
  });
  it.each(['2', '3', '4'])('dispensa o cClassTrib na finalidade %s', (finalidadeEmissao) => {
    expect(service.calcularNota({ ...semCodigo, finalidadeEmissao }, ctx)).toEqual([undefined]);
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
