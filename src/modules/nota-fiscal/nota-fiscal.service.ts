import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotaFiscalEntity } from './entity/nota-fiscal.entity';
import { EmitirNfeDto } from './dto/emitir-nfe.dto';
import { StatusNfeEnum } from './enum/status-nfe.enum';
import { EmitenteService } from '../emitente/emitente.service';
import { SefazXmlBuilderService } from '../sefaz/service/sefaz-xml-builder.service';
import { SefazService } from '../sefaz/sefaz.service';
import { DanfeService } from './service/danfe.service';
import { EmissaoService, ORDEM_REFERENCIA } from './service/emissao.service';
import { WebhookService } from '../webhook/webhook.service';
import { WebhookEventoEnum } from '../webhook/enum/webhook-evento.enum';
import { TenantService } from '../tenant/tenant.service';
import { EventoFiscalEntity } from '../evento-fiscal/entity/evento-fiscal.entity';
import { TipoEventoFiscalEnum } from '../evento-fiscal/enum/tipo-evento-fiscal.enum';
import { montarChaveAcesso } from '../../common/utils/chave-acesso.util';
import { caracteresInvalidos, escaparXml } from '../../common/utils/texto-fiscal.util';

@Injectable()
export class NotaFiscalService {
  private readonly logger = new Logger(NotaFiscalService.name);

  constructor(
    @InjectRepository(NotaFiscalEntity)
    private readonly notaFiscalRepository: Repository<NotaFiscalEntity>,
    @InjectRepository(EventoFiscalEntity)
    private readonly eventoRepository: Repository<EventoFiscalEntity>,
    private readonly emitenteService: EmitenteService,
    private readonly xmlBuilder: SefazXmlBuilderService,
    private readonly sefazService: SefazService,
    private readonly danfeService: DanfeService,
    private readonly webhookService: WebhookService,
    private readonly tenantService: TenantService,
    private readonly emissaoService: EmissaoService,
  ) {}

  /**
   * Emite a NF-e ou a NFC-e (ver EmissaoService)
   */
  async emitir(tenantId: string, dto: EmitirNfeDto): Promise<NotaFiscalEntity> {
    return this.emissaoService.emitir(tenantId, dto);
  }

  /**
   * Consulta a nota na SEFAZ pela chave de acesso e atualiza a situação dela
   */
  async consultar(idOuChave: string, tenantId: string): Promise<NotaFiscalEntity> {
    return this.emissaoService.consultar(await this.buscarPorIdOuChave(idOuChave, tenantId));
  }

  /**
   * Gera o Buffer PDF de Pré-visualização do DANFE
   */
  async gerarPreviewDanfe(tenantId: string, dto: EmitirNfeDto): Promise<Buffer> {
    const emitente = await this.emitenteService.findByIdAndTenant(dto.emitenteId, tenantId);
    const numero = dto.numero || 1;
    const serie = dto.serie || 1;
    const chaveAcesso = montarChaveAcesso({
      codigoUf: emitente.codigoMunicipioIbge.substring(0, 2),
      dataEmissao: new Date(),
      cnpj: emitente.cnpj,
      modelo: dto.modelo || '55',
      serie,
      numero,
      tipoEmissao: '1',
      codigoNumerico: '12345678',
    });

    const xml = this.xmlBuilder.buildNfeXml(chaveAcesso, numero, serie, emitente, dto);
    return this.danfeService.gerarDanfePdf(xml);
  }

  /**
   * Obtém o Buffer PDF do DANFE de uma nota existente
   */
  async obterDanfePdf(idOuChave: string, tenantId: string): Promise<Buffer> {
    const nota = await this.buscarPorIdOuChave(idOuChave, tenantId);
    const xml = nota.xmlProtocolado || nota.xmlAssinado || nota.xmlGerado;

    if (!xml) {
      throw new NotFoundException('XML da nota fiscal não disponível para gerar DANFE');
    }

    return this.danfeService.gerarDanfePdf(xml, nota.status === StatusNfeEnum.CANCELADA);
  }

  /**
   * Obtém o XML da nota fiscal (protocolado se disponível, senão assinado/gerado)
   */
  async obterXml(idOuChave: string, tenantId: string): Promise<string> {
    const nota = await this.buscarPorIdOuChave(idOuChave, tenantId);
    const xml = nota.xmlProtocolado || nota.xmlAssinado || nota.xmlGerado;

    if (!xml) {
      throw new NotFoundException('XML da nota fiscal não encontrado');
    }

    return xml;
  }

