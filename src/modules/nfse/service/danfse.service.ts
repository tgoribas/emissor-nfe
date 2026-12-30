import { Injectable } from '@nestjs/common';
import { CODIGO_UF } from '../../../common/utils/uf.util';
import { lerNfse } from '../util/nfse-retorno.util';

// Dependências do nfe-danfe-pdf, já usado no DANFE; não publicam tipos
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const CM = 28.3465;
/** Colunas do modelo da NT 008, em cm a partir da margem esquerda da folha. */
const COLUNAS = [0.3, 5.41, 10.51, 15.62];
const LARGURA_COLUNA = 5.09;
const ESQUERDA = 0.3;
const LARGURA = 20.4;
const FIM_DA_FOLHA = 29.4;
const ALTURA_LINHA = 0.64;
const ALTURA_FAIXA = 0.42;
const CINZA = '#F2F2F2';
const CONSULTA_PUBLICA = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';

const SITUACAO = {
  '100': 'NFS-e Gerada',
  '102': 'NFS-e de Decisão Judicial ou Administrativa',
  '103': 'NFS-e Avulsa',
  '107': 'NFS-e MEI',
};
const EMITENTE = { '1': 'Prestador', '2': 'Tomador', '3': 'Intermediário' };
const FINALIDADE = { '0': 'NFS-e regular' };
const SIMPLES = {
  '1': 'Não Optante',
  '2': 'Optante - Microempreendedor Individual (MEI)',
  '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
};
const APURACAO_SIMPLES = {
  '1': 'Tributos federais e municipal pelo Simples Nacional',
  '2': 'Tributos federais pelo Simples Nacional e ISSQN pela legislação municipal',
  '3': 'Tributos federais e municipal pelas respectivas legislações',
};
const REGIME_ESPECIAL = {
  '0': 'Nenhum',
  '1': 'Ato Cooperado (Cooperativa)',
  '2': 'Estimativa',
  '3': 'Microempresa Municipal',
  '4': 'Notário ou Registrador',
  '5': 'Profissional Autônomo',
  '6': 'Sociedade de Profissionais',
  '9': 'Outros',
};
const TRIBUTACAO = { '1': 'Operação Tributável', '2': 'Imunidade', '3': 'Exportação de Serviço', '4': 'Não Incidência' };
const RETENCAO = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' };
const CONTRIBUICOES = {
  '0': 'PIS/COFINS/CSLL Não Retidos',
  '3': 'PIS/COFINS/CSLL Retidos',
  '4': 'PIS/COFINS Retidos',
  '5': 'PIS Retido',
  '6': 'COFINS Retido',
  '7': 'COFINS/CSLL Retidos',
  '8': 'CSLL Retido',
  '9': 'PIS/CSLL Retidos',
};

interface Celula {
  titulo: string;
  valor?: string;
  /** Quantas colunas ocupa. */
  colunas?: number;
  destaque?: boolean;
}

const cortar = (texto: string, limite: number) =>
  texto.length > limite ? `${texto.slice(0, limite - 3)}...` : texto;
const descricao = (mapa: Record<string, string>, codigo?: string) =>
  codigo === undefined ? '-' : mapa[codigo] || codigo;
const numero = (valor: string) =>
  Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reais = (valor?: string | number) => (valor === undefined ? '-' : `R$ ${numero(String(valor))}`);
const porcento = (valor?: string) => (valor === undefined ? '-' : `${numero(valor)} %`);
const data = (valor?: string) => (valor ? valor.slice(0, 10).split('-').reverse().join('/') : '-');
const dataHora = (valor?: string) => (valor ? `${data(valor)} ${valor.slice(11, 19)}` : '-');
const somar = (...valores: (string | undefined)[]) =>
  valores.some((v) => v !== undefined) ? valores.reduce((soma, v) => soma + Number(v || 0), 0) : undefined;
const formatarCep = (cep?: string) => (cep ? cep.replace(/^(\d{2})(\d{3})(\d{3})$/, '$1.$2-$3') : '-');

function documento(pessoa: any): string {
  if (pessoa?.CNPJ) return pessoa.CNPJ.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
  if (pessoa?.CPF) return pessoa.CPF.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return pessoa?.NIF || '-';
}

function siglaUf(codigoMunicipio?: string): string {
  const uf = Object.entries(CODIGO_UF).find(([, codigo]) => codigo === codigoMunicipio?.slice(0, 2));
  return uf ? uf[0] : '';
}

