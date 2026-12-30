import { Injectable } from '@nestjs/common';
import { DestinatarioDto, EmitirNfeDto, IntermediadorDto, ItemNfeDto, LocalDto, PagamentoItemDto } from '../../nota-fiscal/dto/emitir-nfe.dto';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { AmbienteSefazEnum } from '../../emitente/enum/ambiente-sefaz.enum';
import { formatarDataFiscal, parseDataFiscal } from '../../../common/utils/data-fiscal.util';
import { ratear } from '../../../common/utils/ratear.util';
import { escaparXml } from '../../../common/utils/texto-fiscal.util';
import type { Csc } from '../../emitente/emitente.service';
import { ehNfce, lerOperacao, Operacao } from '../../nota-fiscal/validacao/operacao';
import { valorNota, valorProduto } from '../../nota-fiscal/validacao/totais';
import { validarNota } from '../../nota-fiscal/validacao/validar-nota';
import { exigeGrupoCard } from '../../nota-fiscal/validacao/validar-pagamento';
import { buildDifalItemXml, temDifal } from '../../tributacao/difal';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { IbsCbsItem } from '../../tributacao/ibs-cbs.calculator';
import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from '../../tributacao/ibs-cbs.xml';
import { buildIcmsItemXml, totalizarIcms } from '../../tributacao/icms';
import { buildInfNfeSuplXml } from './nfce-supl.xml';

const DEST_HOMOLOGACAO = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const PRODUTO_HOMOLOGACAO = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

@Injectable()
export class SefazXmlBuilderService {
  constructor(private readonly ibsCbsService: IbsCbsService) {}

  /** Valida e calcula IBS/CBS. Lança BadRequestException se algum item for inválido. */
  calcularIbsCbs(emitente: EmitenteEntity, dto: EmitirNfeDto): (IbsCbsItem | undefined)[] {
    return this.ibsCbsService.calcularNota(dto, {
      regimeTributario: emitente.regimeTributario || '3',
      dataEmissao: formatarDataFiscal(parseDataFiscal(dto.dataEmissao)).slice(0, 10),
    });
  }

