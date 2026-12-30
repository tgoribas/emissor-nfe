import { InutilizacaoService } from './inutilizacao.service';

const faixa = { serie: 1, modelo: '65', numeroInicial: 5, numeroFinal: 7, justificativa: 'Falha no sistema de caixa' };
const montar = (retorno: any) => {
  const inutilizar = jest.fn(async () => retorno);
  return { inutilizar, service: new InutilizacaoService({ inutilizar } as any) };
};

it('devolve o protocolo da SEFAZ', async () => {
  const retorno = { sucesso: true, cStat: '102', protocolo: '1' };
  expect(await montar(retorno).service.inutilizar({} as any, faixa)).toBe(retorno);
});
it('rejeição da SEFAZ vira 400', async () => {
  const { service } = montar({ sucesso: false, cStat: '241', xMotivo: 'Um número da faixa já foi utilizado' });
  await expect(service.inutilizar({} as any, faixa)).rejects.toThrow('#241');
});
it.each([
  [{ numeroInicial: 8 }],
  [{ numeroFinal: 10005 }],
  [{ justificativa: 'Falha no sistema 😀 de caixa' }],
])('recusa a faixa %j sem chamar a SEFAZ', async (extra) => {
  const { service, inutilizar } = montar({});
  await expect(service.inutilizar({} as any, { ...faixa, ...extra })).rejects.toThrow();
  expect(inutilizar).not.toHaveBeenCalled();
});
