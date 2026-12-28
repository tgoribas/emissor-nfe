import * as tabela from './data/cclasstrib.json';

export interface ClassificacaoTributaria {
  codigo: string;
  cst: string;
  exigeTributacao: boolean;
  reducaoAliquota: boolean;
  reducaoIbs: number;
  reducaoCbs: number;
  exigeIndDoacao: boolean;
}

/** Valida CST/cClassTrib na tabela oficial. Lança Error com o motivo da recusa. */
export function obterClassificacao(
  codigo: string,
  cstInformado: string | undefined,
  dataEmissao: string,
): ClassificacaoTributaria {
  const c = tabela.classificacoes[codigo];
  if (!c) throw new Error(`cClassTrib ${codigo} não existe na tabela oficial`);
  if (cstInformado && cstInformado !== c.cst) {
    throw new Error(`cClassTrib ${codigo} exige CST ${c.cst}, mas foi informado ${cstInformado}`);
  }
  if (!c.permiteNfe) throw new Error(`cClassTrib ${codigo} não é permitido em NF-e modelo 55`);
  if (dataEmissao < c.inicioVigencia || (c.fimVigencia && dataEmissao > c.fimVigencia)) {
    throw new Error(`cClassTrib ${codigo} está fora de vigência em ${dataEmissao}`);
  }
  const cst = tabela.csts[c.cst];
  if (cst.grupoEspecial || c.grupoEspecial) {
    throw new Error(`cClassTrib ${codigo} exige um grupo do XML ainda não suportado pelo emissor`);
  }
  return {
    codigo,
    cst: c.cst,
    exigeTributacao: cst.exigeTributacao,
    reducaoAliquota: cst.reducaoAliquota,
    reducaoIbs: c.reducaoIbs,
    reducaoCbs: c.reducaoCbs,
    exigeIndDoacao: c.exigeIndDoacao,
  };
}
