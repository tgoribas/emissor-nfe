import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { montarChaveAcesso } from '../../../common/utils/chave-acesso.util';
import { parseDataFiscal } from '../../../common/utils/data-fiscal.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitenteService } from '../../emitente/emitente.service';
import { EventoFiscalEntity } from '../../evento-fiscal/entity/evento-fiscal.entity';
import { TipoEventoFiscalEnum } from '../../evento-fiscal/enum/tipo-evento-fiscal.enum';
import {
  CSTAT_AUTORIZADA,
  CSTAT_CANCELADA,
  CSTAT_DENEGADA,
  CSTAT_DUPLICIDADE,
  CSTAT_NAO_CONSTA,
  CSTAT_SEM_RESULTADO,
} from '../../sefaz/constants/cstat.constant';
import { montarNfeProc, Protocolo, protocoloConfere } from '../../sefaz/resposta-sefaz';
import { SefazService, SefazSituacaoNota } from '../../sefaz/sefaz.service';
import { SefazXmlBuilderService } from '../../sefaz/service/sefaz-xml-builder.service';
import { TipoDocumentoFiscalEnum } from '../../serie-numeracao/enum/tipo-documento-fiscal.enum';
import { SerieNumeracaoService } from '../../serie-numeracao/serie-numeracao.service';
import { TenantEntity } from '../../tenant/entity/tenant.entity';
import { TenantService } from '../../tenant/tenant.service';
import { WebhookEventoEnum } from '../../webhook/enum/webhook-evento.enum';
import { WebhookService } from '../../webhook/webhook.service';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';
import { NotaFiscalEntity } from '../entity/nota-fiscal.entity';
import { StatusNfeEnum as Status } from '../enum/status-nfe.enum';
import { TipoEmissaoNfeEnum } from '../enum/tipo-emissao-nfe.enum';
import { validarNota } from '../validacao/validar-nota';

/** Depois disso, uma nota PROCESSANDO é de um envio interrompido (cada chamada à SEFAZ dura até 40 s). */
const PRAZO_ENVIO = '2 minutes';
/** Com referência repetida em dados antigos, vale a nota mais adiantada. */
export const ORDEM_REFERENCIA = [
  Status.AUTORIZADA,
  Status.PROCESSANDO,
  Status.ERRO_ENVIO,
  Status.CANCELADA,
  Status.DENEGADA,
  Status.REJEITADA,
];

interface Pedido {
  tenant: TenantEntity;
  emitente: EmitenteEntity;
  dto: EmitirNfeDto;
}

/** O que fazer com a nota encontrada (ou criada) para uma referência. */
interface Tomada {
  acao: 'DEVOLVER' | 'CONSULTAR' | 'TRANSMITIR';
  nota: NotaFiscalEntity;
  dto?: EmitirNfeDto;
  /** Payload inválido em nota de situação incerta: só impede o reenvio, não a consulta. */
  erro?: Error;
}

/**
 * Emissão e consulta de notas na SEFAZ.
 * Nenhuma transação fica aberta durante a chamada HTTP. Quem vai transmitir "toma" a linha
 * (PROCESSANDO e tentativasEnvio + 1), e só grava o resultado se ainda for o dono dela.
 */
@Injectable()
export class EmissaoService {
  private readonly logger = new Logger(EmissaoService.name);

  constructor(
    @InjectRepository(NotaFiscalEntity)
    private readonly notas: Repository<NotaFiscalEntity>,
    @InjectRepository(EventoFiscalEntity)
    private readonly eventos: Repository<EventoFiscalEntity>,
    private readonly serieService: SerieNumeracaoService,
    private readonly emitenteService: EmitenteService,
    private readonly xmlBuilder: SefazXmlBuilderService,
    private readonly sefazService: SefazService,
    private readonly webhookService: WebhookService,
    private readonly tenantService: TenantService,
    private readonly dataSource: DataSource,
  ) {}

  async emitir(tenantId: string, dto: EmitirNfeDto): Promise<NotaFiscalEntity> {
    const emitente = await this.emitenteService.findByIdAndTenant(dto.emitenteId, tenantId);
    const tenant = await this.tenantService.findById(tenantId);
    const pedido = { tenant, emitente, dto };
    return dto.idempotente ? this.emitirPorReferencia(pedido) : this.emitirNova(pedido);
  }

