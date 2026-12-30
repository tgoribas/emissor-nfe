import { cnpjValido } from '../../../common/utils/cnpj.util';
import { cpfValido } from '../../../common/utils/cpf.util';
import { formatarDataFiscal, parseDataFiscal } from '../../../common/utils/data-fiscal.util';
import { caracteresInvalidos } from '../../../common/utils/texto-fiscal.util';
import { EmitirNfseDto } from '../dto/emitir-nfse.dto';

/** Subitens de construção civil, que exigem os dados da obra (rejeições E0370 e E0372). */
const SERVICOS_COM_OBRA = [
  '070201', '070202', '070401', '070501', '070502', '070601', '070602',
  '070701', '070801', '071701', '071901', '141403', '141404',
];
/** cIndOp de operações com imóvel, que exigem um grupo do leiaute ainda não suportado aqui. */
const OPERACOES_COM_IMOVEL = ['020101', '020102', '020201', '020202', '020301', '020401'];

export function semIncidenciaDeIss(dto: EmitirNfseDto): boolean {
  if (dto.valores.tributacaoIss) return dto.valores.tributacaoIss === 'NAO_INCIDENCIA';
  return dto.servico.codigoTributacaoNacional.startsWith('99');
}

const centavos = (valor?: number) => Math.round((valor || 0) * 100);

/**
 * Regras do leiaute que dá para conferir sem consultar cadastros. O código entre
 * parênteses é o da rejeição que o sistema nacional devolveria.
 * As que dependem do convênio do município ou da data de vigência ficam com o sistema nacional.
 */