  /**
   * Constrói o XML da NF-e ou da NFC-e no padrão SEFAZ Layout 4.00.
   * O csc só é usado na NFC-e: com ele, o QR Code sai na versão 2.
   */
  buildNfeXml(
    chaveAcesso: string,
    numero: number,
    serie: number,
    emitente: EmitenteEntity,
    dto: EmitirNfeDto,
    csc?: Csc,
  ): string {
    const isForcedHomologacao = process.env.SEFAZ_FORCE_HOMOLOGACAO === 'true';
    const tpAmb = isForcedHomologacao
      ? AmbienteSefazEnum.HOMOLOGACAO
      : emitente.ambienteSefaz ||
        (process.env.SEFAZ_DEFAULT_AMBIENTE as AmbienteSefazEnum) ||
        AmbienteSefazEnum.HOMOLOGACAO;

    validarNota(dto, emitente);
    const ibsCbs = this.calcularIbsCbs(emitente, dto);

    const cUF = emitente.codigoMunicipioIbge.substring(0, 2);
    const cNF = chaveAcesso.substring(35, 43);
    const cDV = chaveAcesso.substring(43, 44);

    const dataEmissao = formatarDataFiscal(parseDataFiscal(dto.dataEmissao));

    const dataSaidaEntrada = dto.dataSaidaEntrada
      ? formatarDataFiscal(parseDataFiscal(dto.dataSaidaEntrada))
      : dataEmissao;

    const operacao = lerOperacao(dto, emitente);
    const { tpNF, finNFe, indPres, indFinal, idDest, indIEDest } = operacao;

    const nfce = ehNfce(dto);
    const homologacao = tpAmb === AmbienteSefazEnum.HOMOLOGACAO;

    // Acumuladores de totais
    let totVProd = 0;
    let totVPIS = 0;
    let totVCOFINS = 0;
    let totVIPI = 0;
    let totVIPIDevol = 0;
    let totVFCPUFDest = 0;
    let totVICMSUFDest = 0;

    const vProdItens = dto.itens.map(valorProduto);

    // A SEFAZ exige que estes totais sejam a soma dos itens (rejeições 535, 536, 537 e 604)
    const vFrete = Number(dto.valorFrete || 0);
    const vSeg = Number(dto.valorSeguro || 0);
    const vDesc = Number(dto.valorDesconto || 0);
    const vOutro = Number(dto.valorOutrasDespesas || 0);
    const freteItens = ratear(vFrete, vProdItens);
    const seguroItens = ratear(vSeg, vProdItens);
    const descontoItens = ratear(vDesc, vProdItens);
    const outrosItens = ratear(vOutro, vProdItens);
    const opcional = (tag: string, valor: number) =>
      valor > 0 ? `<${tag}>${valor.toFixed(2)}</${tag}>` : '';

    const itensXml = dto.itens
      .map((item, index) => {
        const nItem = item.numeroItem || index + 1;
        const vProd = vProdItens[index];
        totVProd += vProd;

        // Impostos do Item
        const impostoXml = this.buildImpostoItemXml(
          item,
          emitente.regimeTributario,
          operacao,
          buildIbsCbsItemXml(ibsCbs[index]),
        );

        if (item.pisValor) totVPIS += Number(item.pisValor);
        if (item.cofinsValor) totVCOFINS += Number(item.cofinsValor);
        if (item.ipiValor) totVIPI += Number(item.ipiValor);
        if (item.ipiDevolvidoValor) totVIPIDevol += Number(item.ipiDevolvidoValor);
        if (temDifal(item)) {
          totVFCPUFDest += Number(item.fcpValorUfDestino || 0);
          totVICMSUFDest += Number(item.icmsValorUfDestino || 0);
        }

        const cEAN = item.codigoBarras || 'SEM GTIN';
        const ncmLimpo = item.ncm.replace(/\D/g, '');
        const cfopLimpo = item.cfop.replace(/\D/g, '');
        const cBenefTag = item.codigoBeneficioFiscal
          ? `<cBenef>${escaparXml(item.codigoBeneficioFiscal)}</cBenef>`
          : '';

        // Rejeição 373: em homologação, a NFC-e se identifica na descrição do primeiro item
        const xProd = nfce && homologacao && index === 0 ? PRODUTO_HOMOLOGACAO : item.descricao;

        const pedidoTag =
          item.pedidoCompra || item.numeroItemPedidoCompra
            ? `${item.pedidoCompra ? `<xPed>${escaparXml(item.pedidoCompra)}</xPed>` : ''}${item.numeroItemPedidoCompra ? `<nItemPed>${escaparXml(item.numeroItemPedidoCompra)}</nItemPed>` : ''}`
            : '';

        return `
      <det nItem="${nItem}">
        <prod>
          <cProd>${escaparXml(item.codigo)}</cProd>
          <cEAN>${cEAN}</cEAN>
          <xProd>${escaparXml(xProd)}</xProd>
          <NCM>${ncmLimpo}</NCM>
          ${item.cest ? `<CEST>${item.cest}</CEST>` : ''}
          ${cBenefTag}
          <CFOP>${cfopLimpo}</CFOP>
          <uCom>${escaparXml(item.unidadeComercial)}</uCom>
          <qCom>${Number(item.quantidadeComercial).toFixed(4)}</qCom>
          <vUnCom>${Number(item.valorUnitario).toFixed(4)}</vUnCom>
          <vProd>${vProd.toFixed(2)}</vProd>
          <cEANTrib>${cEAN}</cEANTrib>
          <uTrib>${escaparXml(item.unidadeComercial)}</uTrib>
          <qTrib>${Number(item.quantidadeComercial).toFixed(4)}</qTrib>
          <vUnTrib>${Number(item.valorUnitario).toFixed(4)}</vUnTrib>
          ${opcional('vFrete', freteItens[index])}${opcional('vSeg', seguroItens[index])}${opcional('vDesc', descontoItens[index])}${opcional('vOutro', outrosItens[index])}
          <indTot>1</indTot>
          ${pedidoTag}
        </prod>
        ${impostoXml}
        ${this.buildImpostoDevolvidoXml(item)}${item.informacoesAdicionais ? `<infAdProd>${escaparXml(item.informacoesAdicionais)}</infAdProd>` : ''}
        ${this.buildReferenciaItemXml(item)}
      </det>`;
      })
      .join('');

    // Totais
    const icms = totalizarIcms(dto.itens, emitente.regimeTributario);
    const vNF = valorNota(dto, emitente.regimeTributario);

    // Transporte
    const transporteXml = this.buildTransporteXml(dto.transporte);

    // Cobrança (Fatura + Duplicatas)
    const cobrancaXml = this.buildCobrancaXml(dto.cobranca, vNF, vDesc);

    // Pagamento
    const semPagamento = ['3', '4'].includes(finNFe) || (finNFe === '2' && vNF === 0);
    const pagamentoXml = semPagamento
      ? '<pag><detPag><tPag>90</tPag><vPag>0.00</vPag></detPag></pag>'
      : this.buildPagamentoXml(dto.pagamentos, vNF, dto.valorTroco);

    const infCpl = dto.informacoesComplementares
      ? `<infCpl>${escaparXml(dto.informacoesComplementares)}</infCpl>`
      : '';
    const infAdFisco = dto.informacoesAdicionaisFisco
      ? `<infAdFisco>${escaparXml(dto.informacoesAdicionaisFisco)}</infAdFisco>`
      : '';
    const infAdicXml =
      infCpl || infAdFisco ? `<infAdic>${infAdFisco}${infCpl}</infAdic>` : '';

    return `<?xml version="1.0" encoding="UTF-8"?>
<NFe xmlns="http://www.portalfiscal.inf.br/nfe">
  <infNFe Id="NFe${chaveAcesso}" versao="4.00">
    <ide>
      <cUF>${cUF}</cUF>
      <cNF>${cNF}</cNF>
      <natOp>${escaparXml(dto.naturezaOperacao)}</natOp>
      <mod>${nfce ? '65' : '55'}</mod>
      <serie>${serie}</serie>
      <nNF>${numero}</nNF>
      <dhEmi>${dataEmissao}</dhEmi>
      ${nfce ? '' : `<dhSaiEnt>${dataSaidaEntrada}</dhSaiEnt>`}
      <tpNF>${tpNF}</tpNF>
      <idDest>${idDest}</idDest>
      <cMunFG>${emitente.codigoMunicipioIbge}</cMunFG>
      <tpImp>${nfce ? '4' : '1'}</tpImp>
      <tpEmis>1</tpEmis>
      <cDV>${cDV}</cDV>
      <tpAmb>${tpAmb}</tpAmb>
      <finNFe>${finNFe}</finNFe>
      <indFinal>${indFinal}</indFinal>
      <indPres>${indPres}</indPres>
      ${dto.indicadorIntermediador ? `<indIntermed>${dto.indicadorIntermediador}</indIntermed>` : ''}
      <procEmi>0</procEmi>
      <verProc>1.0.0</verProc>
      ${dto.chaveNotaReferenciada ? `<NFref><refNFe>${dto.chaveNotaReferenciada}</refNFe></NFref>` : ''}
    </ide>
    <emit>
      <CNPJ>${emitente.cnpj.replace(/\D/g, '')}</CNPJ>
      <xNome>${escaparXml(emitente.razaoSocial)}</xNome>
      ${emitente.nomeFantasia ? `<xFant>${escaparXml(emitente.nomeFantasia)}</xFant>` : ''}
      <enderEmit>
        <xLgr>${escaparXml(emitente.logradouro || 'Rua Principal')}</xLgr>
        <nro>${escaparXml(emitente.numero || 'S/N')}</nro>
        <xBairro>${escaparXml(emitente.bairro || 'Centro')}</xBairro>
        <cMun>${emitente.codigoMunicipioIbge}</cMun>
        <xMun>${escaparXml(emitente.municipio || emitente.uf)}</xMun>
        <UF>${emitente.uf}</UF>
        <CEP>${(emitente.cep || '01001000').replace(/\D/g, '')}</CEP>
        <cPais>1058</cPais>
        <xPais>Brasil</xPais>
      </enderEmit>
      <IE>${emitente.inscricaoEstadual.replace(/\D/g, '')}</IE>
      <CRT>${emitente.regimeTributario || '3'}</CRT>
    </emit>
    ${this.buildDestinatarioXml(dto.destinatario, indIEDest, homologacao)}
    ${this.buildLocalXml('retirada', dto.retirada, dto.destinatario?.cpfCnpj)}${this.buildLocalXml('entrega', dto.entrega, dto.destinatario?.cpfCnpj)}
    ${itensXml}
    <total>
      <ICMSTot>
        <vBC>${icms.vBC.toFixed(2)}</vBC>
        <vICMS>${icms.vICMS.toFixed(2)}</vICMS>
        <vICMSDeson>0.00</vICMSDeson>
        <vFCPUFDest>${totVFCPUFDest.toFixed(2)}</vFCPUFDest>
        <vICMSUFDest>${totVICMSUFDest.toFixed(2)}</vICMSUFDest>
        <vICMSUFRemet>0.00</vICMSUFRemet>
        <vFCP>${icms.vFCP.toFixed(2)}</vFCP>
        <vBCST>${icms.vBCST.toFixed(2)}</vBCST>
        <vST>${icms.vST.toFixed(2)}</vST>
        <vFCPST>${icms.vFCPST.toFixed(2)}</vFCPST>
        <vFCPSTRet>${icms.vFCPSTRet.toFixed(2)}</vFCPSTRet>
        <vProd>${totVProd.toFixed(2)}</vProd>
        <vFrete>${vFrete.toFixed(2)}</vFrete>
        <vSeg>${vSeg.toFixed(2)}</vSeg>
        <vDesc>${vDesc.toFixed(2)}</vDesc>
        <vII>0.00</vII>
        <vIPI>${totVIPI.toFixed(2)}</vIPI>
        <vIPIDevol>${totVIPIDevol.toFixed(2)}</vIPIDevol>
        <vPIS>${totVPIS.toFixed(2)}</vPIS>
        <vCOFINS>${totVCOFINS.toFixed(2)}</vCOFINS>
        <vOutro>${vOutro.toFixed(2)}</vOutro>
        <vNF>${vNF.toFixed(2)}</vNF>
      </ICMSTot>
      ${buildIbsCbsTotalXml(ibsCbs)}
    </total>
    ${transporteXml}
    ${cobrancaXml}
    ${pagamentoXml}
    ${this.buildIntermediadorXml(dto.intermediador)}
    ${infAdicXml}
  </infNFe>
  ${nfce ? buildInfNfeSuplXml(chaveAcesso, emitente.uf, tpAmb, csc) : ''}
</NFe>`.trim();
  }

