import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DeepPartial, QueryFailedError, Repository } from 'typeorm';
import { CertificadoService } from '../certificado/certificado.service';
import { EmitenteService } from '../emitente/emitente.service';
import { CancelarNfseDto } from './dto/cancelar-nfse.dto';
import { EmitirNfseDto } from './dto/emitir-nfse.dto';
import { MensagemNfse, NotaServicoEntity } from './entity/nota-servico.entity';
import { StatusNfseEnum } from './enum/status-nfse.enum';
import { DanfseService } from './service/danfse.service';
import { DpsXmlBuilderService } from './service/dps-xml-builder.service';
import { CredenciaisNfse, Inconclusivo, NfseClientService } from './service/nfse-client.service';
import { NfseSignerService } from './service/nfse-signer.service';
import { ambienteEfetivo } from './util/ambiente-nfse.util';
import { lerNfse, lerXml } from './util/nfse-retorno.util';
import { validarNfse } from './util/validar-nfse.util';

export interface NfseResposta {
  id: string;
  emitenteId: string;
  referenciaExterna: string;
  ambiente: '1' | '2';
  serie: number;
  /** Número da DPS. */
  numero: number;
  numeroNfse: string | null;
  chaveAcesso: string | null;
  /** O padrão nacional não tem código de verificação: a chave de acesso cumpre esse papel. */
  codigoVerificacao: null;
  status: StatusNfseEnum;
  mensagens: MensagemNfse[];
  dhAutorizacao: Date | null;
  dhCancelamento: Date | null;
  valorIss: number | null;
}

type Recuperacao =
  | { tipo: 'RECUPERADA'; xml: string }
  | { tipo: 'OUTRA_NOTA'; chaveAcesso: string }
  | { tipo: 'NAO_LOCALIZADA' }
  | Inconclusivo;

/** Maior que a soma dos tempos limite de uma emissão (5 pedidos de 45 s). */
const VALIDADE_TRAVA = `interval '5 minutes'`;
const { PROCESSANDO, AUTORIZADA, REJEITADA, ERRO_ENVIO, CANCELADA } = StatusNfseEnum;

/** Rejeição E0014: já existe NFS-e para esta DPS. Pode ser a nossa, de um envio cuja resposta se perdeu. */
const DPS_JA_UTILIZADA = 'E0014';
const MUNICIPIO_NAO_ATENDIDO = ['E0037', 'E0038', 'E0039'];

@Injectable()
export class NfseService {
  private readonly logger = new Logger(NfseService.name);

  constructor(
    @InjectRepository(NotaServicoEntity)
    private readonly notas: Repository<NotaServicoEntity>,
    private readonly emitenteService: EmitenteService,
    private readonly certificadoService: CertificadoService,
    private readonly builder: DpsXmlBuilderService,
    private readonly signer: NfseSignerService,
    private readonly client: NfseClientService,
    private readonly danfse: DanfseService,
  ) {}

