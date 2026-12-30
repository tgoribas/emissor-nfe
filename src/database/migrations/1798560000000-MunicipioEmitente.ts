import { MigrationInterface, QueryRunner } from 'typeorm';

export class MunicipioEmitente1798560000000 implements MigrationInterface {
  name = 'MunicipioEmitente1798560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "emitentes" ADD COLUMN IF NOT EXISTS "municipio" character varying(60)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "emitentes" DROP COLUMN IF EXISTS "municipio"`);
  }
}