  /** Grupo dest (E01). Na NFC-e, o grupo, o nome e o endereço são opcionais. */
  private buildDestinatarioXml(
    dest: DestinatarioDto | undefined,
    indIEDest: string,
    homologacao: boolean,
  ): string {
    if (!dest) return '';
    const doc = dest.cpfCnpj.replace(/\D/g, '');
    const nome = dest.nome && homologacao ? DEST_HOMOLOGACAO : dest.nome;
    const ie =
      indIEDest === '1' && dest.inscricaoEstadual ? `<IE>${dest.inscricaoEstadual.replace(/\D/g, '')}</IE>` : '';
    return `<dest>
      ${doc.length === 11 ? `<CPF>${doc}</CPF>` : `<CNPJ>${doc}</CNPJ>`}
      ${nome ? `<xNome>${escaparXml(nome)}</xNome>` : ''}
      ${dest.logradouro ? this.buildEnderecoDestXml(dest) : ''}
      <indIEDest>${indIEDest}</indIEDest>${ie}
      ${dest.email ? `<email>${escaparXml(dest.email)}</email>` : ''}
    </dest>`;
  }

  private buildEnderecoDestXml(dest: DestinatarioDto): string {
    return `<enderDest>
        <xLgr>${escaparXml(dest.logradouro)}</xLgr>
        <nro>${escaparXml(dest.numero)}</nro>
        ${dest.complemento ? `<xCpl>${escaparXml(dest.complemento)}</xCpl>` : ''}
        <xBairro>${escaparXml(dest.bairro)}</xBairro>
        <cMun>${dest.codigoMunicipioIbge}</cMun>
        <xMun>${escaparXml(dest.municipio || dest.uf)}</xMun>
        <UF>${dest.uf}</UF>
        <CEP>${dest.cep.replace(/\D/g, '')}</CEP>
        <cPais>1058</cPais>
        <xPais>Brasil</xPais>
        ${dest.telefone ? `<fone>${dest.telefone.replace(/\D/g, '')}</fone>` : ''}
      </enderDest>`;
  }