  /**
   * Emite a NFS-e de uma referência do ERP. Repetir o pedido é sempre seguro: nota autorizada é
   * devolvida como está, e envio sem resposta é conferido no sistema nacional antes de repetir.
   */
  async emitir(tenantId: string, dto: EmitirNfseDto): Promise<NfseResposta> {
    const emitente = await this.emitenteService.findByIdAndTenant(dto.emitenteId, tenantId);
    const chaveUnica = { tenantId, emitenteId: emitente.id, referenciaExterna: dto.referenciaExterna };
    const existente = await this.notas.findOne({ where: chaveUnica });
    if (existente && [AUTORIZADA, CANCELADA].includes(existente.status)) return this.resposta(existente);

    const erros = validarNfse(dto, emitente.cnpj);
    if (erros.length) throw new BadRequestException(erros);

    const cred = await this.certificadoService.getCertificadoPem(emitente.id);
    const ambiente = ambienteEfetivo(emitente.ambienteSefaz);
    const dps = this.builder.montarDps(dto, emitente, ambiente);
    const assinada = this.signer.assinar(dps.xml, 'infDPS', cred.keyPem, cred.certPem);
    const envio: DeepPartial<NotaServicoEntity> = {
      ambiente,
      serie: dto.serie,
      numero: dto.numero,
      idDps: dps.idDps,
      payloadOriginal: { ...dto },
      xmlDps: assinada.xml,
    };

    const trava = randomUUID();
    let nota: NotaServicoEntity;
    if (!existente) {
      nota = await this.inserir({ ...chaveUnica, ...envio, resumosDps: [assinada.resumo] }, trava);
      if (!nota) {
        const vencedora = await this.notas.findOne({ where: chaveUnica });
        if (vencedora) return this.resposta(vencedora);
        throw this.numeroEmUso(dto);
      }
    } else {
      const aConferir = existente.status !== REJEITADA;
      // A rejeitada já troca de número aqui; a que ficou sem resposta mantém o Id que precisa ser consultado
      const mudancas = aConferir ? {} : { ...envio, resumosDps: [...existente.resumosDps, assinada.resumo] };
      if (!(await this.travar(existente, trava, { status: PROCESSANDO, mensagens: [], ...mudancas }, dto))) {
        return this.resposta(await this.recarregar(existente.id));
      }
      nota = await this.recarregar(existente.id);

      if (aConferir) {
        const situacao = await this.protegerTrava(nota, trava, () => this.recuperar(nota, cred));
        if (situacao.tipo !== 'NAO_LOCALIZADA') return this.concluirRecuperacao(nota, trava, situacao);
        if (nota.idDps !== dps.idDps) {
          await this.gravar(nota, trava, { status: ERRO_ENVIO });
          throw new BadRequestException(
            `A referência ${dto.referenciaExterna} teve um envio sem resposta com a DPS ${nota.serie}/${nota.numero}. ` +
              'Reenvie com a mesma série e o mesmo número, para não emitir em duplicidade.',
          );
        }
        // Grava antes de transmitir: se o processo cair, a próxima chamada sabe o que procurar
        const resumosDps = [...nota.resumosDps, assinada.resumo];
        const segue = await this.gravar(nota, trava, { ...envio, resumosDps, mensagens: [] }, false);
        if (!segue) return this.resposta(await this.recarregar(nota.id));
        Object.assign(nota, envio, { resumosDps });
      }
    }

    const resultado = await this.protegerTrava(nota, trava, () =>
      this.client.enviarDps(assinada.xml, ambiente, cred),
    );
    if (resultado.tipo === 'OK') return this.autorizar(nota, trava, resultado.xml, resultado.mensagens);
    if (resultado.tipo === 'INCONCLUSIVO') {
      return this.gravarEResponder(nota, trava, { status: ERRO_ENVIO, mensagens: resultado.mensagens });
    }
    if (resultado.mensagens.some((m) => m.codigo === DPS_JA_UTILIZADA)) {
      const situacao = await this.protegerTrava(nota, trava, () => this.recuperar(nota, cred));
      if (situacao.tipo !== 'NAO_LOCALIZADA') return this.concluirRecuperacao(nota, trava, situacao);
      return this.gravarEResponder(nota, trava, { status: ERRO_ENVIO, mensagens: resultado.mensagens });
    }
    return this.gravarEResponder(nota, trava, {
      status: REJEITADA,
      mensagens: this.orientar(resultado.mensagens, emitente.codigoMunicipioIbge),
    });
  }

  async buscarPorId(id: string, tenantId: string): Promise<NfseResposta> {
    return this.resposta(await this.obter(id, tenantId));
  }

  /** A referência é única por emitente; com vários emitentes, informe também o emitenteId. */
  async buscarPorReferencia(referenciaExterna: string, tenantId: string, emitenteId?: string) {
    const encontradas = await this.notas.find({
      where: { tenantId, referenciaExterna, ...(emitenteId ? { emitenteId } : {}) },
      take: 2,
    });
    if (!encontradas.length) throw new NotFoundException('NFS-e não encontrada para esta referência');
    if (encontradas.length > 1) {
      throw new BadRequestException('Mais de um emitente usa esta referência: informe ?emitenteId=');
    }
    return this.resposta(encontradas[0]);
  }

