import { BadRequestException } from '@nestjs/common';
import { NotaFiscalService } from './nota-fiscal.service';

it.each([
  ['a classificação é inválida', { itens: [] }, 'cClassTrib inválido'],
  ['falta o CEST de um item com ST', { itens: [{ cfop: '5405', quantidadeComercial: 1, icmsCst: '60' }] }, 'cest'],
  ['a devolução não tem nota de origem', { finalidadeEmissao: '4', itens: [{ cfop: '5202', quantidadeComercial: 1 }] }, 'chaveNotaReferenciada'],
])('não reserva numeração quando %s', async (_motivo, dto, mensagem) => {
  const createQueryRunner = jest.fn();
  const xmlBuilder = {
    calcularIbsCbs: () => {
      throw new BadRequestException('cClassTrib inválido');
    },
  };
  const emitenteService = {
    findByIdAndTenant: async () => ({ codigoMunicipioIbge: '3550308', cnpj: '1', uf: 'SP' }),
  };
  const service = new NotaFiscalService(
    null, null, null, emitenteService as any, xmlBuilder as any, null, null, null,
    { findById: async () => ({}) } as any, { createQueryRunner } as any,
  );
  const erro = await service.emitir('t', { destinatario: { uf: 'SP' }, ...dto } as any).catch((e) => e);
  expect(erro).toBeInstanceOf(BadRequestException);
  expect(JSON.stringify(erro.getResponse())).toContain(mensagem);
  expect(createQueryRunner).not.toHaveBeenCalled();
});
