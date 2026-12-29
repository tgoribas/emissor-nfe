import { BadRequestException } from '@nestjs/common';
import { calcularDvChave } from '../../../common/utils/chave-acesso.util';
import { validarFinalidade } from './validar-finalidade';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;
const propria = comDv('3526121122233300018155001000000001112345678');
const fornecedor = comDv('3526124455566600018155001000000001112345678');
const emitente = { cnpj: '11.222.333/0001-81', codigoMunicipioIbge: '3550308' };
const item = (extra = {}) => ({ cfop: '5202', quantidadeComercial: 1, ...extra });
const nota = (finalidadeEmissao: string, extra = {}, itens: any[] = [item()]) =>
  ({ finalidadeEmissao, itens, ...extra }) as any;

const erros = (dto: any): string[] => {
  try {
    validarFinalidade(dto, emitente);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return e.getResponse().message;
  }
};

describe('validarFinalidade', () => {
  it.each([
    ['devolução com chave na nota', nota('4', { chaveNotaReferenciada: fornecedor })],
    ['devolução com chave no item', nota('4', {}, [item({ chaveNotaReferenciada: fornecedor, numeroItemReferenciado: 2 })])],
    ['devolução de vasilhame sem chave', nota('4', {}, [item({ cfop: '5.921' })])],
    ['devolução com pagamento 90', nota('4', { chaveNotaReferenciada: fornecedor, pagamentos: [{ formaPagamento: '90', valorPagamento: 0 }] })],
    ['devolução de venda própria', nota('4', { tipoDocumento: '0', chaveNotaReferenciada: propria }, [item({ cfop: '1202' })])],
    ['complementar de imposto', nota('2', { chaveNotaReferenciada: propria }, [item({ quantidadeComercial: 0 })])],
    ['nota normal', nota('1')],
    ['nota normal com referência', nota('1', { chaveNotaReferenciada: propria })],
  ])('aceita %s', (_nome, dto) => {
    expect(erros(dto)).toEqual([]);
  });

  it.each([
    ['devolução sem chave', nota('4'), 'Item 1: informe chaveNotaReferenciada'],
    ['chave na nota e no item', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ chaveNotaReferenciada: fornecedor })]), 'não nos dois'],
    ['chave inválida', nota('4', { chaveNotaReferenciada: '123' }), '44 caracteres'],
    ['número do item sem chave no item', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ numeroItemReferenciado: 1 })]), 'numeroItemReferenciado exige'],
    ['CFOP de entrada em nota de saída', nota('4', { chaveNotaReferenciada: propria }, [item({ cfop: '1202' })]), 'tipoDocumento "0"'],
    ['pagamento em devolução', nota('4', { chaveNotaReferenciada: fornecedor, pagamentos: [{ formaPagamento: '01', valorPagamento: 9 }] }), 'não envie pagamentos'],
    ['complementar sem chave', nota('2'), 'exige chaveNotaReferenciada'],
    ['complementar com chave no item', nota('2', {}, [item({ chaveNotaReferenciada: propria })]), 'só é aceita em devolução'],
    ['complementar de nota de outro emitente', nota('2', { chaveNotaReferenciada: fornecedor }), 'mesmo emitente'],
    ['IPI devolvido fora de devolução', nota('1', {}, [item({ percentualDevolvido: 100, ipiDevolvidoValor: 5 })]), 'só são aceitos em devolução'],
    ['IPI devolvido sem percentual', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ ipiDevolvidoValor: 5 })]), 'envie percentualDevolvido e ipiDevolvidoValor juntos'],
    ['quantidade zero em nota normal', nota('1', {}, [item({ quantidadeComercial: 0 })]), 'quantidadeComercial'],
  ])('recusa %s', (_nome, dto, motivo) => {
    expect(erros(dto).join(' | ')).toContain(motivo);
  });

  it('lista os erros de todos os itens', () => {
    expect(erros(nota('4', {}, [item(), item()]))).toHaveLength(2);
  });
});