  /** Atualiza a situação pelo sistema nacional, sem nunca transmitir uma DPS. */
  async consultar(id: string, tenantId: string): Promise<NfseResposta> {
    const nota = await this.obter(id, tenantId);
    if ([REJEITADA, CANCELADA].includes(nota.status)) return this.resposta(nota);

    const cred = await this.certificadoService.getCertificadoPem(nota.emitenteId);
    const trava = randomUUID();
    if (nota.status === AUTORIZADA) {
      if (!(await this.travar(nota, trava))) return this.resposta(await this.recarregar(id));
      const evento = await this.protegerTrava(nota, trava, () =>
        this.client.consultarCancelamento(nota.chaveAcesso, nota.ambiente, cred),
      );
      if (evento.tipo === 'OK') return this.registrarCancelamento(nota, trava, evento.xml);
      return this.gravarEResponder(nota, trava, {}, evento.tipo === 'INCONCLUSIVO' ? evento.mensagens : []);
    }

    if (!(await this.travar(nota, trava, { status: PROCESSANDO }))) {
      return this.resposta(await this.recarregar(id));
    }
    const situacao = await this.protegerTrava(nota, trava, () => this.recuperar(nota, cred));
    if (situacao.tipo !== 'NAO_LOCALIZADA') return this.concluirRecuperacao(nota, trava, situacao);
    return this.gravarEResponder(nota, trava, {
      status: ERRO_ENVIO,
      mensagens: [
        {
          codigo: 'DPS_NAO_LOCALIZADA',
          descricao: 'O sistema nacional não recebeu esta DPS. Repita a emissão com a mesma referência, série e número.',
        },
      ],
    });
  }

  /** Cancelamento recusado ou sem resposta deixa a nota AUTORIZADA, com o motivo em `mensagens`. */
  async cancelar(id: string, tenantId: string, dto: CancelarNfseDto): Promise<NfseResposta> {
    const nota = await this.obter(id, tenantId);
    if (nota.status === CANCELADA) return this.resposta(nota);
    if (nota.status !== AUTORIZADA) {
      throw new BadRequestException(`Só é possível cancelar NFS-e autorizada. Situação atual: ${nota.status}`);
    }

    const emitente = await this.emitenteService.findByIdAndTenant(nota.emitenteId, tenantId);
    const cred = await this.certificadoService.getCertificadoPem(nota.emitenteId);
    const pedido = this.builder.montarPedidoCancelamento(nota.chaveAcesso, dto, emitente, nota.ambiente);
    const { xml } = this.signer.assinar(pedido, 'infPedReg', cred.keyPem, cred.certPem);

    const trava = randomUUID();
    if (!(await this.travar(nota, trava))) {
      const atual = await this.recarregar(id);
      return atual.status === CANCELADA
        ? this.resposta(atual)
        : this.resposta(atual, [
            { codigo: 'OPERACAO_EM_ANDAMENTO', descricao: 'Outra operação desta nota está em andamento. Consulte em instantes.' },
          ]);
    }

    const evento = await this.protegerTrava(nota, trava, async () => {
      const envio = await this.client.enviarEvento(nota.chaveAcesso, xml, nota.ambiente, cred);
      if (envio.tipo === 'OK') return envio;
      // A recusa pode ser justamente porque um pedido anterior, sem resposta, já cancelou a nota
      const registrado = await this.client.consultarCancelamento(nota.chaveAcesso, nota.ambiente, cred);
      return registrado.tipo === 'OK' ? registrado : envio;
    });
    if (evento.tipo === 'OK') return this.registrarCancelamento(nota, trava, evento.xml);
    return this.gravarEResponder(nota, trava, { mensagens: evento.mensagens });
  }

  /** XML da NFS-e ou, com tipo "cancelamento", o do evento registrado. */
  async obterXml(id: string, tenantId: string, tipo?: string): Promise<string> {
    const nota = await this.obter(id, tenantId);
    const xml = tipo === 'cancelamento' ? nota.xmlCancelamento : nota.xmlNfse;
    if (!xml) throw new NotFoundException('XML ainda não disponível: a operação não foi autorizada');
    return xml;
  }

  async obterDanfse(id: string, tenantId: string): Promise<Buffer> {
    const nota = await this.obter(id, tenantId);
    if (!nota.xmlNfse) throw new NotFoundException('DANFSe disponível só para NFS-e autorizada');
    return this.danfse.gerar(nota.xmlNfse, nota.status === CANCELADA);
  }

