import { errosOperacao } from './validar-operacao';

const emitente = { uf: 'SP', regimeTributario: '3' } as any;
const intermediador = { cnpj: '11.222.333/0001-81', identificador: 'loja-exemplo' };
const difal = { icmsBaseCalculoUfDestino: 100, icmsAliquotaInternaUfDestino: 18, icmsValorUfDestino: 6 };
const nota = (extra = {}, item = {}, uf = 'SP') =>
  ({ destinatario: { uf }, itens: [{ cfop: uf === 'SP' ? '5102' : '6108', icmsCst: '00', ...item }], ...extra }) as any;
const contribuinte = { destinatario: { uf: 'MG', indicadorIeDest: '1' }, consumidorFinal: '0' };
const entrega = (uf: string, codigoMunicipioIbge: string, extra = {}) => ({
  logradouro: 'Rua Dois', numero: '9', bairro: 'Centro', codigoMunicipioIbge, municipio: 'Cidade', uf, cep: '30130002', ...extra,
});
const emMG = entrega('MG', '3106200');
const emSP = entrega('SP', '3550308');
const devolucao = (retirada: any, item = {}, uf = 'SP') =>
  nota({ tipoDocumento: '0', finalidadeEmissao: '4', retirada }, { cfop: '2202', ...item }, uf);
const erros = (dto: any) => errosOperacao(dto, emitente).join(' | ');