export function validarNfse(dto: EmitirNfseDto, cnpjEmitente: string, agora = new Date()): string[] {
  const erros: string[] = [];
  const exigir = (condicao: boolean, mensagem: string) => {
    if (!condicao) erros.push(mensagem);
  };
  const { prestador, tomador, servico, valores, ibsCbs } = dto;
  const mei = prestador.optanteSimples === 'MEI';
  const meEpp = prestador.optanteSimples === 'ME_EPP';
  const regimeEspecial = prestador.regimeEspecial || '0';
  const semIss = semIncidenciaDeIss(dto);
  const codigo = servico.codigoTributacaoNacional;

  // Datas
  const competencia = parseDataFiscal(dto.dataCompetencia);
  const dataReal =
    !isNaN(competencia.getTime()) && formatarDataFiscal(competencia).startsWith(dto.dataCompetencia);
  exigir(dataReal, `dataCompetencia ${dto.dataCompetencia} não existe no calendário`);
  exigir(
    dto.dataCompetencia <= formatarDataFiscal(agora).slice(0, 10),
    'dataCompetencia não pode ser futura (E0015)',
  );

  // Prestador
  exigir(!meEpp || !!prestador.regimeApuracaoSimples, 'regimeApuracaoSimples é obrigatório para ME_EPP (E0162)');
  exigir(meEpp || !prestador.regimeApuracaoSimples, 'regimeApuracaoSimples só vale para ME_EPP (E0166)');
  exigir(
    regimeEspecial === '0' || !(mei || (meEpp && prestador.regimeApuracaoSimples === '1')),
    'regimeEspecial deve ser 0 para MEI e para ME_EPP com ISS apurado no Simples (E0174, E0175)',
  );

  // Pessoas
  const conferirDocumento = (campo: string, valor: string) =>
    exigir(valor.length === 11 ? cpfValido(valor) : cnpjValido(valor), `${campo} inválido`);
  if (tomador) {
    conferirDocumento('tomador.cpfCnpj', tomador.cpfCnpj);
    exigir(tomador.cpfCnpj !== cnpjEmitente, 'o tomador não pode ser o próprio prestador (E0202)');
  }
  if (ibsCbs?.destinatario) conferirDocumento('ibsCbs.destinatario.cpfCnpj', ibsCbs.destinatario.cpfCnpj);

  // Serviço
  exigir(
    !/^99(03|04|05)/.test(codigo),
    `o serviço ${codigo} (locação de bens ou condomínio) usa grupos do leiaute que este emissor ainda não monta`,
  );
  exigir(!mei || !servico.codigoTributacaoMunicipal, 'MEI não informa codigoTributacaoMunicipal (E0313)');
  exigir(servico.codigoTributacaoMunicipal !== '000', 'codigoTributacaoMunicipal não pode ser 000 (E0315)');
  const exigeObra = SERVICOS_COM_OBRA.includes(codigo);
  exigir(!exigeObra || !!servico.obra, `servico.obra é obrigatório para o serviço ${codigo} (E0370)`);
  exigir(
    !servico.obra || exigeObra || codigo === '990101',
    `servico.obra não é permitido para o serviço ${codigo} (E0372)`,
  );
  if (servico.obra) {
    const formas = [servico.obra.codigo, servico.obra.cib, servico.obra.endereco].filter(Boolean).length;
    exigir(formas === 1, 'servico.obra deve ter exatamente um entre codigo, cib e endereco');
  }

  // Valores
  const total = centavos(valores.servico);
  const menorQueServico = (campo: string, valor: number | undefined, rejeicao: string) =>
    exigir(centavos(valor) < total, `${campo} deve ser menor que valores.servico (${rejeicao})`);
  menorQueServico('descontoIncondicionado', valores.descontoIncondicionado, 'E0431');
  menorQueServico('descontoCondicionado', valores.descontoCondicionado, 'E0432');
  if (valores.deducoes) {
    exigir(!mei, 'MEI não informa deducoes (E0436)');
    exigir(!semIss, 'deducoes só valem para serviço tributável pelo ISS (E0435)');
    exigir(regimeEspecial === '0', 'deducoes não são permitidas com regimeEspecial (E0445)');
    exigir(
      centavos(valores.deducoes) + centavos(valores.descontoIncondicionado) <= total,
      'deducoes e descontoIncondicionado somados passam de valores.servico',
    );
  }

  // ISS
  if (codigo.startsWith('99')) {
    exigir(semIss, `o serviço ${codigo} não tem ISS: use tributacaoIss NAO_INCIDENCIA (E0532)`);
  }
  if (valores.issRetido) {
    exigir(!mei, 'MEI não tem retenção de ISS (E0583)');
    exigir(!semIss, 'não há retenção de ISS em serviço sem incidência (E0580)');
    exigir(regimeEspecial === '0', 'não há retenção de ISS com regimeEspecial (E0588)');
    exigir(!!tomador?.endereco, 'a retenção de ISS exige o tomador com endereço (E0204, E0241)');
  }
  if (valores.aliquotaIss !== undefined && valores.aliquotaIss !== null) {
    exigir(!mei, 'MEI não informa aliquotaIss (E0600)');
    exigir(!semIss, 'não há aliquotaIss em serviço sem incidência (E0602)');
    exigir(regimeEspecial === '0', 'aliquotaIss não é permitida com regimeEspecial (E0604)');
    exigir(valores.aliquotaIss <= 5, 'aliquotaIss não pode passar de 5% (E0595)');
  }
  if (meEpp && prestador.regimeApuracaoSimples === '1' && !semIss) {
    exigir(
      !valores.issRetido || valores.aliquotaIss >= 1.8,
      'ME_EPP com ISS retido deve informar aliquotaIss de pelo menos 1,8% (E0621, E0628)',
    );
    exigir(
      valores.issRetido || valores.aliquotaIss === undefined || valores.aliquotaIss === null,
      'ME_EPP com ISS no Simples só informa aliquotaIss quando há retenção (E0625, E0631)',
    );
  }

  // Retenções federais
  const { pis, cofins, csll, inss, irrf } = valores.retencoes || {};
  const contribuicoes = centavos(pis) + centavos(cofins) + centavos(csll);
  const retido = contribuicoes + centavos(inss) + centavos(irrf);
  exigir(!mei || retido === 0, 'MEI não informa retenções federais (E0676)');
  exigir(
    centavos(valores.descontoIncondicionado) + centavos(valores.descontoCondicionado) + retido <= total,
    'descontos e retenções somados passam de valores.servico (E0428)',
  );
  if (retido) {
    exigir(centavos(inss) < total, 'retencoes.inss deve ser menor que valores.servico (E0699)');
    exigir(centavos(irrf) < total, 'retencoes.irrf deve ser menor que valores.servico (E0700)');
  }

  // Total aproximado de tributos
  if (prestador.optanteSimples === 'NAO') {
    exigir(
      !!valores.tributosPorEsfera,
      'não optante deve informar valores.tributosPorEsfera (federal, estadual e municipal) (E0713)',
    );
  }
  if (meEpp) {
    exigir(
      valores.totalTributosPercentual !== undefined && valores.totalTributosPercentual !== null,
      'ME_EPP deve informar valores.totalTributosPercentual, a alíquota do Simples (E0712)',
    );
  }

  // IBS e CBS
  if (ibsCbs) {
    exigir(!!servico.codigoNbs, 'codigoNbs é obrigatório quando ibsCbs é informado (E0322)');
    exigir(
      ibsCbs.classificacaoTributaria.startsWith(ibsCbs.cst),
      'ibsCbs.classificacaoTributaria deve começar pelo cst (E0959)',
    );
    exigir(
      !ibsCbs.tributacaoRegular ||
        ibsCbs.tributacaoRegular.classificacaoTributaria.startsWith(ibsCbs.tributacaoRegular.cst),
      'ibsCbs.tributacaoRegular.classificacaoTributaria deve começar pelo cst',
    );
    exigir(!ibsCbs.tipoEnteGovernamental || !!ibsCbs.tipoOperacao, 'compra governamental exige ibsCbs.tipoOperacao (E0903)');
    const exigeReferencia = ['2', '3'].includes(ibsCbs.tipoOperacao);
    exigir(!exigeReferencia || !!ibsCbs.notasReferenciadas, 'tipoOperacao 2 e 3 exigem notasReferenciadas (E0905)');
    exigir(exigeReferencia || !ibsCbs.notasReferenciadas, 'notasReferenciadas só valem com tipoOperacao 2 ou 3 (E0906)');
    exigir(
      exigeObra || !OPERACOES_COM_IMOVEL.includes(ibsCbs.indicadorOperacao),
      `indicadorOperacao ${ibsCbs.indicadorOperacao} exige os dados do imóvel, que este emissor ainda não monta (E0932)`,
    );
  }

  conferirTextos(dto, '', erros);
  return erros;
}

/** Aponta textos com caracteres que o schema recusa, como emojis. */
function conferirTextos(valor: any, caminho: string, erros: string[]): void {
  if (typeof valor === 'string') {
    const invalidos = caracteresInvalidos(valor);
    if (invalidos.length) erros.push(`${caminho} tem caracteres não aceitos: ${invalidos.join(' ')}`);
  } else if (valor && typeof valor === 'object') {
    for (const [campo, filho] of Object.entries(valor)) {
      if (campo !== 'referenciaExterna') conferirTextos(filho, caminho ? `${caminho}.${campo}` : campo, erros);
    }
  }
}