  private buildImpostoItemXml(
    item: ItemNfeDto,
    regimeTributario: string,
    operacao: Operacao,
    ibsCbsXml = '',
  ): string {
    const icmsXml = buildIcmsItemXml(item, regimeTributario);

    // PIS
    const pisCst = item.pisCst || '08';
    let pisXml = '';
    if (['01', '02'].includes(pisCst)) {
      pisXml = `<PIS><PISAliq><CST>${pisCst}</CST><vBC>${Number(item.pisBaseCalculo || 0).toFixed(2)}</vBC><pPIS>${Number(item.pisAliquota || 0).toFixed(2)}</pPIS><vPIS>${Number(item.pisValor || 0).toFixed(2)}</vPIS></PISAliq></PIS>`;
    } else if (['04', '05', '06', '07', '08', '09'].includes(pisCst)) {
      pisXml = `<PIS><PISNT><CST>${pisCst}</CST></PISNT></PIS>`;
    } else {
      pisXml = `<PIS><PISOutr><CST>${pisCst}</CST><vBC>${Number(item.pisBaseCalculo || 0).toFixed(2)}</vBC><pPIS>${Number(item.pisAliquota || 0).toFixed(2)}</pPIS><vPIS>${Number(item.pisValor || 0).toFixed(2)}</vPIS></PISOutr></PIS>`;
    }

    // COFINS
    const cofinsCst = item.cofinsCst || '08';
    let cofinsXml = '';
    if (['01', '02'].includes(cofinsCst)) {
      cofinsXml = `<COFINS><COFINSAliq><CST>${cofinsCst}</CST><vBC>${Number(item.cofinsBaseCalculo || 0).toFixed(2)}</vBC><pCOFINS>${Number(item.cofinsAliquota || 0).toFixed(2)}</pCOFINS><vCOFINS>${Number(item.cofinsValor || 0).toFixed(2)}</vCOFINS></COFINSAliq></COFINS>`;
    } else if (['04', '05', '06', '07', '08', '09'].includes(cofinsCst)) {
      cofinsXml = `<COFINS><COFINSNT><CST>${cofinsCst}</CST></COFINSNT></COFINS>`;
    } else {
      cofinsXml = `<COFINS><COFINSOutr><CST>${cofinsCst}</CST><vBC>${Number(item.cofinsBaseCalculo || 0).toFixed(2)}</vBC><pCOFINS>${Number(item.cofinsAliquota || 0).toFixed(2)}</pCOFINS><vCOFINS>${Number(item.cofinsValor || 0).toFixed(2)}</vCOFINS></COFINSOutr></COFINS>`;
    }

    // IPI
    let ipiXml = '';
    if (item.ipiCst) {
      const cEnq = item.ipiCodigoEnquadramento || '999';
      if (['00', '49', '50', '99'].includes(item.ipiCst)) {
        ipiXml = `<IPI><cEnq>${cEnq}</cEnq><IPITrib><CST>${item.ipiCst}</CST><vBC>${Number(item.ipiBaseCalculo || 0).toFixed(2)}</vBC><pIPI>${Number(item.ipiAliquota || 0).toFixed(2)}</pIPI><vIPI>${Number(item.ipiValor || 0).toFixed(2)}</vIPI></IPITrib></IPI>`;
      } else {
        ipiXml = `<IPI><cEnq>${cEnq}</cEnq><IPINT><CST>${item.ipiCst}</CST></IPINT></IPI>`;
      }
    }

    const difalXml = buildDifalItemXml(item, operacao);

    return `<imposto>${icmsXml}${ipiXml}${pisXml}${cofinsXml}${difalXml}${ibsCbsXml}</imposto>`;
  }