describe('errosOperacao', () => {
  it.each([
    ['venda presencial', nota()],
    ['venda no próprio site', nota({ presencaComprador: '2', indicadorIntermediador: '0' })],
    ['venda em marketplace', nota({ presencaComprador: '2', indicadorIntermediador: '1', intermediador })],
    ['devolução de venda pela internet', nota({ presencaComprador: '2', finalidadeEmissao: '4', tipoDocumento: '0' })],
    ['venda interestadual a consumidor', nota({}, { icmsAliquota: 12, ...difal }, 'MG')],
    ['venda interestadual a contribuinte com ST', nota(contribuinte, {
      cfop: '6403', icmsCst: '10', icmsAliquota: 12, cest: '2106300',
      icmsStMva: 40, icmsStBaseCalculo: 140, icmsStAliquota: 18, icmsStValor: 13.2,
    }, 'MG')],
    ['pagamento 99 com descrição', nota({ pagamentos: [{ formaPagamento: '99', descricaoPagamento: 'Permuta', valorPagamento: 1 }] })],
    ['comprador de SP com entrega em MG', nota({ entrega: emMG }, { cfop: '6108', icmsAliquota: 12, ...difal })],
    ['comprador de MG com entrega em SP', nota({ entrega: emSP }, { cfop: '5102', icmsAliquota: 18 }, 'MG')],
    ['entrega a outra pessoa', nota({ entrega: { ...emSP, nome: 'Bia', cpfCnpj: '111.444.777-35' } })],
    ['devolução de comprador de SP, retirada em MG', devolucao(emMG, difal)],
    ['devolução de comprador de MG, retirada em SP', devolucao(emSP, { cfop: '1202' }, 'MG')],
  ])('aceita %s', (_nome, dto) => {
    expect(erros(dto)).toBe('');
  });

  it.each([
    ['internet sem indicador', nota({ presencaComprador: '2' }), 'indicadorIntermediador'],
    ['indicador sem presença', nota({ presencaComprador: '0', indicadorIntermediador: '0' }), 'presencaComprador 0'],
    ['marketplace sem intermediador', nota({ presencaComprador: '2', indicadorIntermediador: '1' }), 'envie intermediador'],
    ['intermediador em site próprio', nota({ presencaComprador: '2', indicadorIntermediador: '0', intermediador }), 'só é aceito'],
    ['CNPJ do intermediador inválido', nota({ presencaComprador: '2', indicadorIntermediador: '1', intermediador: { ...intermediador, cnpj: '11222333000182' } }), 'intermediador.cnpj'],
    ['entrega a domicílio', nota({ presencaComprador: '4' }), 'presencaComprador'],
    ['pagamento 99 sem descrição', nota({ pagamentos: [{ formaPagamento: '99', valorPagamento: 1 }] }), 'descricaoPagamento é obrigatório'],
    ['descrição em outro pagamento', nota({ pagamentos: [{ formaPagamento: '01', descricaoPagamento: 'x', valorPagamento: 1 }] }), 'descricaoPagamento só é aceito'],
    ['CST não suportado', nota({}, { icmsCst: '51' }), 'Item 1: icmsCst 51'],
    ['falta de DIFAL', nota({}, {}, 'MG'), 'Item 1: informe o DIFAL'],
    ['CST 70 a não contribuinte', nota({}, { icmsCst: '70' }), 'não contribuinte'],
    ['CST 10 interestadual a não contribuinte', nota({}, { icmsCst: '10' }, 'MG'), 'não contribuinte'],
    ['alíquota interna em venda interestadual', nota({}, { icmsAliquota: 18, ...difal }, 'MG'), 'máximo 12%'],
    ['FCP próprio em venda com DIFAL', nota({}, { icmsAliquota: 12, ...difal, fcpPercentual: 2 }, 'MG'), 'fcpValorUfDestino'],
    ['entrega em outra UF sem DIFAL', nota({ entrega: emMG }, { cfop: '6108' }), 'informe o DIFAL'],
    ['entrega em outra UF com CFOP interno', nota({ entrega: emMG }), 'CFOP 5102'],
    ['entrega na UF do emitente com CFOP interestadual', nota({ entrega: emSP }, { cfop: '6108' }, 'MG'), 'CFOP 6108'],
    ['entrega na UF do emitente com DIFAL', nota({ entrega: emSP }, { cfop: '5102', ...difal }, 'MG'), 'DIFAL só é aceito'],
    ['alíquota de 12% com entrega na Bahia', nota({ entrega: entrega('BA', '2927408') }, { cfop: '6108', icmsAliquota: 12, ...difal }, 'MG'), 'máximo 7%'],
    ['nome de quem recebe sem documento', nota({ entrega: { ...emSP, nome: 'Bia' } }), 'entrega.cpfCnpj'],
    ['CPF de quem recebe inválido', nota({ entrega: { ...emSP, cpfCnpj: '11144477736' } }), 'entrega.cpfCnpj'],
    ['município de outra UF', nota({ entrega: entrega('MG', '3550308') }), 'entrega.codigoMunicipioIbge'],
    ['entrega no exterior', nota({ entrega: entrega('EX', '9999999') }), 'entrega.uf'],
    ['entrega em nota de entrada', nota({ tipoDocumento: '0', entrega: emSP }, { cfop: '1202' }), 'só é aceita em nota de saída'],
    ['entrega com destinatário no exterior', nota({ entrega: emSP, destinatario: { uf: 'EX' } }), 'exterior'],
    ['retirada em outra UF com CFOP interno', devolucao(emMG, { cfop: '1202' }), 'use 2.xxx'],
    ['retirada na UF do emitente com DIFAL', devolucao(emSP, { cfop: '1202', ...difal }, 'MG'), 'DIFAL só é aceito'],
    ['nome na retirada sem documento', devolucao({ ...emMG, nome: 'Bia' }), 'retirada.cpfCnpj'],
    ['município da retirada de outra UF', devolucao(entrega('MG', '3550308')), 'retirada.codigoMunicipioIbge'],
    ['retirada em nota de saída', nota({ retirada: emSP }), 'retirada só é aceita em nota de entrada'],
  ])('recusa %s', (_nome, dto, motivo) => {
    expect(erros(dto)).toContain(motivo);
  });

  it('CST 10 a não contribuinte é aceito em venda interna', () => {
    expect(erros(nota({}, { icmsCst: '10' }))).not.toContain('não contribuinte');
  });
});
