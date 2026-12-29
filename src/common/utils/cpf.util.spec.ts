import { cpfValido } from './cpf.util';

it.each(['12345678909', '111.444.777-35'])('aceita %s', (cpf) => {
  expect(cpfValido(cpf)).toBe(true);
});
it.each(['', '12345678900', '11111111111', '11222333000181'])('recusa "%s"', (cpf) => {
  expect(cpfValido(cpf)).toBe(false);
});