  /** Grupo det/impostoDevol (UA01): IPI destacado na nota de origem. */
  private buildImpostoDevolvidoXml(item: ItemNfeDto): string {
    if (item.ipiDevolvidoValor === undefined) return '';
    return `<impostoDevol><pDevol>${Number(item.percentualDevolvido).toFixed(2)}</pDevol><IPI><vIPIDevol>${Number(item.ipiDevolvidoValor).toFixed(2)}</vIPIDevol></IPI></impostoDevol>`;
  }

  /** Grupo det/DFeReferenciado (VC01): nota de origem do item devolvido. */
  private buildReferenciaItemXml(item: ItemNfeDto): string {
    if (!item.chaveNotaReferenciada) return '';
    const nItem = item.numeroItemReferenciado ? `<nItem>${item.numeroItemReferenciado}</nItem>` : '';
    return `<DFeReferenciado><chaveAcesso>${item.chaveNotaReferenciada}</chaveAcesso>${nItem}</DFeReferenciado>`;
  }

  /** Grupos retirada (F01) e entrega (G01). Sem documento próprio, a pessoa é o destinatário. */
  private buildLocalXml(
    grupo: 'retirada' | 'entrega',
    local: LocalDto | undefined,
    documentoDestinatario: string,
  ): string {
    if (!local) return '';
    const doc = (local.cpfCnpj || documentoDestinatario).replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    const fone = (local.telefone || '').replace(/\D/g, '');
    const tag = (nome: string, valor?: string) => (valor ? `<${nome}>${escaparXml(valor)}</${nome}>` : '');
    return (
      `<${grupo}>` +
      tag(doc.length === 11 ? 'CPF' : 'CNPJ', doc) +
      tag('xNome', local.nome) +
      tag('xLgr', local.logradouro) +
      tag('nro', local.numero) +
      tag('xCpl', local.complemento) +
      tag('xBairro', local.bairro) +
      tag('cMun', local.codigoMunicipioIbge) +
      tag('xMun', local.municipio) +
      tag('UF', local.uf) +
      tag('CEP', local.cep.replace(/\D/g, '')) +
      '<cPais>1058</cPais><xPais>Brasil</xPais>' +
      tag('fone', fone) +
      `</${grupo}>`
    );
  }