  /** Procura no sistema nacional a NFS-e desta DPS e confere se ela nasceu de um envio nosso. */
  private async recuperar(nota: NotaServicoEntity, cred: CredenciaisNfse): Promise<Recuperacao> {
    const consulta = await this.client.consultarDps(nota.idDps, nota.ambiente, cred);
    if (consulta.tipo !== 'LOCALIZADA') return consulta;
    const { chaveAcesso } = consulta;
    const nfse = await this.client.baixarNfse(chaveAcesso, nota.ambiente, cred);
    if (nfse.tipo !== 'OK') return nfse;
    return this.nasceuDaqui(nota, nfse.xml)
      ? { tipo: 'RECUPERADA', xml: nfse.xml }
      : { tipo: 'OUTRA_NOTA', chaveAcesso };
  }

  /** Outro sistema pode ter usado o mesmo número: sem esta conferência, a nota dele viraria a desta referência. */
  private nasceuDaqui(nota: NotaServicoEntity, xmlNfse: string): boolean {
    const { resumoDps, infNFSe } = lerNfse(xmlNfse);
    if (resumoDps) return nota.resumosDps.includes(resumoDps.replace(/\s/g, ''));
    const enviada = lerXml(nota.xmlDps)?.DPS?.infDPS;
    const autorizada = infNFSe.DPS?.infDPS;
    return (
      !!autorizada &&
      autorizada.dhEmi === enviada?.dhEmi &&
      autorizada.valores?.vServPrest?.vServ === enviada?.valores?.vServPrest?.vServ
    );
  }

  private concluirRecuperacao(
    nota: NotaServicoEntity,
    trava: string,
    situacao: Exclude<Recuperacao, { tipo: 'NAO_LOCALIZADA' }>,
  ): Promise<NfseResposta> {
    if (situacao.tipo === 'RECUPERADA') return this.autorizar(nota, trava, situacao.xml, []);
    if (situacao.tipo === 'INCONCLUSIVO') {
      return this.gravarEResponder(nota, trava, { status: ERRO_ENVIO, mensagens: situacao.mensagens });
    }
    return this.gravarEResponder(nota, trava, {
      status: REJEITADA,
      mensagens: [
        {
          codigo: 'DPS_DE_OUTRA_NOTA',
          descricao:
            `A DPS ${nota.serie}/${nota.numero} já gerou a NFS-e ${situacao.chaveAcesso}, com outro conteúdo. ` +
            'Emita novamente com outro número.',
        },
      ],
    });
  }

  private autorizar(nota: NotaServicoEntity, trava: string, xml: string, mensagens: MensagemNfse[]) {
    const { chaveAcesso, numeroNfse, dhAutorizacao, valorIss } = lerNfse(xml);
    return this.gravarEResponder(nota, trava, {
      status: AUTORIZADA,
      chaveAcesso,
      numeroNfse,
      dhAutorizacao,
      valorIss,
      xmlNfse: xml,
      mensagens,
    });
  }

  private registrarCancelamento(nota: NotaServicoEntity, trava: string, xml: string) {
    const infEvento = lerXml(xml)?.evento?.infEvento;
    const data = new Date(infEvento?.dhProc);
    return this.gravarEResponder(nota, trava, {
      status: CANCELADA,
      xmlCancelamento: xml,
      dhCancelamento: isNaN(data.getTime()) ? new Date() : data,
      mensagens: [],
    });
  }

  /** Explica as rejeições de município, que o usuário não tem como resolver no ERP. */
  private orientar(mensagens: MensagemNfse[], municipio: string): MensagemNfse[] {
    if (!mensagens.some((m) => MUNICIPIO_NAO_ATENDIDO.includes(m.codigo))) return mensagens;
    return [
      ...mensagens,
      {
        codigo: 'MUNICIPIO_NAO_ATENDIDO',
        descricao:
          `O município ${municipio} não usa o emissor nacional de NFS-e para este prestador. ` +
          'Emita pelo sistema da prefeitura.',
      },
    ];
  }

  // ---- Banco: cada passo é um comando isolado, sem transação aberta durante o HTTP ----

