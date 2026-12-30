import { EmitenteService } from './emitente.service';

const token = 'ABCDEF0123456789';

function montar(salvo: any = {}) {
  const banco = { id: 'e', ...salvo };
  const repo = {
    findOne: async ({ where }: any) => (where.id ? { ...banco } : null),
    create: (x: any) => x,
    save: async (x: any) => ({ ...Object.assign(banco, x) }),
    createQueryBuilder: () => {
      const consulta: any = { addSelect: () => consulta, where: () => consulta, getOne: async () => ({ ...banco }) };
      return consulta;
    },
  };
  return { service: new EmitenteService(repo as any), banco };
}

describe('CSC da NFC-e', () => {
  const anterior = process.env.ENCRYPTION_KEY;
  beforeAll(() => (process.env.ENCRYPTION_KEY = 'x'.repeat(32)));
  afterAll(() => {
    if (anterior === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = anterior;
  });

  it('grava o token cifrado, não o devolve e o recupera para o QR Code', async () => {
    const { service, banco } = montar();
    const resposta = await service.create('t', { cnpj: '1', cscId: '000001', cscToken: token } as any);
    expect(JSON.stringify(resposta)).not.toMatch(/token/i);
    expect(resposta.cscId).toBe('000001');
    expect(banco.cscTokenCriptografado).not.toContain(token);
    expect(await service.getCsc('e')).toEqual({ id: '000001', token });
  });
  it('atualizar sem os campos mantém o CSC, e null nos dois apaga', async () => {
    const { service, banco } = montar({ cscId: '1', cscTokenCriptografado: 'a:b:c' });
    await service.update('e', 't', { razaoSocial: 'X' });
    expect(banco.cscTokenCriptografado).toBe('a:b:c');
    await service.update('e', 't', { cscId: null, cscToken: null });
    expect(await service.getCsc('e')).toBeUndefined();
  });
  it.each([
    ['só um dos campos', { cscId: '1' }],
    ['token curto', { cscId: '1', cscToken: 'abc' }],
    ['id com letras', { cscId: 'x', cscToken: token }],
  ])('recusa %s', async (_caso, dto) => {
    await expect(montar().service.update('e', 't', dto)).rejects.toThrow('envie juntos');
  });
  it('não aceita a coluna cifrada no payload', async () => {
    const { service, banco } = montar();
    await service.update('e', 't', { cscTokenCriptografado: 'x' } as any);
    expect(banco.cscTokenCriptografado).toBeUndefined();
  });
});