  /** Cada chamada cria uma nota. Falha de comunicação vira HTTP 400. */
  private async emitirNova(pedido: Pedido): Promise<NotaFiscalEntity> {
    // Recusa dados inválidos antes de consumir numeração
    this.validar(pedido);
    const nota = await this.dataSource.transaction((manager) => this.criarNota(manager, pedido));
    const falha = await this.transmitir(nota, pedido);
    if (falha) throw new BadRequestException(`Erro na transmissão para a SEFAZ: ${falha}`);
    return nota;
  }

  /** Uma nota por referência: repetir a chamada recupera ou reenvia a mesma linha, com o mesmo número. */
  private async emitirPorReferencia(pedido: Pedido): Promise<NotaFiscalEntity> {
    const { referenciaExterna } = pedido.dto;
    if (!referenciaExterna?.trim() || referenciaExterna.length > 100) {
      throw new BadRequestException('idempotente exige referenciaExterna, com até 100 caracteres');
    }

    const { acao, nota, dto, erro } = await this.tomar(pedido);
    if (acao === 'DEVOLVER') return nota;
    if (acao === 'TRANSMITIR' || (await this.confirmarQueNaoConsta(nota, pedido, erro))) {
      await this.transmitir(nota, { ...pedido, dto });
    }
    return this.recarregar(nota);
  }

