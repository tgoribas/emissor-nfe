import { montarIdDps, montarIdPedidoCancelamento } from './id-nfse.util';

describe('identificadores da NFS-e', () => {
  it('monta o Id da DPS com CNPJ', () => {
    const id = montarIdDps({ municipioEmissor: '3550308', cpfCnpj: '11222333000181', serie: 1, numero: 42 });
    expect(id).toBe('DPS355030821122233300018100001000000000000042');
    expect(id).toHaveLength(45);
  });
  it('completa o CPF com zeros e usa o tipo 1', () => {
    expect(montarIdDps({ municipioEmissor: '3550308', cpfCnpj: '12345678909', serie: 49999, numero: 999999999999999 })).toBe(
      'DPS355030810001234567890949999999999999999999',
    );
  });
  it('monta o Id do pedido de cancelamento', () => {
    const chave = '3'.repeat(50);
    expect(montarIdPedidoCancelamento(chave)).toBe(`PRE${chave}101101`);
  });
});
