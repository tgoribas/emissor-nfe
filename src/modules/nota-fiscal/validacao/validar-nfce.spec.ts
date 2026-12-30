import { errosNfce } from './validar-nfce';
import { validarNota } from './validar-nota';

const emitente = { cnpj: '11222333000181', codigoMunicipioIbge: '3550308', uf: 'SP', regimeTributario: '1' } as any;
const item = { cfop: '5102', quantidadeComercial: 1, valorUnitario: 100, icmsCst: '102' };
const endereco = {
  logradouro: 'Rua Um', numero: '1', bairro: 'Centro', codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100',
};
const cliente = { cpfCnpj: '12345678909', nome: 'Cliente', ...endereco };
const erros = (extra = {}, emit = {}) =>
  errosNfce({ modelo: '65', itens: [item], ...extra } as any, { ...emitente, ...emit }).join('; ');

it('aceita venda presencial sem destinatário', () => {
  expect(erros()).toBe('');
  expect(() => validarNota({ modelo: '65', itens: [item] } as any, emitente)).not.toThrow();
});

it.each([
  ['706', { tipoDocumento: '0' }, 'saída'],
  ['715', { finalidadeEmissao: '4' }, 'finalidadeEmissao'],
  ['716', { consumidorFinal: '0' }, 'consumidorFinal'],
  ['contingência', { tipoEmissao: '9' }, 'contingência'],
  ['705', { dataSaidaEntrada: '2026-12-29' }, 'dataSaidaEntrada'],
  ['704', { dataEmissao: '2026-01-01' }, 'hora atual'],
  ['708', { chaveNotaReferenciada: '1' }, 'chaveNotaReferenciada'],
  ['760', { cobranca: {} }, 'cobranca'],
  ['753', { transporte: { modalidadeFrete: '0' } }, 'transporte'],
  ['670', { entrega: {} }, 'entrega'],
  ['237', { destinatario: { cpfCnpj: '11111111111' } }, 'inválido'],
  ['220', { destinatario: { cpfCnpj: '11.222.333/0001-81' } }, 'emitente'],
  ['indIEDest', { destinatario: { cpfCnpj: '12345678909', indicadorIeDest: '1' } }, 'indicadorIeDest'],
  ['endereço incompleto', { destinatario: { cpfCnpj: '12345678909', uf: 'SP' } }, 'completo'],
  ['787', { presencaComprador: '4' }, 'exige destinatario'],
  ['788', { presencaComprador: '4', destinatario: { cpfCnpj: '12345678909' } }, 'exige destinatario'],
  ['750', { itens: [{ ...item, valorUnitario: 10000.01 }] }, 'exige destinatario'],
  ['780', { destinatario: cliente, itens: [{ ...item, valorUnitario: 200001 }] }, 'não pode passar'],
  ['899', { pagamentos: [{ formaPagamento: '90', valorPagamento: 100 }] }, 'formaPagamento 90'],
  ['865', { pagamentos: [{ formaPagamento: '01', valorPagamento: 99 }] }, 'menor que o total'],
  ['866', { pagamentos: [{ formaPagamento: '01', valorPagamento: 101 }] }, 'envie valorTroco'],
  ['725', { itens: [{ ...item, cfop: '5949' }] }, 'CFOP 5949'],
  ['383', { itens: [{ ...item, icmsCst: '101' }] }, 'icmsCst 101'],
  ['386', { itens: [{ ...item, icmsCst: '500' }] }, 'CFOP 5102'],
  ['742', { itens: [{ ...item, ipiCst: '50' }] }, 'IPI'],
])('recusa o que a SEFAZ recusaria: %s', (_rejeicao, extra, mensagem) => {
  expect(erros(extra)).toContain(mensagem);
});

it('usa os CST do regime normal e as exceções da UF', () => {
  expect(erros({ itens: [{ ...item, icmsCst: '00' }] }, { regimeTributario: '3' })).toBe('');
  expect(erros({ itens: [{ ...item, icmsCst: '10' }] }, { regimeTributario: '3' })).toContain('icmsCst 10');
  expect(erros({ itens: [{ ...item, cfop: '5949', icmsCst: '900' }] }, { uf: 'RS' })).toBe('');
});

it('presença do comprador: só 1 e 4, e a entrega pede o indicador de intermediador', () => {
  const validar = (extra: any) => {
    try {
      validarNota({ modelo: '65', itens: [item], ...extra } as any, emitente);
      return '';
    } catch (e) {
      return JSON.stringify(e.getResponse());
    }
  };
  expect(validar({ presencaComprador: '2' })).toContain('use 1, 4');
  expect(validar({ presencaComprador: '4', destinatario: cliente })).toContain('indicadorIntermediador');
  expect(validar({ presencaComprador: '4', destinatario: cliente, indicadorIntermediador: '0' })).toBe('');
});

it('o troco tem de bater com os pagamentos, nos dois modelos (rejeição 869)', () => {
  const nota = (extra: any) => () => validarNota({ destinatario: cliente, itens: [item], ...extra } as any, emitente);
  const pagamentos = [{ formaPagamento: '01', valorPagamento: 150 }];
  for (const modelo of ['55', '65']) {
    expect(nota({ modelo, pagamentos, valorTroco: 50 })).not.toThrow();
    expect(nota({ modelo, pagamentos, valorTroco: 40 })).toThrow();
    expect(nota({ modelo, valorTroco: 50 })).toThrow();
  }
});
