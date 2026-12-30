import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { TenantEntity } from '../../tenant/entity/tenant.entity';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { StatusNfseEnum } from '../enum/status-nfse.enum';

export interface MensagemNfse {
  codigo: string;
  descricao: string;
}

const numerico = {
  to: (valor: number | null) => valor,
  from: (valor: string | null) => (valor === null ? null : Number(valor)),
};

/** NFS-e do padrão nacional. A referência do ERP identifica a nota dentro do emitente. */
@Entity({ name: 'notas_servico' })
@Index('UQ_notas_servico_referencia', ['tenantId', 'emitenteId', 'referenciaExterna'], { unique: true })
// Uma DPS rejeitada não consome o número: só as demais situações o reservam
@Index('UQ_notas_servico_dps', ['emitenteId', 'ambiente', 'idDps'], {
  unique: true,
  where: `"status" <> 'REJEITADA'`,
})
@Index('IDX_notas_servico_chave', ['chaveAcesso'])
export class NotaServicoEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'tenant_id' })
  tenantId: string;

  @ManyToOne(() => TenantEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: TenantEntity;

  @Column({ type: 'uuid', name: 'emitente_id' })
  emitenteId: string;

  @ManyToOne(() => EmitenteEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'emitente_id' })
  emitente: EmitenteEntity;

  @Column({ type: 'varchar', length: 100, name: 'referencia_externa' })
  referenciaExterna: string;

  /** 1 = produção, 2 = produção restrita (homologação). */
  @Column({ type: 'varchar', length: 1 })
  ambiente: '1' | '2';

  @Column({ type: 'int' })
  serie: number;

  /** Número da DPS, definido pelo ERP (até 15 dígitos). */
  @Column({ type: 'bigint', transformer: numerico })
  numero: number;

  @Column({ type: 'varchar', length: 45, name: 'id_dps' })
  idDps: string;

  @Column({
    type: 'enum',
    enum: StatusNfseEnum,
    default: StatusNfseEnum.PROCESSANDO,
  })
  status: StatusNfseEnum;

  @Column({ type: 'varchar', length: 50, nullable: true, name: 'chave_acesso' })
  chaveAcesso: string | null;

  @Column({ type: 'varchar', length: 13, nullable: true, name: 'numero_nfse' })
  numeroNfse: string | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  mensagens: MensagemNfse[];

  @Column({ type: 'jsonb', name: 'payload_original' })
  payloadOriginal: Record<string, any>;

  @Column({ type: 'text', nullable: true, name: 'xml_dps' })
  xmlDps: string | null;

  /** Resumo (DigestValue) de cada DPS transmitida: prova que a NFS-e recuperada nasceu desta linha. */
  @Column({ type: 'jsonb', default: () => `'[]'`, name: 'resumos_dps' })
  resumosDps: string[];

  @Column({ type: 'text', nullable: true, name: 'xml_nfse' })
  xmlNfse: string | null;

  @Column({ type: 'text', nullable: true, name: 'xml_cancelamento' })
  xmlCancelamento: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'dh_autorizacao' })
  dhAutorizacao: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'dh_cancelamento' })
  dhCancelamento: Date | null;

  @Column({ type: 'numeric', precision: 15, scale: 2, nullable: true, name: 'valor_iss', transformer: numerico })
  valorIss: number | null;

  /** Quem está transmitindo a nota agora. Vence sozinha se o processo cair. */
  @Column({ type: 'uuid', nullable: true })
  trava: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'trava_em' })
  travaEm: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
