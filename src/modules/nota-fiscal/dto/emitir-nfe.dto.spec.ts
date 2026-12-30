import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EmitirNfeDto } from './emitir-nfe.dto';

const corpo = (extra = {}) => ({
  emitenteId: '7f7a2f0e-3f0b-4f0e-9d0a-0d6c1b1f2a3b',
  naturezaOperacao: 'VENDA',
  itens: [{
    codigo: 'P1', descricao: 'Café', ncm: '09012100', cfop: '5102', unidadeComercial: 'UN',
    quantidadeComercial: 1, valorUnitario: 10,
  }],
  ...extra,
});
const camposInvalidos = (dados: object) =>
  validateSync(plainToInstance(EmitirNfeDto, dados), { whitelist: true, forbidNonWhitelisted: true }).flatMap((erro) =>
    erro.children.length ? erro.children.map((filho) => `${erro.property}.${filho.property}`) : [erro.property],
  );

describe('EmitirNfeDto', () => {
  it('no modelo 65 o destinatário pode faltar ou ter só o documento', () => {
    expect(camposInvalidos(corpo({ modelo: '65' }))).toEqual([]);
    expect(camposInvalidos(corpo({ modelo: '65', destinatario: { cpfCnpj: '12345678909' } }))).toEqual([]);
  });
  it('no modelo 55 o destinatário continua com nome e endereço obrigatórios', () => {
    for (const modelo of ['55', undefined]) {
      expect(camposInvalidos(corpo({ modelo, destinatario: { cpfCnpj: '12345678909' } }))).toEqual(
        expect.arrayContaining(['destinatario.nome', 'destinatario.logradouro', 'destinatario.cep']),
      );
    }
  });
  it('recusa modelo desconhecido e idempotente que não seja booleano', () => {
    expect(camposInvalidos(corpo({ modelo: '57', idempotente: 'sim' }))).toEqual(
      expect.arrayContaining(['modelo', 'idempotente']),
    );
  });
});