  /**
   * Cancela uma NF-e autorizada na SEFAZ
   */
  async cancelar(
    idOuChave: string,
    tenantId: string,
    justificativa: string,
  ): Promise<NotaFiscalEntity> {
    const nota = await this.buscarPorIdOuChave(idOuChave, tenantId);
    const tenant = await this.tenantService.findById(tenantId);

    if (nota.status !== StatusNfeEnum.AUTORIZADA) {
      throw new BadRequestException(
        `Apenas notas com status AUTORIZADA podem ser canceladas. Status atual: ${nota.status}`,
      );
    }

    if (!justificativa || justificativa.length < 15 || justificativa.length > 255) {
      throw new BadRequestException('A justificativa de cancelamento deve ter entre 15 e 255 caracteres');
    }
    this.exigirTextoAceito('justificativa', justificativa);

    const detalheXml = `<descEvento>Cancelamento</descEvento><nProt>${nota.protocoloAutorizacao}</nProt><xJust>${escaparXml(justificativa)}</xJust>`;

    const resultadoEvento = await this.sefazService.transmitirEvento(
      nota.emitenteId,
      tenantId,
      nota.chaveAcesso,
      '110111',
      1,
      detalheXml,
    );

    if (!resultadoEvento.sucesso) {
      throw new BadRequestException(
        `SEFAZ rejeitou o cancelamento (#${resultadoEvento.cStat}): ${resultadoEvento.xMotivo}`,
      );
    }

    // Salva evento fiscal
    const evento = this.eventoRepository.create({
      notaFiscalId: nota.id,
      tipoEvento: TipoEventoFiscalEnum.CANCELAMENTO,
      sequenciaEvento: 1,
      descricao: justificativa,
      protocoloEvento: resultadoEvento.nProtEvento,
      cStat: resultadoEvento.cStat,
      xMotivo: resultadoEvento.xMotivo,
      xmlEvento: resultadoEvento.xmlEventoAssinado,
    });
    await this.eventoRepository.save(evento);

    // Atualiza status da nota
    nota.status = StatusNfeEnum.CANCELADA;
    // save(nota) com a lista antiga de eventos faz o TypeORM desvincular o evento recém-gravado e falhar
    nota.eventos = [...(nota.eventos || []), evento];
    const notaAtualizada = await this.notaFiscalRepository.save(nota);

    // Dispara webhook
    if (tenant?.webhookUrl) {
      this.webhookService
        .disparar(
          tenantId,
          tenant.webhookUrl,
          WebhookEventoEnum.NFE_CANCELADA,
          {
            id: nota.id,
            referenciaExterna: nota.referenciaExterna,
            chaveAcesso: nota.chaveAcesso,
            status: nota.status,
            protocoloCancelamento: resultadoEvento.nProtEvento,
            justificativa,
          },
          nota.id,
        )
        .catch((err) => this.logger.error(`Erro webhook cancelamento: ${err.message}`));
    }

    return notaAtualizada;
  }

