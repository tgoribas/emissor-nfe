import { LgpdService } from './lgpd.service';

const comprador = '12345678909';
const recebedor = '11144477735';
const endereco = { logradouro: 'Rua Dois', numero: '9', bairro: 'Centro', cep: '30130002', uf: 'MG' };

const anonimizar = async (documento: string, entrega: any, campo = 'entrega') => {
  const payload = { destinatario: { cpfCnpj: comprador, nome: 'Ana' }, [campo]: entrega } as any;
  const consulta: any = { getMany: async () => [{ id: '1', payloadOriginal: payload }] };
  ['where', 'andWhere', 'orderBy'].forEach((m) => (consulta[m] = jest.fn(() => consulta)));
  const vazia: any = { getMany: async () => [] };
  ['where', 'andWhere', 'orderBy'].forEach((m) => (vazia[m] = () => vazia));
  const service = new LgpdService(
    { createQueryBuilder: () => consulta, update: jest.fn() } as any,
    { createQueryBuilder: () => vazia } as any,
    { consultarAcessosDoTitular: async () => [], hashDocumento: () => '' } as any,
  );
  const antes = await service.consultarTitular('t', documento);
  await service.anonimizarTitular('t', documento);
  return { payload, ondeAparece: antes.notasFiscais[0].ondeAparece, sql: consulta.andWhere.mock.calls[0][0] };
};

describe('LgpdService: locais de entrega e retirada', () => {
  it('encontra e anonimiza quem recebe a mercadoria, sem mexer no comprador', async () => {
    const r = await anonimizar(recebedor, { cpfCnpj: '111.444.777-35', nome: 'Bia', ...endereco });
    expect(r.sql).toContain("payload_original->'entrega'->>'cpfCnpj'");
    expect(r.ondeAparece).toEqual(['entrega']);
    expect(r.payload.entrega).toMatchObject({ nome: 'ANONIMIZADO', logradouro: 'ANONIMIZADO', uf: 'MG' });
    expect(r.payload.destinatario.nome).toBe('Ana');
  });
  it('faz o mesmo com o local de retirada', async () => {
    const r = await anonimizar(recebedor, { cpfCnpj: recebedor, nome: 'Bia', ...endereco }, 'retirada');
    expect(r.sql).toContain("payload_original->'retirada'->>'cpfCnpj'");
    expect(r.ondeAparece).toEqual(['retirada']);
    expect(r.payload.retirada).toMatchObject({ nome: 'ANONIMIZADO', logradouro: 'ANONIMIZADO', uf: 'MG' });
  });
  it('sem documento próprio, a entrega é do comprador', async () => {
    const r = await anonimizar(comprador, { ...endereco });
    expect(r.ondeAparece).toEqual(['destinatario', 'entrega']);
    expect(r.payload.entrega.logradouro).toBe('ANONIMIZADO');
  });
  it('não anonimiza a entrega de outra pessoa', async () => {
    const r = await anonimizar(comprador, { cpfCnpj: recebedor, nome: 'Bia', ...endereco });
    expect(r.payload.entrega.nome).toBe('Bia');
  });
});