  /** Só uma das chamadas simultâneas consegue inserir. Undefined: a referência ou o número já existe. */
  private async inserir(dados: DeepPartial<NotaServicoEntity>, trava: string): Promise<NotaServicoEntity | undefined> {
    const { raw } = await this.notas
      .createQueryBuilder()
      .insert()
      .values({ ...dados, status: PROCESSANDO, trava, travaEm: () => 'now()' } as any)
      .orIgnore()
      .returning('id')
      .execute();
    return raw.length ? this.recarregar(raw[0].id) : undefined;
  }

  /** Toma a nota para esta chamada, se ela continua na situação lida e ninguém mais a está processando. */
  private async travar(
    nota: NotaServicoEntity,
    trava: string,
    mudancas: DeepPartial<NotaServicoEntity> = {},
    dto?: EmitirNfseDto,
  ): Promise<boolean> {
    try {
      const { affected } = await this.notas
        .createQueryBuilder()
        .update()
        .set({ ...mudancas, trava, travaEm: () => 'now()' } as any)
        .where('id = :id AND status = :status', { id: nota.id, status: nota.status })
        .andWhere(`(trava IS NULL OR trava_em < now() - ${VALIDADE_TRAVA})`)
        .execute();
      return affected === 1;
    } catch (erro) {
      if (dto && erro instanceof QueryFailedError && (erro as any).code === '23505') throw this.numeroEmUso(dto);
      throw erro;
    }
  }

  /** Grava só se a trava ainda é desta chamada. Devolve false se outra a assumiu. */
  private async gravar(
    nota: NotaServicoEntity,
    trava: string,
    mudancas: DeepPartial<NotaServicoEntity>,
    liberar = true,
  ): Promise<boolean> {
    const { affected } = await this.notas
      .createQueryBuilder()
      .update()
      .set({ ...mudancas, ...(liberar ? { trava: null, travaEm: null } : { travaEm: () => 'now()' }) } as any)
      .where('id = :id AND trava = :trava', { id: nota.id, trava })
      .execute();
    if (affected !== 1) this.logger.warn(`NFS-e ${nota.id}: outra chamada assumiu a nota, resultado descartado`);
    return affected === 1;
  }

  private async gravarEResponder(
    nota: NotaServicoEntity,
    trava: string,
    mudancas: DeepPartial<NotaServicoEntity>,
    mensagensExtras: MensagemNfse[] = [],
  ): Promise<NfseResposta> {
    await this.gravar(nota, trava, mudancas);
    return this.resposta(await this.recarregar(nota.id), mensagensExtras);
  }

  /** Erro inesperado no meio da operação não pode deixar a nota presa: vira ERRO_ENVIO, que manda consultar. */
  private async protegerTrava<T>(nota: NotaServicoEntity, trava: string, operacao: () => Promise<T>): Promise<T> {
    try {
      return await operacao();
    } catch (erro) {
      await this.gravar(nota, trava, nota.status === AUTORIZADA ? {} : { status: ERRO_ENVIO });
      throw erro;
    }
  }

  private recarregar(id: string): Promise<NotaServicoEntity> {
    return this.notas.findOneByOrFail({ id });
  }

  private async obter(id: string, tenantId: string): Promise<NotaServicoEntity> {
    const nota = await this.notas.findOne({ where: { id, tenantId } });
    if (!nota) throw new NotFoundException('NFS-e não encontrada');
    return nota;
  }

  private numeroEmUso({ serie, numero }: EmitirNfseDto): BadRequestException {
    return new BadRequestException(`A DPS ${serie}/${numero} já foi usada por outra referência deste emitente`);
  }

  private resposta(nota: NotaServicoEntity, mensagensExtras: MensagemNfse[] = []): NfseResposta {
    return {
      id: nota.id,
      emitenteId: nota.emitenteId,
      referenciaExterna: nota.referenciaExterna,
      ambiente: nota.ambiente,
      serie: nota.serie,
      numero: nota.numero,
      numeroNfse: nota.numeroNfse,
      chaveAcesso: nota.chaveAcesso,
      codigoVerificacao: null,
      status: nota.status,
      mensagens: [...nota.mensagens, ...mensagensExtras],
      dhAutorizacao: nota.dhAutorizacao,
      dhCancelamento: nota.dhCancelamento,
      valorIss: nota.valorIss,
    };
  }
}