  /**
   * Envia uma Carta de Correção Eletrônica (CC-e) para a SEFAZ
   */
  async cartaCorrecao(
    idOuChave: string,
    tenantId: string,
    correcao: string,
  ): Promise<EventoFiscalEntity> {
    const nota = await this.buscarPorIdOuChave(idOuChave, tenantId);
    const tenant = await this.tenantService.findById(tenantId);

    if (nota.status !== StatusNfeEnum.AUTORIZADA) {
      throw new BadRequestException(
        `Carta de Correção só pode ser emitida para notas AUTORIZADAS. Status atual: ${nota.status}`,
      );
    }

    if (!correcao || correcao.length < 15 || correcao.length > 1000) {
      throw new BadRequestException('A correção deve ter entre 15 e 1000 caracteres');
    }
    this.exigirTextoAceito('correcao', correcao);

    // Identifica próxima sequência
    const eventos = await this.eventoRepository.find({
      where: { notaFiscalId: nota.id, tipoEvento: TipoEventoFiscalEnum.CARTA_CORRECAO },
    });
    const sequencia = eventos.length + 1;

    const xCondUso =
      'A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.';

    const detalheXml = `<descEvento>Carta de Correcao</descEvento><xCorrecao>${escaparXml(correcao)}</xCorrecao><xCondUso>${xCondUso}</xCondUso>`;

    const resultadoEvento = await this.sefazService.transmitirEvento(
      nota.emitenteId,
      tenantId,
      nota.chaveAcesso,
      '110110',
      sequencia,
      detalheXml,
    );

    if (!resultadoEvento.sucesso) {
      throw new BadRequestException(
        `SEFAZ rejeitou a Carta de Correção (#${resultadoEvento.cStat}): ${resultadoEvento.xMotivo}`,
      );
    }

    const evento = this.eventoRepository.create({
      notaFiscalId: nota.id,
      tipoEvento: TipoEventoFiscalEnum.CARTA_CORRECAO,
      sequenciaEvento: sequencia,
      descricao: correcao,
      protocoloEvento: resultadoEvento.nProtEvento,
      cStat: resultadoEvento.cStat,
      xMotivo: resultadoEvento.xMotivo,
      xmlEvento: resultadoEvento.xmlEventoAssinado,
    });

    const eventoSalvo = await this.eventoRepository.save(evento);

    if (tenant?.webhookUrl) {
      this.webhookService
        .disparar(
          tenantId,
          tenant.webhookUrl,
          WebhookEventoEnum.EVENTO_REGISTRADO,
          {
            id: nota.id,
            chaveAcesso: nota.chaveAcesso,
            tipoEvento: 'CARTA_CORRECAO',
            sequenciaEvento: sequencia,
            protocoloEvento: resultadoEvento.nProtEvento,
            correcao,
          },
          nota.id,
        )
        .catch((err) => this.logger.error(`Erro webhook CC-e: ${err.message}`));
    }

    return eventoSalvo as EventoFiscalEntity;
  }

  async findById(id: string, tenantId: string): Promise<NotaFiscalEntity> {
    const nota = await this.notaFiscalRepository.findOne({
      where: { id, tenantId },
      relations: ['emitente', 'eventos'],
    });

    if (!nota) {
      throw new NotFoundException('Nota fiscal não encontrada');
    }

    return nota;
  }

  async findByChaveAcesso(chaveAcesso: string, tenantId: string): Promise<NotaFiscalEntity> {
    const nota = await this.notaFiscalRepository.findOne({
      where: { chaveAcesso, tenantId },
      relations: ['emitente', 'eventos'],
    });

    if (!nota) {
      throw new NotFoundException('Nota fiscal não encontrada para esta chave');
    }

    return nota;
  }

  /** Com referência repetida, devolve a nota mais adiantada (autorizada primeiro) e, entre iguais, a mais nova. */
  async findByReferencia(
    referenciaExterna: string,
    tenantId: string,
    emitenteId?: string,
  ): Promise<NotaFiscalEntity> {
    const notas = await this.notaFiscalRepository.find({
      where: { referenciaExterna, tenantId, ...(emitenteId ? { emitenteId } : {}) },
      relations: ['emitente', 'eventos'],
      order: { createdAt: 'DESC' },
    });

    if (!notas.length) {
      throw new NotFoundException('Nota fiscal não encontrada para esta referência');
    }

    const posicao = (nota: NotaFiscalEntity) => ORDEM_REFERENCIA.indexOf(nota.status);
    return notas.sort((a, b) => posicao(a) - posicao(b))[0];
  }

  private async buscarPorIdOuChave(idOuChave: string, tenantId: string): Promise<NotaFiscalEntity> {
    if (idOuChave.length === 44 && /^\d+$/.test(idOuChave)) {
      return this.findByChaveAcesso(idOuChave, tenantId);
    }
    if (idOuChave.startsWith('polutec_nfe_') || idOuChave.startsWith('ref_')) {
      return this.findByReferencia(idOuChave, tenantId);
    }
    return this.findById(idOuChave, tenantId);
  }

  async findAllByTenant(tenantId: string): Promise<NotaFiscalEntity[]> {
    return this.notaFiscalRepository.find({
      where: { tenantId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  private exigirTextoAceito(campo: string, texto: string): void {
    const invalidos = caracteresInvalidos(texto);
    if (invalidos.length) {
      throw new BadRequestException(`${campo} tem caracteres que a SEFAZ não aceita: ${invalidos.join(' ')}`);
    }
  }
}