  /** Grupo infIntermed (YB01): marketplace que intermediou a venda. */
  private buildIntermediadorXml(intermediador?: IntermediadorDto): string {
    if (!intermediador) return '';
    const cnpj = intermediador.cnpj.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    return `<infIntermed><CNPJ>${cnpj}</CNPJ><idCadIntTran>${escaparXml(intermediador.identificador)}</idCadIntTran></infIntermed>`;
  }

  private buildTransporteXml(transporte?: any): string {
    if (!transporte) {
      return `<transp><modFrete>9</modFrete></transp>`;
    }

    const modFrete = transporte.modalidadeFrete || '9';
    let transportaXml = '';
    if (transporte.cnpjCpf || transporte.nome) {
      const doc = (transporte.cnpjCpf || '').replace(/\D/g, '');
      const docTag = doc.length === 11 ? `<CPF>${doc}</CPF>` : `<CNPJ>${doc}</CNPJ>`;
      transportaXml = `
      <transporta>
        ${doc ? docTag : ''}
        ${transporte.nome ? `<xNome>${escaparXml(transporte.nome)}</xNome>` : ''}
        ${transporte.inscricaoEstadual ? `<IE>${escaparXml(transporte.inscricaoEstadual.replace(/\D/g, ''))}</IE>` : ''}
        ${transporte.endereco ? `<xEnder>${escaparXml(transporte.endereco)}</xEnder>` : ''}
        ${transporte.municipio ? `<xMun>${escaparXml(transporte.municipio)}</xMun>` : ''}
        ${transporte.uf ? `<UF>${escaparXml(transporte.uf)}</UF>` : ''}
      </transporta>`;
    }

    let retTranspXml = '';
    if (transporte.icmsRetencao?.valorServico) {
      const r = transporte.icmsRetencao;
      retTranspXml = `
      <retTransp>
        <vServ>${Number(r.valorServico).toFixed(2)}</vServ>
        <vBCRet>${Number(r.baseCalculo || r.valorServico).toFixed(2)}</vBCRet>
        <pICMSRet>${Number(r.aliquota || 0).toFixed(2)}</pICMSRet>
        <vICMSRet>${Number(r.valorIcmsRetido || 0).toFixed(2)}</vICMSRet>
        <CFOP>${r.cfop || '5353'}</CFOP>
        <cMunFG>${r.codigoMunicipio || ''}</cMunFG>
      </retTransp>`;
    }

    let veicTranspXml = '';
    if (transporte.placaVeiculo) {
      veicTranspXml = `
      <veicTransp>
        <placa>${escaparXml(transporte.placaVeiculo.replace(/[^a-zA-Z0-9]/g, ''))}</placa>
        ${transporte.ufVeiculo ? `<UF>${escaparXml(transporte.ufVeiculo)}</UF>` : ''}
        ${transporte.rntcVeiculo ? `<RNTC>${escaparXml(transporte.rntcVeiculo)}</RNTC>` : ''}
      </veicTransp>`;
    }

    let volXml = '';
    if (transporte.volumes && transporte.volumes.length > 0) {
      volXml = transporte.volumes
        .map(
          (v: any) => `
      <vol>
        ${v.quantidade ? `<qVol>${v.quantidade}</qVol>` : ''}
        ${v.especie ? `<esp>${escaparXml(v.especie)}</esp>` : ''}
        ${v.marca ? `<marca>${escaparXml(v.marca)}</marca>` : ''}
        ${v.numero ? `<nVol>${escaparXml(v.numero)}</nVol>` : ''}
        ${v.pesoLiquido ? `<pesoL>${Number(v.pesoLiquido).toFixed(3)}</pesoL>` : ''}
        ${v.pesoBruto ? `<pesoB>${Number(v.pesoBruto).toFixed(3)}</pesoB>` : ''}
      </vol>`,
        )
        .join('');
    }

    return `<transp><modFrete>${modFrete}</modFrete>${transportaXml}${retTranspXml}${veicTranspXml}${volXml}</transp>`;
  }

