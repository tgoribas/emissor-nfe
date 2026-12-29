import { cnpjValido } from './cnpj.util';

it.each(['11222333000181', '11.222.333/0001-81', '12ABC34501DE35'])('aceita %s', (cnpj) => {
  expect(cnpjValido(cnpj)).toBe(true);
});
it.each(['', '11222333000182', '00000000000000', '12345678909', '12ABC34501DE36'])('recusa "%s"', (cnpj) => {
  expect(cnpjValido(cnpj)).toBe(false);
});
