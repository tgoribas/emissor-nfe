import { calcularDvChave, lerChaveAcesso } from './chave-acesso.util';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;

describe('lerChaveAcesso', () => {
  it('lê os dados de uma chave numérica', () => {
    expect(calcularDvChave('5206043300991100250655012000000780026730161')).toBe(5);
    expect(lerChaveAcesso(comDv('3526121122233300018155001000000001112345678'))).toEqual({
      uf: '35', anoMes: '2026-12', emitente: '11222333000181', modelo: '55',
    });
  });
  it('aceita CNPJ alfanumérico', () => {
    const chave = comDv('35261212ABC34501DE3555001000000001112345678');
    expect(lerChaveAcesso(chave).emitente).toBe('12ABC34501DE35');
  });
  it('extrai o CPF nas séries 920 a 969', () => {
    const chave = comDv('3526120001234567890955920000000001112345678');
    expect(lerChaveAcesso(chave).emitente).toBe('12345678909');
  });
  it.each([
    ['123', '44 caracteres'],
    ['35261211222333000181550010000000011123456789', 'dígito verificador'],
    [comDv('3526121122233300018157001000000001112345678'), 'modelo 57'],
  ])('recusa %s', (chave, motivo) => {
    expect(() => lerChaveAcesso(chave)).toThrow(motivo);
  });
});
