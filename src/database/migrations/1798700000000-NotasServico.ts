import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tabela da NFS-e do padrão nacional. Só acrescenta: nenhuma tabela existente muda. */
export class NotasServico1798700000000 implements MigrationInterface {
  name = 'NotasServico1798700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."notas_servico_status_enum" AS ENUM('PROCESSANDO', 'AUTORIZADA', 'REJEITADA', 'ERRO_ENVIO', 'CANCELADA')`);
    await queryRunner.query(`CREATE TABLE "notas_servico" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tenant_id" uuid NOT NULL, "emitente_id" uuid NOT NULL, "referencia_externa" character varying(100) NOT NULL, "ambiente" character varying(1) NOT NULL, "serie" integer NOT NULL, "numero" bigint NOT NULL, "id_dps" character varying(45) NOT NULL, "status" "public"."notas_servico_status_enum" NOT NULL DEFAULT 'PROCESSANDO', "chave_acesso" character varying(50), "numero_nfse" character varying(13), "mensagens" jsonb NOT NULL DEFAULT '[]', "payload_original" jsonb NOT NULL, "xml_dps" text, "resumos_dps" jsonb NOT NULL DEFAULT '[]', "xml_nfse" text, "xml_cancelamento" text, "dh_autorizacao" TIMESTAMP WITH TIME ZONE, "dh_cancelamento" TIMESTAMP WITH TIME ZONE, "valor_iss" numeric(15,2), "trava" uuid, "trava_em" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1b5997609bc7feab7f878abd1f4" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "IDX_notas_servico_chave" ON "notas_servico" ("chave_acesso")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_notas_servico_dps" ON "notas_servico" ("emitente_id", "ambiente", "id_dps") WHERE "status" <> 'REJEITADA'`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_notas_servico_referencia" ON "notas_servico" ("tenant_id", "emitente_id", "referencia_externa")`);
    await queryRunner.query(`ALTER TABLE "notas_servico" ADD CONSTRAINT "FK_84f5f3df648cddf34b31f82f2c2" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "notas_servico" ADD CONSTRAINT "FK_89b7631115694db0480aca5c5e1" FOREIGN KEY ("emitente_id") REFERENCES "emitentes"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "notas_servico" DROP CONSTRAINT "FK_89b7631115694db0480aca5c5e1"`);
    await queryRunner.query(`ALTER TABLE "notas_servico" DROP CONSTRAINT "FK_84f5f3df648cddf34b31f82f2c2"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_notas_servico_referencia"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_notas_servico_dps"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_notas_servico_chave"`);
    await queryRunner.query(`DROP TABLE "notas_servico"`);
    await queryRunner.query(`DROP TYPE "public"."notas_servico_status_enum"`);
  }
}
