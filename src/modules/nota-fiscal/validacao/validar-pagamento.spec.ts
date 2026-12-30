import { errosPagamento } from './validar-pagamento';

const erros = (dados: object) => errosPagamento({ valorPagamento: 1, ...dados } as any).join(' | ');
const integrado = { tipoIntegracao: '1', cnpjInstituicaoPagamento: '11.222.333/0001-81', codigoAutorizacao: 'E123' };

it.each([
  ['PIX sem dados da transação', { formaPagamento: '17' }],
  ['PIX integrado', { formaPagamento: '17', ...integrado }],
  ['cartão não integrado', { formaPagamento: '04', tipoIntegracao: '2' }],
  ['cartão integrado', { formaPagamento: '03', bandeira: '01', ...integrado }],
  ['boleto', { formaPagamento: '15' }],
  ['outros com descrição', { formaPagamento: '99', descricaoPagamento: 'Permuta' }],
])('aceita %s', (_nome, dados) => {
  expect(erros(dados)).toBe('');
});

it.each([
  ['integrado sem autorização', { formaPagamento: '03', tipoIntegracao: '1' }, 'exige cnpjInstituicaoPagamento'],
  ['CNPJ inválido', { formaPagamento: '17', cnpjInstituicaoPagamento: '11222333000180' }, 'inválido'],
  ['bandeira no PIX', { formaPagamento: '17', bandeira: '01' }, 'bandeira'],
  ['dados de cartão no boleto', { formaPagamento: '15', tipoIntegracao: '2' }, 'só são aceitos'],
  ['outros sem descrição', { formaPagamento: '99' }, 'descricaoPagamento'],
  ['descrição no PIX', { formaPagamento: '17', descricaoPagamento: 'Pix' }, 'descricaoPagamento'],
])('recusa %s', (_nome, dados, mensagem) => {
  expect(erros(dados)).toContain(mensagem);
});