  private buildCobrancaXml(cobranca?: any, vNF: number = 0, vDesc: number = 0): string {
    if (!cobranca || (!cobranca.fatura && (!cobranca.duplicatas || cobranca.duplicatas.length === 0))) {
      return '';
    }

    let fatXml = '';
    if (cobranca.fatura) {
      const f = cobranca.fatura;
      fatXml = `
      <fat>
        ${f.numero ? `<nFat>${escaparXml(f.numero)}</nFat>` : ''}
        <vOrig>${Number(f.valorOriginal || vNF + vDesc).toFixed(2)}</vOrig>
        <vDesc>${Number(f.valorDesconto || vDesc).toFixed(2)}</vDesc>
        <vLiq>${Number(f.valorLiquido || vNF).toFixed(2)}</vLiq>
      </fat>`;
    }

    let dupXml = '';
    if (cobranca.duplicatas && cobranca.duplicatas.length > 0) {
      dupXml = cobranca.duplicatas
        .map(
          (d: any) => `
      <dup>
        <nDup>${escaparXml(d.numero)}</nDup>
        <dVenc>${d.dataVencimento}</dVenc>
        <vDup>${Number(d.valor).toFixed(2)}</vDup>
      </dup>`,
        )
        .join('');
    }

    return `<cobr>${fatXml}${dupXml}</cobr>`;
  }

  private buildPagamentoXml(pagamentos?: PagamentoItemDto[], vNF: number = 0, troco?: number): string {
    if (!pagamentos || pagamentos.length === 0) {
      return `
    <pag>
      <detPag>
        <indPag>0</indPag>
        <tPag>01</tPag>
        <vPag>${vNF.toFixed(2)}</vPag>
      </detPag>
    </pag>`;
    }

    const detPagXml = pagamentos
      .map(
        (p) => `
      <detPag>
        ${p.indicadorPagamento !== undefined ? `<indPag>${p.indicadorPagamento}</indPag>` : '<indPag>0</indPag>'}
        <tPag>${p.formaPagamento || '01'}</tPag>
        ${p.descricaoPagamento ? `<xPag>${escaparXml(p.descricaoPagamento)}</xPag>` : ''}
        <vPag>${Number(p.valorPagamento).toFixed(2)}</vPag>
        ${this.buildCardXml(p)}
      </detPag>`,
      )
      .join('');

    const trocoXml = troco > 0 ? `<vTroco>${Number(troco).toFixed(2)}</vTroco>` : '';
    return `<pag>${detPagXml}${trocoXml}</pag>`;
  }

