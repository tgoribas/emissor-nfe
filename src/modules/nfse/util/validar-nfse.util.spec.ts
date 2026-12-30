import { EmitirNfseDto } from '../dto/emitir-nfse.dto';
import { AGORA, pedidoExemplo } from './exemplo-nfse.fixture';
import { validarNfse } from './validar-nfse.util';

const validar = (mudar: (dto: EmitirNfseDto) => void) => {
  const dto = pedidoExemplo();
  mudar(dto);
  return validarNfse(dto, '11222333000181', AGORA).join('\n');
};

describe('validarNfse', () => {
  it('aceita o pedido de exemplo', () => {
    expect(validar(() => undefined)).toBe('');
  });

  it('aceita ME_EPP com ISS retido', () => {
    expect(
      validar((d) => {
        d.prestador = { optanteSimples: 'ME_EPP', regimeApuracaoSimples: '1' };
        d.valores = { servico: 100, issRetido: true, aliquotaIss: 2.01, totalTributosPercentual: 6 };
      }),
    ).toBe('');
  });

  it('aceita MEI sem informar tributos', () => {
    expect(
      validar((d) => {
        d.prestador = { optanteSimples: 'MEI' };
        d.valores = { servico: 100, issRetido: false };
        d.ibsCbs = undefined;
      }),
    ).toBe('');
  });

  it.each<[string, (d: EmitirNfseDto) => void, string]>([
    ['data inexistente', (d) => (d.dataCompetencia = '2026-02-30'), 'não existe no calendário'],
    ['mês inexistente', (d) => (d.dataCompetencia = '2026-13-01'), 'não existe no calendário'],
    ['competência futura', (d) => (d.dataCompetencia = '2026-12-30'), 'E0015'],
    ['tomador com CNPJ inválido', (d) => (d.tomador.cpfCnpj = '12345678000100'), 'tomador.cpfCnpj inválido'],
    ['tomador igual ao prestador', (d) => (d.tomador.cpfCnpj = '11222333000181'), 'E0202'],
    ['ME_EPP sem regime de apuração', (d) => (d.prestador.optanteSimples = 'ME_EPP'), 'E0162'],
    ['regime de apuração em não optante', (d) => (d.prestador.regimeApuracaoSimples = '1'), 'E0166'],
    ['obra ausente', (d) => (d.servico.codigoTributacaoNacional = '070201'), 'E0370'],
    ['obra indevida', (d) => (d.servico.obra = { codigo: '1' }), 'E0372'],
    ['locação', (d) => (d.servico.codigoTributacaoNacional = '990301'), 'ainda não monta'],
    ['ISS retido sem tomador', (d) => { d.tomador = undefined; d.valores.issRetido = true; }, 'E0204'],
    ['alíquota acima de 5%', (d) => (d.valores.aliquotaIss = 5.01), 'E0595'],
    ['desconto igual ao serviço', (d) => (d.valores.descontoIncondicionado = 1500.5), 'E0431'],
    ['retenções acima do total', (d) => (d.valores.retencoes = { irrf: 1000, inss: 600 }), 'E0428'],
    ['não optante sem tributos por esfera', (d) => (d.valores.tributosPorEsfera = undefined), 'E0713'],
    ['IBS/CBS sem NBS', (d) => (d.servico.codigoNbs = undefined), 'E0322'],
    ['cClassTrib de outro CST', (d) => (d.ibsCbs.cst = '200'), 'E0959'],
    ['emoji na descrição', (d) => (d.servico.descricao = 'Festa 🎉'), 'servico.descricao tem caracteres'],
  ])('recusa %s', (_nome, mudar, esperado) => {
    expect(validar(mudar)).toContain(esperado);
  });
});
