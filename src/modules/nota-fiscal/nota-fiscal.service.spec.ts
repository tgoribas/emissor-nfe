import { BadRequestException } from '@nestjs/common';
import { NotaFiscalService } from './nota-fiscal.service';

it('não reserva numeração quando a classificação é inválida', async () => {
  const createQueryRunner = jest.fn();
  const xmlBuilder = {
    calcularIbsCbs: () => {
      throw new BadRequestException('cClassTrib inválido');
    },
  };
  const emitenteService = {
    findByIdAndTenant: async () => ({ codigoMunicipioIbge: '3550308', cnpj: '1' }),
  };
  const service = new NotaFiscalService(
    null, null, null, emitenteService as any, xmlBuilder as any, null, null, null,
    { findById: async () => ({}) } as any, { createQueryRunner } as any,
  );
  await expect(service.emitir('t', { itens: [] } as any)).rejects.toThrow('cClassTrib inválido');
  expect(createQueryRunner).not.toHaveBeenCalled();
});