  /** Grupo card (YA04). Sem dados da transação, o pagamento sai como não integrado. */
  private buildCardXml(pagamento: PagamentoItemDto): string {
    if (!exigeGrupoCard(pagamento.formaPagamento)) return '';
    const cnpj = (pagamento.cnpjInstituicaoPagamento || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    const tag = (nome: string, valor?: string) => (valor ? `<${nome}>${escaparXml(valor)}</${nome}>` : '');
    return (
      `<card><tpIntegra>${pagamento.tipoIntegracao || '2'}</tpIntegra>` +
      tag('CNPJ', cnpj) +
      tag('tBand', pagamento.bandeira) +
      tag('cAut', pagamento.codigoAutorizacao) +
      '</card>'
    );
  }

  /**
   * Monta o XML do Envelope de Lote para envio à SEFAZ (`<enviNFe>`)
   */
  buildEnviNfeXml(xmlNfeAssinado: string, idLote: string, sincrono = true): string {
    const indSinc = sincrono ? '1' : '0';
    return `<?xml version="1.0" encoding="UTF-8"?>
<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <idLote>${idLote}</idLote>
  <indSinc>${indSinc}</indSinc>
  ${xmlNfeAssinado.replace(/<\?xml.*?\?>/, '')}
</enviNFe>`.trim();
  }

  /**
   * Monta o XML de Pedido de Status do Serviço (`<consStatServ>`)
   */
  buildConsStatServXml(codigoUf: string, ambiente: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <tpAmb>${ambiente}</tpAmb>
  <cUF>${codigoUf}</cUF>
  <xServ>STATUS</xServ>
</consStatServ>`.trim();
  }

  /**
   * Monta o pedido de consulta da situação da nota (`<consSitNFe>`)
   */
  buildConsSitNfeXml(chaveAcesso: string, ambiente: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<consSitNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <tpAmb>${ambiente}</tpAmb>
  <xServ>CONSULTAR</xServ>
  <chNFe>${chaveAcesso}</chNFe>
</consSitNFe>`.trim();
  }

  /**
   * Monta o pedido de inutilização de uma faixa de numeração (`<inutNFe>`), ainda sem assinatura
   */
  buildInutNfeXml(pedido: {
    ambiente: string;
    codigoUf: string;
    ano: string; // 2 dígitos
    cnpj: string;
    modelo: string;
    serie: number;
    numeroInicial: number;
    numeroFinal: number;
    justificativa: string;
  }): string {
    const { ambiente, codigoUf, ano, modelo, serie, numeroInicial, numeroFinal } = pedido;
    const cnpj = pedido.cnpj.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    const id =
      `ID${codigoUf}${ano}${cnpj}${modelo}${String(serie).padStart(3, '0')}` +
      `${String(numeroInicial).padStart(9, '0')}${String(numeroFinal).padStart(9, '0')}`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<inutNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <infInut Id="${id}">
    <tpAmb>${ambiente}</tpAmb>
    <xServ>INUTILIZAR</xServ>
    <cUF>${codigoUf}</cUF>
    <ano>${ano}</ano>
    <CNPJ>${cnpj}</CNPJ>
    <mod>${modelo}</mod>
    <serie>${serie}</serie>
    <nNFIni>${numeroInicial}</nNFIni>
    <nNFFin>${numeroFinal}</nNFFin>
    <xJust>${escaparXml(pedido.justificativa)}</xJust>
  </infInut>
</inutNFe>`.trim();
  }

  /**
   * Monta o XML de Evento SEFAZ (Cancelamento ou Carta de Correção)
   */
  buildEventoXml(
    codigoUf: string,
    ambiente: string,
    cnpjEmitente: string,
    chaveAcesso: string,
    tipoEvento: '110111' | '110110', // 110111 = Cancelamento, 110110 = CC-e
    sequenciaEvento: number,
    detalheEventoXml: string,
  ): string {
    const dataHora = formatarDataFiscal(new Date());
    const idEvento = `ID${tipoEvento}${chaveAcesso}${String(sequenciaEvento).padStart(2, '0')}`;

    return `<?xml version="1.0" encoding="UTF-8"?>
<evento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">
  <infEvento Id="${idEvento}">
    <cOrgao>${codigoUf}</cOrgao>
    <tpAmb>${ambiente}</tpAmb>
    <CNPJ>${cnpjEmitente.replace(/\D/g, '')}</CNPJ>
    <chNFe>${chaveAcesso}</chNFe>
    <dhEvento>${dataHora}</dhEvento>
    <tpEvento>${tipoEvento}</tpEvento>
    <nSeqEvento>${sequenciaEvento}</nSeqEvento>
    <verEvento>1.00</verEvento>
    <detEvento versao="1.00">
      ${detalheEventoXml}
    </detEvento>
  </infEvento>
</evento>`.trim();
  }

  /**
   * Monta o XML de Envio de Evento (`<envEvento>`)
   */
  buildEnvEventoXml(xmlEventoAssinado: string, idLote: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">
  <idLote>${idLote}</idLote>
  ${xmlEventoAssinado.replace(/<\?xml.*?\?>/, '')}
</envEvento>`.trim();
  }
}