/**
 * DANFSe gerado aqui, no modelo da NT 008 (DANFSe v2.1): a API oficial de PDF foi suspensa
 * em 03/08/2026. Todo o conteúdo sai do XML autorizado, como a nota técnica exige.
 */
@Injectable()
export class DanfseService {
  async gerar(xmlNfse: string, cancelada: boolean): Promise<Buffer> {
    const { chaveAcesso, infNFSe } = lerNfse(xmlNfse);
    const qrCode: Buffer = await QRCode.toBuffer(`${CONSULTA_PUBLICA}${chaveAcesso}`, { margin: 0, width: 300 });

    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `DANFSe ${chaveAcesso}` } });
    const partes: Buffer[] = [];
    const pronto = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (parte: Buffer) => partes.push(parte));
      doc.on('end', () => resolve(Buffer.concat(partes)));
      doc.on('error', reject);
    });
    new Desenho(doc, infNFSe, chaveAcesso, qrCode).desenhar(cancelada);
    doc.end();
    return pronto;
  }
}

class Desenho {
  /** Posição vertical atual, em cm. */
  private y = ESQUERDA;
  private readonly dps: any;
  private readonly municipios = new Map<string, string>();
  /** Desenhadas no fim, para o fundo dos títulos não cobrir a linha. */
  private readonly divisorias: number[] = [];

  constructor(
    private readonly doc: any,
    private readonly nfse: any,
    private readonly chave: string,
    private readonly qrCode: Buffer,
  ) {
    this.dps = nfse.DPS?.infDPS || {};
    // O XML só traz o nome destes municípios; para os demais fica o código do IBGE
    const conhecer = (codigo?: string, nome?: string) => codigo && nome && this.municipios.set(codigo, nome);
    conhecer(this.dps.cLocEmi, nfse.xLocEmi);
    conhecer(this.dps.serv?.locPrest?.cLocPrestacao, nfse.xLocPrestacao);
    conhecer(nfse.cLocIncid, nfse.xLocIncid);
    conhecer(nfse.IBSCBS?.cLocalidadeIncid, nfse.IBSCBS?.xLocalidadeIncid);
  }

