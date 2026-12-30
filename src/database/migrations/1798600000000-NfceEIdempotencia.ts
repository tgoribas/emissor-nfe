import { MigrationInterface, QueryRunner } from 'typeorm';

/** Só acrescenta: colunas opcionais ou com valor padrão e um índice não único. */
export class NfceEIdempotencia1798600000000 implements MigrationInterface {
  name = 'NfceEIdempotencia1798600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "emitentes" ADD COLUMN IF NOT EXISTS "csc_id" character varying(6)`);
    await queryRunner.query(`ALTER TABLE "emitentes" ADD COLUMN IF NOT EXISTS "csc_token_criptografado" text`);
    await queryRunner.query(
      `ALTER TABLE "notas_fiscais" ADD COLUMN IF NOT EXISTS "tentativas_envio" integer NOT NULL DEFAULT 0`,
    );
    // Não é único de propósito: há referências repetidas em dados antigos
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_notas_fiscais_referencia" ON "notas_fiscais" ("tenant_id", "referencia_externa")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_notas_fiscais_referencia"`);
    await queryRunner.query(`ALTER TABLE "notas_fiscais" DROP COLUMN IF EXISTS "tentativas_envio"`);
    await queryRunner.query(`ALTER TABLE "emitentes" DROP COLUMN IF EXISTS "csc_token_criptografado"`);
    await queryRunner.query(`ALTER TABLE "emitentes" DROP COLUMN IF EXISTS "csc_id"`);
  }
}