  /**
   * Decide o que fazer com a referência e, se for o caso, toma a linha para esta chamada.
   * O lock serializa as chamadas da mesma referência só enquanto esta transação curta durar.
   */
  private tomar(pedido: Pedido): Promise<Tomada> {
    const { tenant, emitente, dto } = pedido;
    return this.dataSource.transaction(async (manager) => {
      const chaveLock = `${tenant.id}:${emitente.id}:${dto.referenciaExterna}`;
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [chaveLock]);

      const existente = await this.buscarPorReferencia(manager, pedido);
      if (!existente) {
        this.validar(pedido);
        return { acao: 'TRANSMITIR', nota: await this.criarNota(manager, pedido), dto };
      }

      const { nota, parada } = existente;
      if (nota.modeloDocumento !== (dto.modelo || '55')) {
        throw new BadRequestException(`referenciaExterna já usada em nota de modelo ${nota.modeloDocumento}`);
      }
      const incerta = nota.status === Status.ERRO_ENVIO || (nota.status === Status.PROCESSANDO && parada);
      if (!incerta && nota.status !== Status.REJEITADA) return { acao: 'DEVOLVER', nota };

      // Rejeição 704: a NFC-e reenviada sai com a hora do reenvio, não com a da primeira tentativa
      const reenvio = dto.modelo === '65' ? { ...dto, dataEmissao: undefined } : dto;
      const erro = this.erroDeValidacao({ ...pedido, dto: reenvio });
      if (erro && !incerta) throw erro;

      const posse = {
        status: Status.PROCESSANDO,
        tentativasEnvio: nota.tentativasEnvio + 1,
        cStat: null,
        xMotivo: null,
      };
      await manager.update(NotaFiscalEntity, nota.id, posse);
      return { acao: incerta ? 'CONSULTAR' : 'TRANSMITIR', nota: Object.assign(nota, posse), dto: reenvio, erro };
    });
  }

  private async buscarPorReferencia(manager: EntityManager, { tenant, emitente, dto }: Pedido) {
    // O prazo é medido no banco, que também grava updated_at: não depende do relógio nem do fuso da aplicação
    const [linha] = await manager.query(
      `SELECT id, updated_at < LOCALTIMESTAMP - interval '${PRAZO_ENVIO}' AS parada
         FROM notas_fiscais
        WHERE tenant_id = $1 AND emitente_id = $2 AND referencia_externa = $3
        ORDER BY array_position($4::text[], status::text), created_at DESC
        LIMIT 1`,
      [tenant.id, emitente.id, dto.referenciaExterna, ORDEM_REFERENCIA],
    );
    if (!linha) return undefined;
    return { nota: await manager.findOneBy(NotaFiscalEntity, { id: linha.id }), parada: linha.parada as boolean };
  }

  /** Reserva o número e cria a nota na mesma transação. */
  private async criarNota(manager: EntityManager, { tenant, emitente, dto }: Pedido): Promise<NotaFiscalEntity> {
    try {
      const modelo = dto.modelo || '55';
      const serie = dto.serie || 1;
      const numero =
        dto.numero ||
        (await this.serieService.getNextNumberAndIncrement(
          emitente.id,
          serie,
          modelo === '65' ? TipoDocumentoFiscalEnum.NFCE : TipoDocumentoFiscalEnum.NFE,
          manager,
        ));
      const tipoEmissao = dto.tipoEmissao || TipoEmissaoNfeEnum.NORMAL;
      const nota = manager.create(NotaFiscalEntity, {
        tenantId: tenant.id,
        emitenteId: emitente.id,
        referenciaExterna: dto.referenciaExterna,
        modeloDocumento: modelo,
        serie,
        numero,
        status: Status.PROCESSANDO,
        tipoEmissao,
        payloadOriginal: dto,
        tentativasEnvio: 1,
      });
      const codigoNumerico = Math.floor(10000000 + Math.random() * 90000000).toString();
      nota.chaveAcesso = this.montarChave(nota, emitente, dto, codigoNumerico);
      return await manager.save(nota);
    } catch (error) {
      throw new BadRequestException(`Erro ao reservar numeração de nota: ${error.message}`);
    }
  }

  private montarChave(nota: NotaFiscalEntity, emitente: EmitenteEntity, dto: EmitirNfeDto, codigoNumerico: string) {
    return montarChaveAcesso({
      codigoUf: emitente.codigoMunicipioIbge.substring(0, 2),
      dataEmissao: parseDataFiscal(dto.dataEmissao),
      cnpj: emitente.cnpj,
      modelo: nota.modeloDocumento,
      serie: nota.serie,
      numero: nota.numero,
      tipoEmissao: nota.tipoEmissao,
      codigoNumerico,
    });
  }

  /**
   * Transmite a nota e grava o resultado. Devolve a mensagem de falha quando não houve resposta
   * da SEFAZ sobre a nota, ou undefined quando houve (mesmo que rejeitada).
   */
  private async transmitir(nota: NotaFiscalEntity, { tenant, emitente, dto }: Pedido): Promise<string | undefined> {
    const xmlAnterior = nota.xmlAssinado;
    try {
      // O código numérico se repete no reenvio. Assim a chave só muda se mudar o mês, e um envio anterior
      // que chegue atrasado à SEFAZ dá duplicidade da mesma chave (204), que a consulta resolve
      const chaveAcesso = this.montarChave(nota, emitente, dto, nota.chaveAcesso.substring(35, 43));
      const assinada = await this.sefazService.prepararNota(chaveAcesso, nota.numero, nota.serie, emitente, dto);
      // Gravado antes do envio: se a resposta se perder, a consulta completa a nota com este XML
      const dono = await this.gravar(nota, { ...assinada, chaveAcesso, payloadOriginal: dto });
      if (!dono) return 'a nota foi assumida por outra chamada';
    } catch (error) {
      return this.registrarFalha(nota, Status.REJEITADA, error.message);
    }

    let situacao: SefazSituacaoNota;
    let status: Status;
    try {
      situacao = await this.sefazService.autorizar(emitente, nota.xmlAssinado, nota.modeloDocumento);
      status = this.statusDoEnvio(situacao.cStat, dto);
      if (situacao.cStat === CSTAT_DUPLICIDADE) {
        situacao = await this.sefazService.consultarNota(emitente, nota.chaveAcesso);
        status = this.statusDaConsulta(situacao.cStat) || Status.ERRO_ENVIO;
      }
    } catch (error) {
      return this.registrarFalha(nota, Status.ERRO_ENVIO, error.message);
    }

    await this.gravarSituacao(nota, tenant, status, situacao, [nota.xmlAssinado, xmlAnterior]);
    return status === Status.ERRO_ENVIO ? `${situacao.cStat} - ${situacao.xMotivo}` : undefined;
  }

  private statusDoEnvio(cStat: string, dto: EmitirNfeDto): Status {
    // Sem idempotente, 205 e 301 a 303 continuam saindo como REJEITADA, como sempre foi
    const denegada = dto.idempotente ? CSTAT_DENEGADA : ['110'];
    if (CSTAT_AUTORIZADA.includes(cStat)) return Status.AUTORIZADA;
    if (denegada.includes(cStat)) return Status.DENEGADA;
    return CSTAT_SEM_RESULTADO.includes(cStat) ? Status.ERRO_ENVIO : Status.REJEITADA;
  }

  /** Situação da nota na SEFAZ, ou undefined se a consulta não respondeu sobre ela. */
  private statusDaConsulta(cStat: string): Status | undefined {
    if (CSTAT_AUTORIZADA.includes(cStat)) return Status.AUTORIZADA;
    if (CSTAT_CANCELADA.includes(cStat)) return Status.CANCELADA;
    return CSTAT_DENEGADA.includes(cStat) ? Status.DENEGADA : undefined;
  }

  /**
   * Consulta uma nota de situação incerta antes de qualquer reenvio.
   * Devolve true só se a SEFAZ disser que a nota não existe lá; nos outros casos, grava o que ela respondeu.
   */
  private async confirmarQueNaoConsta(nota: NotaFiscalEntity, pedido: Pedido, erro?: Error): Promise<boolean> {
    let situacao: SefazSituacaoNota;
    try {
      situacao = await this.sefazService.consultarNota(pedido.emitente, nota.chaveAcesso);
    } catch (error) {
      await this.registrarFalha(nota, Status.ERRO_ENVIO, error.message);
      return false;
    }
    if (situacao.cStat !== CSTAT_NAO_CONSTA) {
      const status = this.statusDaConsulta(situacao.cStat) || Status.ERRO_ENVIO;
      await this.gravarSituacao(nota, pedido.tenant, status, situacao, [nota.xmlAssinado]);
      return false;
    }
    if (erro) {
      await this.gravarSituacao(nota, pedido.tenant, Status.REJEITADA, situacao, []);
      throw erro;
    }
    return true;
  }

  /** Atualiza a nota com a situação dela na SEFAZ. Resposta que não fala da nota não muda nada. */
  async consultar(nota: NotaFiscalEntity): Promise<NotaFiscalEntity> {
    const emitente = await this.emitenteService.findByIdAndTenant(nota.emitenteId, nota.tenantId);
    const tenant = await this.tenantService.findById(nota.tenantId);
    const situacao = await this.sefazService.consultarNota(emitente, nota.chaveAcesso);

    let status = this.statusDaConsulta(situacao.cStat);
    if (situacao.cStat === CSTAT_NAO_CONSTA && (await this.envioEncerradoSemResposta(nota))) {
      status = Status.REJEITADA;
    }
    // O cancelamento é definitivo: uma consulta defasada não o desfaz
    const desfazCancelamento = nota.status === Status.CANCELADA && status !== Status.CANCELADA;
    if (status && !desfazCancelamento) {
      await this.gravarSituacao(nota, tenant, status, situacao, [nota.xmlAssinado]);
    } else {
      this.logger.warn(`Consulta da nota ${nota.id} sem efeito: ${situacao.cStat} - ${situacao.xMotivo}`);
    }
    return this.recarregar(nota);
  }

  /** Uma nota em envio neste momento ainda não consta na SEFAZ, e não pode ser dada como rejeitada. */
  private async envioEncerradoSemResposta(nota: NotaFiscalEntity): Promise<boolean> {
    if (nota.status !== Status.PROCESSANDO) return nota.status === Status.ERRO_ENVIO;
    const [{ parada }] = await this.dataSource.query(
      `SELECT updated_at < LOCALTIMESTAMP - interval '${PRAZO_ENVIO}' AS parada FROM notas_fiscais WHERE id = $1`,
      [nota.id],
    );
    return parada;
  }

  private async gravarSituacao(
    nota: NotaFiscalEntity,
    tenant: TenantEntity,
    status: Status,
    { cStat, xMotivo, protocolo, cancelamento }: SefazSituacaoNota,
    xmls: string[],
  ): Promise<void> {
    const mudou = nota.status !== status;
    const temProtocolo = [Status.AUTORIZADA, Status.CANCELADA].includes(status) && protocolo;
    const dono = await this.gravar(nota, {
      status,
      cStat,
      xMotivo: xMotivo.substring(0, 255),
      ...(temProtocolo ? this.dadosDoProtocolo(nota, protocolo, xmls) : {}),
    });
    if (!dono) return;
    if (cancelamento) await this.registrarCancelamento(nota, cancelamento);
    if (mudou && status !== Status.ERRO_ENVIO) this.notificar(nota, tenant);
  }

  private dadosDoProtocolo(nota: NotaFiscalEntity, protocolo: Protocolo, xmls: string[]): Partial<NotaFiscalEntity> {
    const xmlAssinado = xmls.find((xml) => xml && protocoloConfere(xml, protocolo));
    if (!xmlAssinado) {
      this.logger.error(`Nota ${nota.id}: o XML guardado não é o que a SEFAZ autorizou; baixe-o no portal da SEFAZ`);
    }
    return {
      protocoloAutorizacao: protocolo.numero,
      dhAutorizacao: protocolo.dhRecbto ? new Date(protocolo.dhRecbto) : new Date(),
      ...(xmlAssinado ? { xmlAssinado, xmlProtocolado: montarNfeProc(xmlAssinado, protocolo) } : {}),
    };
  }

  /** Cancelamento feito cuja resposta se perdeu, ou feito por outro sistema. */
  private async registrarCancelamento(nota: NotaFiscalEntity, cancelamento: SefazSituacaoNota['cancelamento']) {
    const tipoEvento = TipoEventoFiscalEnum.CANCELAMENTO;
    if (await this.eventos.exists({ where: { notaFiscalId: nota.id, tipoEvento } })) return;
    await this.eventos.save(
      this.eventos.create({
        notaFiscalId: nota.id,
        tipoEvento,
        sequenciaEvento: 1,
        descricao: cancelamento.justificativa || 'Cancelamento',
        protocoloEvento: cancelamento.protocolo,
        cStat: nota.cStat,
        xMotivo: nota.xMotivo,
        xmlEvento: cancelamento.xml,
      }),
    );
  }

  private async registrarFalha(nota: NotaFiscalEntity, status: Status, mensagem: string): Promise<string> {
    await this.gravar(nota, { status, xMotivo: mensagem.substring(0, 255) });
    return mensagem;
  }

  /** Grava se esta chamada ainda for a dona da nota. */
  private async gravar(nota: NotaFiscalEntity, campos: Partial<NotaFiscalEntity>): Promise<boolean> {
    const { affected } = await this.notas.update(
      { id: nota.id, tentativasEnvio: nota.tentativasEnvio },
      campos as any,
    );
    if (affected) Object.assign(nota, campos, { updatedAt: new Date() });
    return affected > 0;
  }

  private recarregar(nota: NotaFiscalEntity): Promise<NotaFiscalEntity> {
    return this.notas.findOneBy({ id: nota.id });
  }

  private validar({ emitente, dto }: Pedido): void {
    validarNota(dto, emitente);
    this.xmlBuilder.calcularIbsCbs(emitente, dto);
  }

  private erroDeValidacao(pedido: Pedido): Error | undefined {
    try {
      this.validar(pedido);
      return undefined;
    } catch (erro) {
      return erro;
    }
  }

  private notificar(nota: NotaFiscalEntity, tenant: TenantEntity): void {
    if (!tenant?.webhookUrl) return;
    const evento =
      {
        [Status.AUTORIZADA]: WebhookEventoEnum.NFE_AUTORIZADA,
        [Status.CANCELADA]: WebhookEventoEnum.NFE_CANCELADA,
      }[nota.status as string] || WebhookEventoEnum.NFE_REJEITADA;

    this.webhookService
      .disparar(
        nota.tenantId,
        tenant.webhookUrl,
        evento,
        {
          id: nota.id,
          referenciaExterna: nota.referenciaExterna,
          chaveAcesso: nota.chaveAcesso,
          numero: nota.numero,
          serie: nota.serie,
          status: nota.status,
          cStat: nota.cStat,
          xMotivo: nota.xMotivo,
          protocolo: nota.protocoloAutorizacao,
          dhAutorizacao: nota.dhAutorizacao,
        },
        nota.id,
      )
      .catch((err) => this.logger.error(`Erro ao disparar webhook: ${err.message}`));
  }
}
