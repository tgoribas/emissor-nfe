import { Injectable, Logger } from '@nestjs/common';
import { SefazXmlBuilderService } from './service/sefaz-xml-builder.service';
import { SefazSignerService } from './service/sefaz-signer.service';
import { SefazClientService } from './service/sefaz-client.service';
import { CertificadoService } from '../certificado/certificado.service';
import { EmitenteService } from '../emitente/emitente.service';
import { formatarDataFiscal } from '../../common/utils/data-fiscal.util';
import { SefazServicoEnum } from './enum/sefaz-servico.enum';
import { EmitirNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import { EmitenteEntity } from '../emitente/entity/emitente.entity';
import { CSTAT_EVENTO_ACEITO, CSTAT_ILEGIVEL, CSTAT_INUTILIZADA } from './constants/cstat.constant';
import { lerGrupo, lerProtocolo, lerTag, lerTexto, Protocolo } from './resposta-sefaz';

/** Nota pronta para o envio. Guardada antes de transmitir, para ser recuperada se a resposta se perder. */
export interface NotaAssinada {
  xmlGerado: string;
  xmlAssinado: string;
}

/** Resultado do envio ou da consulta de uma nota. */
export interface SefazSituacaoNota {
  cStat: string;
  xMotivo: string;
  /** Protocolo de autorização ou denegação, quando a SEFAZ o devolve. */
  protocolo?: Protocolo;
  /** Evento de cancelamento registrado na SEFAZ (só na consulta). */
  cancelamento?: { protocolo: string; justificativa?: string; xml: string };
}

export interface SefazInutilizacaoResult {
  sucesso: boolean;
  cStat: string;
  xMotivo: string;
  protocolo?: string;
  dhRecbto?: string;
  /** ProcInutNFe: pedido assinado e resposta. O emitente deve guardá-lo. */
  xml?: string;
}

export interface FaixaInutilizacao {
  modelo: string;
  serie: number;
  numeroInicial: number;
  numeroFinal: number;
  justificativa: string;
}

export interface SefazEventoResult {
  sucesso: boolean;
  cStat: string;
  xMotivo: string;
  nProtEvento?: string;
  dhRegEvento?: Date;
  xmlEventoAssinado: string;
  respostaSefazRaw: any;
}

@Injectable()
export class SefazService {
  private readonly logger = new Logger(SefazService.name);

  constructor(
    private readonly xmlBuilder: SefazXmlBuilderService,
    private readonly signer: SefazSignerService,
    private readonly client: SefazClientService,
    private readonly certificadoService: CertificadoService,
    private readonly emitenteService: EmitenteService,
  ) {}

  private getAmbienteEfetivo(ambienteEmitente?: string): '1' | '2' {
    if (process.env.SEFAZ_FORCE_HOMOLOGACAO === 'true') {
      return '2';
    }
    return (ambienteEmitente || process.env.SEFAZ_DEFAULT_AMBIENTE || '2') as '1' | '2';
  }

  /** Envia o XML com o certificado do emitente, ao web service do modelo informado. */
  private async enviar(emitente: EmitenteEntity, servico: SefazServicoEnum, xml: string, modelo: string) {
    const { certPem, keyPem, pfxBuffer, senha } = await this.certificadoService.getCertificadoPem(emitente.id);
    return this.client.sendSoapRequest(
      this.getAmbienteEfetivo(emitente.ambienteSefaz),
      emitente.uf,
      servico,
      xml,
      pfxBuffer,
      senha,
      certPem,
      keyPem,
      modelo,
    );
  }

  /**
   * Consulta o Status do Serviço da SEFAZ para o Emitente informado
   */
  async consultarStatusServico(emitenteId: string, tenantId: string, modelo = '55') {
    const emitente = await this.emitenteService.findByIdAndTenant(emitenteId, tenantId);
    const cUF = emitente.codigoMunicipioIbge.substring(0, 2);
    const xml = this.xmlBuilder.buildConsStatServXml(cUF, this.getAmbienteEfetivo(emitente.ambienteSefaz));
    return this.enviar(emitente, SefazServicoEnum.STATUS_SERVICO, xml, modelo);
  }

  /** Monta e assina a nota, sem enviar. Um erro aqui (certificado, assinatura) garante que nada foi transmitido. */
  async prepararNota(
    chaveAcesso: string,
    numero: number,
    serie: number,
    emitente: EmitenteEntity,
    dto: EmitirNfeDto,
  ): Promise<NotaAssinada> {
    // getCertificadoPem recusa certificado vencido antes de a nota sair
    const { pfxBuffer, senha } = await this.certificadoService.getCertificadoPem(emitente.id);
    const csc = dto.modelo === '65' ? await this.emitenteService.getCsc(emitente.id) : undefined;
    const xmlGerado = this.xmlBuilder.buildNfeXml(chaveAcesso, numero, serie, emitente, dto, csc);
    return { xmlGerado, xmlAssinado: this.signer.signXml(xmlGerado, pfxBuffer, senha) };
  }

  /**
   * Transmite a nota assinada em lote síncrono de uma nota.
   * Um erro aqui não garante nada: a SEFAZ pode ter autorizado a nota e a resposta ter se perdido.
   */
  async autorizar(emitente: EmitenteEntity, xmlAssinado: string, modelo: string): Promise<SefazSituacaoNota> {
    const idLote = String(Date.now()).substring(0, 15);
    const xmlLote = this.xmlBuilder.buildEnviNfeXml(xmlAssinado, idLote, true);
    const { rawXml } = await this.enviar(emitente, SefazServicoEnum.AUTORIZACAO, xmlLote, modelo);
    const protocolo = lerProtocolo(rawXml);
    // O cStat da nota fica no protocolo; o do lote só vale quando ela não chegou a ser processada
    return { ...this.lerSituacao(protocolo?.xml ?? lerGrupo(rawXml, 'retEnviNFe')), protocolo };
  }

  /** Consulta a situação da nota pela chave de acesso (NFeConsultaProtocolo4). */
  async consultarNota(emitente: EmitenteEntity, chaveAcesso: string): Promise<SefazSituacaoNota> {
    const xml = this.xmlBuilder.buildConsSitNfeXml(chaveAcesso, this.getAmbienteEfetivo(emitente.ambienteSefaz));
    const { rawXml } = await this.enviar(
      emitente,
      SefazServicoEnum.CONSULTA_PROTOCOLO,
      xml,
      chaveAcesso.substring(20, 22),
    );
    const retorno = lerGrupo(rawXml, 'retConsSitNFe');
    return {
      ...this.lerSituacao(retorno),
      protocolo: lerProtocolo(retorno),
      cancelamento: this.lerCancelamento(retorno),
    };
  }

  /** Inutiliza uma faixa de numeração não usada (NFeInutilizacao4). */
  async inutilizar(emitente: EmitenteEntity, faixa: FaixaInutilizacao): Promise<SefazInutilizacaoResult> {
    const { pfxBuffer, senha } = await this.certificadoService.getCertificadoPem(emitente.id);
    const pedido = this.xmlBuilder.buildInutNfeXml({
      ...faixa,
      ambiente: this.getAmbienteEfetivo(emitente.ambienteSefaz),
      codigoUf: emitente.codigoMunicipioIbge.substring(0, 2),
      ano: formatarDataFiscal(new Date()).substring(2, 4),
      cnpj: emitente.cnpj,
    });
    const assinado = this.signer.signXml(pedido, pfxBuffer, senha).replace(/<\?xml.*?\?>/, '');
    const { rawXml } = await this.enviar(emitente, SefazServicoEnum.INUTILIZACAO, assinado, faixa.modelo);
    const retorno = lerGrupo(rawXml, 'retInutNFe');
    const situacao = this.lerSituacao(retorno);
    const sucesso = situacao.cStat === CSTAT_INUTILIZADA;
    return {
      ...situacao,
      sucesso,
      protocolo: lerTag(retorno, 'nProt'),
      dhRecbto: lerTag(retorno, 'dhRecbto'),
      xml: sucesso
        ? `<?xml version="1.0" encoding="UTF-8"?>\n<ProcInutNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${assinado}${retorno}</ProcInutNFe>`
        : undefined,
    };
  }

  private lerSituacao(retorno?: string): { cStat: string; xMotivo: string } {
    return {
      cStat: lerTag(retorno, 'cStat') || CSTAT_ILEGIVEL,
      xMotivo: lerTexto(retorno, 'xMotivo') || 'Resposta SEFAZ não identificada',
    };
  }

  /** 110111 = cancelamento; 110112 = cancelamento por substituição (NFC-e). */
  private lerCancelamento(retorno?: string): SefazSituacaoNota['cancelamento'] {
    const eventos = retorno?.match(/<(?:\w+:)?procEventoNFe[\s\S]*?<\/(?:\w+:)?procEventoNFe>/g) || [];
    const evento = eventos.find((e) => ['110111', '110112'].includes(lerTag(e, 'tpEvento')));
    const protocolo = evento && lerTag(lerGrupo(evento, 'retEvento'), 'nProt');
    return protocolo ? { protocolo, justificativa: lerTexto(evento, 'xJust'), xml: evento } : undefined;
  }

  /**
   * Transmite um Evento Fiscal para a SEFAZ (Cancelamento ou Carta de Correção)
   */
  async transmitirEvento(
    emitenteId: string,
    tenantId: string,
    chaveAcesso: string,
    tipoEvento: '110111' | '110110',
    sequenciaEvento: number,
    detalheEventoXml: string,
  ): Promise<SefazEventoResult> {
    const emitente = await this.emitenteService.findByIdAndTenant(emitenteId, tenantId);
    const { pfxBuffer, senha } = await this.certificadoService.getCertificadoPem(emitenteId);
    const ambienteEfetivo = this.getAmbienteEfetivo(emitente.ambienteSefaz);
    const cUF = emitente.codigoMunicipioIbge.substring(0, 2);

    // 1. Gera XML do Evento
    const xmlEvento = this.xmlBuilder.buildEventoXml(
      cUF,
      ambienteEfetivo,
      emitente.cnpj,
      chaveAcesso,
      tipoEvento,
      sequenciaEvento,
      detalheEventoXml,
    );

    // 2. Assina o Evento
    const xmlEventoAssinado = this.signer.signXml(xmlEvento, pfxBuffer, senha);

    // 3. Monta Envelope de Lote de Evento
    const idLote = String(Date.now()).substring(0, 15);
    const xmlEnvEvento = this.xmlBuilder.buildEnvEventoXml(xmlEventoAssinado, idLote);

    // 4. Envia via WebService RECEPCAO_EVENTO
    const respostaSefaz = await this.enviar(
      emitente,
      SefazServicoEnum.RECEPCAO_EVENTO,
      xmlEnvEvento,
      chaveAcesso.substring(20, 22),
    );

    // 5. Processa Retorno
    const parsedData = respostaSefaz.data;
    const { cStat, xMotivo, dhRegEvento, ...dados } = this.extrairDadosEvento(parsedData);
    // O parser perde dígitos dos protocolos de 17 posições (NFC-e de SP)
    const nProtEvento = lerTag(lerGrupo(respostaSefaz.rawXml, 'retEvento'), 'nProt') || dados.nProtEvento;

    const sucesso = CSTAT_EVENTO_ACEITO.includes(cStat);

    return {
      sucesso,
      cStat,
      xMotivo,
      nProtEvento,
      dhRegEvento: dhRegEvento ? new Date(dhRegEvento) : new Date(),
      xmlEventoAssinado,
      respostaSefazRaw: respostaSefaz,
    };
  }

  /**
   * Helper para simular/inspecionar XML assinado sem enviar para a SEFAZ
   */
  async gerarXmlAssinadoPreview(
    chaveAcesso: string,
    numero: number,
    serie: number,
    emitenteId: string,
    tenantId: string,
    dto: EmitirNfeDto,
  ) {
    const emitente = await this.emitenteService.findByIdAndTenant(emitenteId, tenantId);
    const { pfxBuffer, senha } = await this.certificadoService.getCertificadoDecrypted(emitenteId);

    const xmlNfe = this.xmlBuilder.buildNfeXml(chaveAcesso, numero, serie, emitente, dto);
    const xmlAssinado = this.signer.signXml(xmlNfe, pfxBuffer, senha);

    return {
      chaveAcesso,
      xmlNfe,
      xmlAssinado,
    };
  }

  private extrairDadosEvento(data: any): {
    cStat: string;
    xMotivo: string;
    nProtEvento?: string;
    dhRegEvento?: string;
  } {
    try {
      const envelope = data?.Envelope || data;
      const body = envelope?.Body || envelope;
      const resultMsg = body?.nfeRecepcaoEventoResult || body?.nfeResultMsg || body;
      const retEnvEvento = resultMsg?.retEnvEvento || resultMsg;
      const retEvento = retEnvEvento?.retEvento || retEnvEvento;
      const infEvento = retEvento?.infEvento || retEvento;

      const cStat = String(infEvento?.cStat || retEnvEvento?.cStat || '999');
      const xMotivo = String(infEvento?.xMotivo || retEnvEvento?.xMotivo || 'Resposta de evento não identificada');
      const nProtEvento = infEvento?.nProt ? String(infEvento.nProt) : undefined;
      const dhRegEvento = infEvento?.dhRegEvento ? String(infEvento.dhRegEvento) : undefined;

      return { cStat, xMotivo, nProtEvento, dhRegEvento };
    } catch (e) {
      return { cStat: '999', xMotivo: `Erro ao interpretar resposta de evento: ${e.message}` };
    }
  }
}
