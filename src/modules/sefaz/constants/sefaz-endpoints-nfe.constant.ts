import { SefazServicoEnum as S } from '../enum/sefaz-servico.enum';

/**
 * Web services da NF-e (modelo 55), versão 4.00.
 * Fonte: páginas "Web Services" do Portal Nacional da NF-e, conferidas em 30/12/2026:
 * https://www.nfe.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=OUC/YVNWZfo= (produção)
 * https://hom.nfe.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=OUC/YVNWZfo= (homologação)
 */
type Caminhos = Record<S, string>;

function montarCaminhos(formato: (servico: string) => string): Caminhos {
  return Object.fromEntries(Object.values(S).map((servico) => [servico, formato(servico)])) as Caminhos;
}

const PADRAO = montarCaminhos((servico) => servico);
/** SP */
const MINUSCULO_ASMX = montarCaminhos((servico) => `${servico.toLowerCase()}.asmx`);
/** BA e SVAN */
const PASTA_ASMX = montarCaminhos((servico) => `${servico}/${servico}.asmx`);
/** AM e MT */
const CAMINHOS_AXIS: Caminhos = {
  [S.AUTORIZACAO]: 'NfeAutorizacao4',
  [S.RET_AUTORIZACAO]: 'NfeRetAutorizacao4',
  [S.INUTILIZACAO]: 'NfeInutilizacao4',
  [S.CONSULTA_PROTOCOLO]: 'NfeConsulta4',
  [S.STATUS_SERVICO]: 'NfeStatusServico4',
  [S.RECEPCAO_EVENTO]: 'RecepcaoEvento4',
};
/** RS e SVRS */
const CAMINHOS_RS: Caminhos = {
  [S.AUTORIZACAO]: 'NfeAutorizacao/NFeAutorizacao4.asmx',
  [S.RET_AUTORIZACAO]: 'NfeRetAutorizacao/NFeRetAutorizacao4.asmx',
  [S.INUTILIZACAO]: 'nfeinutilizacao/nfeinutilizacao4.asmx',
  [S.CONSULTA_PROTOCOLO]: 'NfeConsulta/NfeConsulta4.asmx',
  [S.STATUS_SERVICO]: 'NfeStatusServico/NfeStatusServico4.asmx',
  [S.RECEPCAO_EVENTO]: 'recepcaoevento/recepcaoevento4.asmx',
};

interface Autorizador {
  /** Endereço base por ambiente: 1 = produção, 2 = homologação. */
  base: Record<'1' | '2', string>;
  caminhos: Caminhos;
}

/** Sefaz Virtual do RS */
const SVRS: Autorizador = {
  base: { '1': 'https://nfe.svrs.rs.gov.br/ws/', '2': 'https://nfe-homologacao.svrs.rs.gov.br/ws/' },
  caminhos: CAMINHOS_RS,
};
/** Sefaz Virtual do Ambiente Nacional */
const SVAN: Autorizador = {
  base: { '1': 'https://www.sefazvirtual.fazenda.gov.br/', '2': 'https://hom.sefazvirtual.fazenda.gov.br/' },
  caminhos: PASTA_ASMX,
};

/**
 * As 27 UFs, uma a uma. Uma UF fora da lista não tem endereço: mandar para a SVRS
 * a nota de quem ela não atende só trocaria o erro por uma rejeição.
 */
const AUTORIZADORES: Record<string, Autorizador> = {
  AM: {
    base: {
      '1': 'https://nfe.sefaz.am.gov.br/services2/services/',
      '2': 'https://homnfe.sefaz.am.gov.br/services2/services/',
    },
    caminhos: CAMINHOS_AXIS,
  },
  BA: {
    base: { '1': 'https://nfe.sefaz.ba.gov.br/webservices/', '2': 'https://hnfe.sefaz.ba.gov.br/webservices/' },
    caminhos: PASTA_ASMX,
  },
  GO: {
    base: {
      '1': 'https://nfe.sefaz.go.gov.br/nfe/services/',
      '2': 'https://homolog.sefaz.go.gov.br/nfe/services/',
    },
    caminhos: PADRAO,
  },
  MG: {
    base: {
      '1': 'https://nfe.fazenda.mg.gov.br/nfe2/services/',
      '2': 'https://hnfe.fazenda.mg.gov.br/nfe2/services/',
    },
    caminhos: PADRAO,
  },
  MS: {
    base: { '1': 'https://nfe.sefaz.ms.gov.br/ws/', '2': 'https://hom.nfe.sefaz.ms.gov.br/ws/' },
    caminhos: PADRAO,
  },
  MT: {
    base: {
      '1': 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/',
      '2': 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/',
    },
    caminhos: CAMINHOS_AXIS,
  },
  PE: {
    base: {
      '1': 'https://nfe.sefaz.pe.gov.br/nfe-service/services/',
      '2': 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/',
    },
    caminhos: PADRAO,
  },
  PR: {
    base: { '1': 'https://nfe.sefa.pr.gov.br/nfe/', '2': 'https://homologacao.nfe.sefa.pr.gov.br/nfe/' },
    caminhos: PADRAO,
  },
  RS: {
    base: { '1': 'https://nfe.sefazrs.rs.gov.br/ws/', '2': 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/' },
    caminhos: CAMINHOS_RS,
  },
  SP: {
    base: { '1': 'https://nfe.fazenda.sp.gov.br/ws/', '2': 'https://homologacao.nfe.fazenda.sp.gov.br/ws/' },
    caminhos: MINUSCULO_ASMX,
  },
  MA: SVAN,
  AC: SVRS,
  AL: SVRS,
  AP: SVRS,
  CE: SVRS,
  DF: SVRS,
  ES: SVRS,
  PA: SVRS,
  PB: SVRS,
  PI: SVRS,
  RJ: SVRS,
  RN: SVRS,
  RO: SVRS,
  RR: SVRS,
  SC: SVRS,
  SE: SVRS,
  TO: SVRS,
};

export function getNfeEndpoint(ambiente: '1' | '2', uf: string, servico: S): string | undefined {
  const autorizador = AUTORIZADORES[uf.toUpperCase()];
  return autorizador && autorizador.base[ambiente] + autorizador.caminhos[servico];
}
