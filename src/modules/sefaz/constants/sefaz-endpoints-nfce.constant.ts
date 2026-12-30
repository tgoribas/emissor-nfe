import { SefazServicoEnum as S } from '../enum/sefaz-servico.enum';

/**
 * Web services da NFC-e (modelo 65), versão 4.00.
 * Fonte: https://dfe-portal.svrs.rs.gov.br/Nfce/Servicos, conferida com
 * https://nfce.encat.org/desenvolvedor/webservices-p/ e /webservices-h/ em 12/2026.
 */
type Caminhos = Record<S, string>;

const PADRAO: Caminhos = {
  [S.AUTORIZACAO]: 'NFeAutorizacao4',
  [S.RET_AUTORIZACAO]: 'NFeRetAutorizacao4',
  [S.INUTILIZACAO]: 'NFeInutilizacao4',
  [S.CONSULTA_PROTOCOLO]: 'NFeConsultaProtocolo4',
  [S.STATUS_SERVICO]: 'NFeStatusServico4',
  [S.RECEPCAO_EVENTO]: 'NFeRecepcaoEvento4',
};
const PADRAO_ASMX = Object.fromEntries(
  Object.entries(PADRAO).map(([servico, caminho]) => [servico, `${caminho}.asmx`]),
) as Caminhos;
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

const SVRS: Autorizador = {
  base: { '1': 'https://nfce.svrs.rs.gov.br/ws/', '2': 'https://nfce-homologacao.svrs.rs.gov.br/ws/' },
  caminhos: CAMINHOS_RS,
};

/** UF com autorizador próprio. As demais usam a SEFAZ Virtual do RS (SVRS). */
const AUTORIZADORES: Record<string, Autorizador> = {
  AM: {
    base: {
      '1': 'https://nfce.sefaz.am.gov.br/nfce-services/services/',
      '2': 'https://homnfce.sefaz.am.gov.br/nfce-services/services/',
    },
    caminhos: CAMINHOS_AXIS,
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
      '1': 'https://nfce.fazenda.mg.gov.br/nfce/services/',
      '2': 'https://hnfce.fazenda.mg.gov.br/nfce/services/',
    },
    caminhos: PADRAO,
  },
  MS: {
    base: { '1': 'https://nfce.sefaz.ms.gov.br/ws/', '2': 'https://hom.nfce.sefaz.ms.gov.br/ws/' },
    caminhos: PADRAO,
  },
  MT: {
    base: {
      '1': 'https://nfce.sefaz.mt.gov.br/nfcews/services/',
      '2': 'https://homologacao.sefaz.mt.gov.br/nfcews/services/',
    },
    caminhos: CAMINHOS_AXIS,
  },
  PR: {
    base: { '1': 'https://nfce.sefa.pr.gov.br/nfce/', '2': 'https://homologacao.nfce.sefa.pr.gov.br/nfce/' },
    caminhos: PADRAO,
  },
  RS: {
    base: { '1': 'https://nfce.sefazrs.rs.gov.br/ws/', '2': 'https://nfce-homologacao.sefazrs.rs.gov.br/ws/' },
    caminhos: CAMINHOS_RS,
  },
  SP: {
    base: { '1': 'https://nfce.fazenda.sp.gov.br/ws/', '2': 'https://homologacao.nfce.fazenda.sp.gov.br/ws/' },
    caminhos: PADRAO_ASMX,
  },
};

export function getNfceEndpoint(ambiente: '1' | '2', uf: string, servico: S): string {
  const { base, caminhos } = AUTORIZADORES[uf.toUpperCase()] || SVRS;
  return base[ambiente] + caminhos[servico];
}