  desenhar(cancelada: boolean): void {
    this.cabecalho();
    this.identificacao();
    this.prestador();
    this.pessoa('TOMADOR / ADQUIRENTE', this.dps.toma, 'TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
    this.pessoa(
      'DESTINATÁRIO DA OPERAÇÃO',
      this.dps.dest,
      this.dps.toma
        ? 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO'
        : 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
    );
    this.pessoa('INTERMEDIÁRIO DA OPERAÇÃO', this.dps.interm, 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
    this.servico();
    this.issqn();
    this.federal();
    this.ibsCbs();
    this.totais();
    this.complementares();
    this.bordas();
    if (cancelada) this.marcaDagua('CANCELADA');
  }

  private cabecalho(): void {
    const altura = 1.16;
    this.fundo(ESQUERDA, this.y, LARGURA, altura);
    this.texto('NFS-e', 0.49, this.y + 0.2, 4, { tamanho: 14, negrito: true });
    this.texto('Nota Fiscal de Serviço Eletrônica', 0.49, this.y + 0.75, 4.6, { tamanho: 6 });
    const centro = { tamanho: 9, negrito: true, alinhar: 'center' };
    this.texto('DANFSe v2.1', COLUNAS[1], this.y + 0.1, 10.19, centro);
    this.texto('Documento Auxiliar da NFS-e', COLUNAS[1], this.y + 0.45, 10.19, centro);
    if (this.dps.tpAmb === '2') {
      this.texto('NFS-e SEM VALIDADE JURÍDICA', COLUNAS[1], this.y + 0.8, 10.19, { ...centro, cor: '#FF0000' });
    }
    if (!this.dps.serv?.cServ?.cTribNac?.startsWith('99')) {
      const municipio = `Município: ${this.nfse.xLocEmi} / ${this.nfse.emit?.enderNac?.UF || siglaUf(this.dps.cLocEmi)}`;
      this.texto(cortar(municipio, 37), COLUNAS[3], this.y + 0.1, LARGURA_COLUNA, { tamanho: 8 });
    }
    const gerador = this.nfse.ambGer === '1' ? 'Sistema Próprio do Município' : 'Sefin Nacional NFS-e';
    this.texto(`Ambiente Gerador: ${gerador}`, COLUNAS[3], this.y + 0.6, LARGURA_COLUNA, { tamanho: 6 });
    const ambiente = this.dps.tpAmb === '2' ? 'Homologação' : 'Produção';
    this.texto(`Tipo de Ambiente: ${ambiente}`, COLUNAS[3], this.y + 0.85, LARGURA_COLUNA, { tamanho: 6 });
    this.y += altura;
  }

  private identificacao(): void {
    this.divisoria();
    const inicio = this.y;
    this.linha([{ titulo: 'CHAVE DE ACESSO DA NFS-e', valor: this.chave, colunas: 3 }]);
    this.linha([
      { titulo: 'NÚMERO DA NFS-e', valor: this.nfse.nNFSe },
      { titulo: 'COMPETÊNCIA DA NFS-e', valor: data(this.dps.dCompet) },
      { titulo: 'DATA E HORA DA EMISSÃO DA NFS-e', valor: dataHora(this.nfse.dhProc) },
    ]);
    this.linha([
      { titulo: 'NÚMERO DA DPS', valor: this.dps.nDPS },
      { titulo: 'SÉRIE DA DPS', valor: this.dps.serie },
      { titulo: 'DATA E HORA DA EMISSÃO DA DPS', valor: dataHora(this.dps.dhEmi) },
    ]);
    this.linha([
      { titulo: 'EMITENTE DA NFS-e', valor: descricao(EMITENTE, this.dps.tpEmit) },
      { titulo: 'SITUAÇÃO DA NFS-e', valor: cortar(descricao(SITUACAO, this.nfse.cStat), 40) },
      { titulo: 'FINALIDADE', valor: descricao(FINALIDADE, this.dps.finNFSe) },
    ]);
    this.doc.image(this.qrCode, 17.4 * CM, (inicio + 0.12) * CM, { width: 1.6 * CM, height: 1.6 * CM });
    this.texto(
      'A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e',
      15.8,
      inicio + 1.82,
      4.72,
      { tamanho: 6, altura: 0.75 },
    );
  }

  private prestador(): void {
    // Nome e endereço do prestador não vão na DPS: a SEFIN os devolve no grupo emit
    const { emit = {} } = this.nfse;
    const { prest = {} } = this.dps;
    const endereco = emit.enderNac;
    this.divisoria();
    this.dadosPessoa('PRESTADOR / FORNECEDOR', {
      ...emit,
      IM: prest.IM || emit.IM,
      fone: prest.fone || emit.fone,
      email: prest.email || emit.email,
      end: endereco && { ...endereco, endNac: { cMun: endereco.cMun, CEP: endereco.CEP } },
    });
    this.linha([
      { titulo: 'Simples Nacional na Data de Competência', valor: cortar(descricao(SIMPLES, prest.regTrib?.opSimpNac), 40) },
      {
        titulo: 'Regime de Apuração Tributária pelo SN',
        valor: descricao(APURACAO_SIMPLES, prest.regTrib?.regApTribSN),
        colunas: 3,
      },
    ]);
  }

  private pessoa(titulo: string, pessoa: any, ausente: string): void {
    this.divisoria();
    if (pessoa) this.dadosPessoa(titulo, pessoa);
    else this.faixa(ausente);
  }

  private dadosPessoa(titulo: string, pessoa: any): void {
    const { end = {} } = pessoa;
    const { cMun, CEP } = end.endNac || {};
    this.linha([
      { titulo, destaque: true },
      { titulo: 'CNPJ / CPF / NIF', valor: documento(pessoa) },
      { titulo: 'Indicador Municipal (Inscrição)', valor: pessoa.IM },
      { titulo: 'Telefone', valor: pessoa.fone },
    ]);
    this.linha([
      { titulo: 'Nome / Nome Empresarial', valor: cortar(pessoa.xNome || '-', 80), colunas: 2 },
      { titulo: 'Município / Sigla UF', valor: this.municipio(cMun) },
      { titulo: 'Código IBGE / CEP', valor: cMun ? `${cMun} / ${formatarCep(CEP)}` : '-' },
    ]);
    const endereco = [end.xLgr, end.nro, end.xCpl, end.xBairro].filter(Boolean).join(', ');
    this.linha([
      { titulo: 'Endereço', valor: cortar(endereco || '-', 80), colunas: 2 },
      { titulo: 'E-mail', valor: pessoa.email, colunas: 2 },
    ]);
  }

  private servico(): void {
    const { serv = {} } = this.dps;
    const { cTribNac, cTribMun, cNBS, xDescServ } = serv.cServ || {};
    this.divisoria();
    this.linha([
      { titulo: 'SERVIÇO PRESTADO', destaque: true },
      { titulo: 'Código de Tributação Nacional / Municipal', valor: [cTribNac, cTribMun].filter(Boolean).join(' / ') },
      { titulo: 'Código da NBS', valor: cNBS },
      { titulo: 'Local da Prestação / Sigla UF / País', valor: this.municipio(serv.locPrest?.cLocPrestacao) },
    ]);
    this.paragrafo(cortar(this.nfse.xTribMun || this.nfse.xTribNac || '-', 170), 0.62);
    this.texto('Descrição do Serviço', ESQUERDA + 0.1, this.y + 0.05, LARGURA, { tamanho: 6, negrito: true });
    this.y += 0.27;
    this.paragrafo(cortar(xDescServ || '-', 1300), 4);
  }

  private issqn(): void {
    const { valores = {} } = this.nfse;
    const { trib = {}, vAjusteBC, vDescCondIncond } = this.dps.valores || {};
    const municipal = trib.tribMun || {};
    this.divisoria();
    if (municipal.tribISSQN === '4') {
      this.faixa('TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN');
      return;
    }
    this.linha([
      { titulo: 'TRIBUTAÇÃO MUNICIPAL (ISSQN)', destaque: true },
      { titulo: 'Tipo de Tributação do ISSQN', valor: descricao(TRIBUTACAO, municipal.tribISSQN) },
      { titulo: 'Município / Sigla UF / País da Incidência do ISSQN', valor: this.municipio(this.nfse.cLocIncid), colunas: 2 },
    ]);
    this.linha([
      {
        titulo: 'Regime Especial de Tributação do ISSQN',
        valor: descricao(REGIME_ESPECIAL, this.dps.prest?.regTrib?.regEspTrib),
      },
      { titulo: 'Tipo de Imunidade do ISSQN', valor: municipal.tpImunidade },
      { titulo: 'Suspensão da Exigibilidade do ISSQN', valor: municipal.exigSusp?.tpSusp },
      { titulo: 'Número Processo Suspensão', valor: municipal.exigSusp?.nProcesso },
    ]);
    this.linha([
      { titulo: 'Benefício Municipal', valor: valores.tpBM },
      { titulo: 'Cálculo do BM', valor: reais(valores.vCalcBM) },
      {
        titulo: 'Total de Ajustes (Deduções/Reduções)',
        valor: reais(somar(vAjusteBC?.vAjusteBCISSQN, valores.vCalcAjusteBCISSQN)),
      },
      { titulo: 'Desconto Incondicionado', valor: reais(vDescCondIncond?.vDescIncond) },
    ]);
    this.linha([
      { titulo: 'BC ISSQN', valor: reais(valores.vBC) },
      { titulo: 'Alíquota Aplicada', valor: porcento(valores.pAliqAplic) },
      { titulo: 'Retenção do ISSQN', valor: descricao(RETENCAO, municipal.tpRetISSQN) },
      { titulo: 'ISSQN Apurado', valor: reais(valores.vISSQN) },
    ]);
  }

  private federal(): void {
    const { piscofins = {}, vRetCP, vRetIRRF, vRetCSLL } = this.dps.valores?.trib?.tribFed || {};
    this.divisoria();
    this.linha([
      { titulo: 'TRIBUTAÇÃO FEDERAL (EXCETO CBS)', destaque: true },
      { titulo: 'IRRF', valor: reais(vRetIRRF) },
      { titulo: 'Contribuição Previdenciária - Retida', valor: reais(vRetCP) },
      { titulo: 'Contribuições Sociais - Retidas', valor: reais(vRetCSLL) },
    ]);
    this.linha([
      { titulo: 'PIS - Débito Apuração Própria', valor: reais(piscofins.vPis) },
      { titulo: 'COFINS - Débito Apuração Própria', valor: reais(piscofins.vCofins) },
      {
        titulo: 'Descrição Contrib. Sociais - Retidas',
        valor: descricao(CONTRIBUICOES, piscofins.tpRetPisCofins),
        colunas: 2,
      },
    ]);
  }

  private ibsCbs(): void {
    const informado = this.dps.IBSCBS;
    if (!informado) return;
    const calculado = this.nfse.IBSCBS || {};
    const { uf = {}, mun = {}, fed = {}, vBC, vCalcAjusteBCIBSCBS } = calculado.valores || {};
    const { gIBS = {}, gCBS = {} } = calculado.totCIBS || {};
    const { CST, cClassTrib } = informado.valores?.trib || {};
    const { cLocalidadeIncid } = calculado;
    const { valores = {} } = this.dps;
    const piscofins = valores.trib?.tribFed?.piscofins;
    this.divisoria();
    this.linha([
      { titulo: 'TRIBUTAÇÃO IBS / CBS', destaque: true },
      { titulo: 'CST / cClassTrib', valor: `${CST} / ${cClassTrib}` },
      {
        titulo: 'Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF',
        valor: [informado.cIndOp, cLocalidadeIncid, this.municipio(cLocalidadeIncid)].filter(Boolean).join(' / '),
        colunas: 2,
      },
    ]);
    this.linha([
      {
        titulo: 'Ajustes da Base de Cálculo',
        valor: reais(
          somar(
            valores.vDescCondIncond?.vDescIncond,
            vCalcAjusteBCIBSCBS,
            this.nfse.valores?.vISSQN,
            piscofins?.vPis,
            piscofins?.vCofins,
          ),
        ),
      },
      { titulo: 'Base de Cálculo Após Ajustes', valor: reais(vBC) },
      {
        titulo: 'Red. Alíquota IBS / Red. Alíquota CBS',
        valor: [uf.pRedAliqUF, mun.pRedAliqMun, fed.pRedAliqCBS].map(porcento).join(' / '),
      },
      { titulo: 'Alíquota - IBS UF / IBS Mun', valor: [uf.pIBSUF, mun.pIBSMun].map(porcento).join(' / ') },
    ]);
    this.linha([
      { titulo: 'Alíq. Efetiva Municipal - IBS', valor: porcento(mun.pAliqEfetMun) },
      { titulo: 'Valor Apurado Municipal - IBS', valor: reais(gIBS.gIBSMunTot?.vIBSMun) },
      { titulo: 'Alíq. Efetiva Estadual - IBS', valor: porcento(uf.pAliqEfetUF) },
      { titulo: 'Valor Apurado Estadual - IBS', valor: reais(gIBS.gIBSUFTot?.vIBSUF) },
    ]);
    this.linha([
      { titulo: 'Valor Total Apurado - IBS', valor: reais(gIBS.vIBSTot) },
      { titulo: 'Alíquota - CBS', valor: porcento(fed.pCBS) },
      { titulo: 'Alíquota Efetiva - CBS', valor: porcento(fed.pAliqEfetCBS) },
      { titulo: 'Valor Total Apurado - CBS', valor: reais(gCBS.vCBS) },
    ]);
  }

  private totais(): void {
    const { valores = {}, IBSCBS } = this.nfse;
    const { vServPrest, vDescCondIncond } = this.dps.valores || {};
    this.divisoria();
    this.fundo(ESQUERDA, this.y, LARGURA_COLUNA, ALTURA_LINHA);
    this.linha([
      { titulo: 'VALOR TOTAL DA NFS-e', destaque: true },
      { titulo: 'VALOR DA OPERAÇÃO / SERVIÇO', valor: reais(vServPrest?.vServ) },
      { titulo: 'Desconto Incondicionado', valor: reais(vDescCondIncond?.vDescIncond) },
      { titulo: 'Desconto Condicionado', valor: reais(vDescCondIncond?.vDescCond) },
    ]);
    this.linha([
      { titulo: 'Total das Retenções (ISSQN / Federais)', valor: reais(valores.vTotalRet) },
      { titulo: 'VALOR LÍQUIDO DA NFS-e', valor: reais(valores.vLiq) },
      { titulo: 'Total do IBS/CBS', valor: reais(somar(IBSCBS?.totCIBS?.gIBS?.vIBSTot, IBSCBS?.totCIBS?.gCBS?.vCBS)) },
      { titulo: 'VALOR LÍQUIDO DA NFS-e + IBS/CBS', valor: reais(IBSCBS?.totCIBS?.vTotNF) },
    ]);
  }

  private complementares(): void {
    const { serv = {}, valores = {} } = this.dps;
    const { pTotTrib, vTotTrib, pTotTribSN } = valores.trib?.totTrib || {};
    const { obra } = serv;
    const enderecoObra = [obra?.end?.xLgr, obra?.end?.nro, obra?.end?.xBairro, obra?.end?.CEP].filter(Boolean).join(', ');
    const tributos = pTotTrib
      ? [pTotTrib.pTotTribFed, pTotTrib.pTotTribEst, pTotTrib.pTotTribMun].map(porcento)
      : vTotTrib && [vTotTrib.vTotTribFed, vTotTrib.vTotTribEst, vTotTrib.vTotTribMun].map((v) => reais(v));
    const linhas = [
      obra && `Obra: ${[obra.cObra || obra.cCIB || enderecoObra, obra.inscImobFisc].filter(Boolean).join(' - ')}`,
      serv.infoCompl?.xInfComp,
      this.nfse.xOutInf,
      tributos &&
        `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: ${tributos[0]}; Estaduais: ${tributos[1]}; Municipais: ${tributos[2]}`,
      pTotTribSN && `Alíquota no Simples Nacional: ${porcento(pTotTribSN)}`,
    ].filter(Boolean);
    this.divisoria();
    this.faixa('INFORMAÇÕES COMPLEMENTARES');
    this.paragrafo(linhas.join('\n') || '-', FIM_DA_FOLHA - this.y - 0.1);
  }

  /** Cinza K35 na diagonal, como pede a NT 008; a transparência mantém os dados legíveis. */
  private marcaDagua(texto: string): void {
    const { doc } = this;
    doc.save().rotate(-55, { origin: [10.5 * CM, 14.85 * CM] });
    doc.font('Helvetica').fontSize(95).fillColor('#000').fillOpacity(0.35);
    doc.text(texto, 0, 14.85 * CM - 48, { width: 21 * CM, align: 'center', lineBreak: false });
    doc.restore().fillOpacity(1);
  }

  private municipio(codigo?: string): string {
    if (!codigo) return '-';
    return cortar(`${this.municipios.get(codigo) || codigo} / ${siglaUf(codigo)}`, 40);
  }

  private linha(celulas: Celula[]): void {
    let coluna = 0;
    for (const { titulo, valor, colunas = 1, destaque } of celulas) {
      const x = COLUNAS[coluna] + 0.1;
      const largura = colunas * 5.11 - 0.2;
      if (destaque) this.fundo(COLUNAS[coluna], this.y, LARGURA_COLUNA, ALTURA_LINHA);
      this.texto(titulo, x, this.y + 0.07, largura, { tamanho: destaque ? 7 : 6, negrito: true });
      if (!destaque) this.texto(valor || '-', x, this.y + 0.33, largura, { tamanho: 7 });
      coluna += colunas;
    }
    this.y += ALTURA_LINHA;
  }

  /** Linha só com um título, para blocos sem dados. */
  private faixa(titulo: string): void {
    this.fundo(ESQUERDA, this.y, LARGURA, ALTURA_FAIXA);
    this.texto(titulo, ESQUERDA + 0.1, this.y + 0.1, LARGURA - 0.2, { tamanho: 7, negrito: true });
    this.y += ALTURA_FAIXA;
  }

  /** Texto corrido, com reticências se passar da altura máxima (em cm). */
  private paragrafo(texto: string, alturaMaxima: number): void {
    const largura = (LARGURA - 0.2) * CM;
    this.doc.font('Helvetica').fontSize(7);
    const altura = Math.min(this.doc.heightOfString(texto, { width: largura }) / CM + 0.02, alturaMaxima);
    this.texto(texto, ESQUERDA + 0.1, this.y + 0.05, LARGURA - 0.2, { tamanho: 7, altura });
    this.y += altura + 0.1;
  }

  private divisoria(): void {
    this.divisorias.push(this.y);
  }

  private bordas(): void {
    this.doc.lineWidth(0.5);
    for (const y of this.divisorias) {
      this.doc.moveTo(ESQUERDA * CM, y * CM).lineTo((ESQUERDA + LARGURA) * CM, y * CM).stroke('#000');
    }
    this.doc.lineWidth(1).rect(ESQUERDA * CM, ESQUERDA * CM, LARGURA * CM, (FIM_DA_FOLHA - ESQUERDA) * CM).stroke('#000');
  }

  private fundo(x: number, y: number, largura: number, altura: number): void {
    this.doc.rect(x * CM, y * CM, largura * CM, altura * CM).fill(CINZA);
  }

  private texto(
    texto: string,
    x: number,
    y: number,
    largura: number,
    opcoes: { tamanho: number; negrito?: boolean; alinhar?: string; cor?: string; altura?: number },
  ): void {
    const { tamanho, negrito, alinhar = 'left', cor = '#000', altura } = opcoes;
    this.doc
      .font(negrito ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(tamanho)
      .fillColor(cor)
      .text(texto, x * CM, y * CM, {
        width: largura * CM,
        height: altura ? altura * CM : tamanho * 1.2,
        ellipsis: true,
        align: alinhar,
      });
  }
}
