import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SerieNumeracaoEntity } from './entity/serie-numeracao.entity';
import { SerieNumeracaoService } from './serie-numeracao.service';
import { SerieNumeracaoController } from './serie-numeracao.controller';
import { TenantModule } from '../tenant/tenant.module';
import { EmitenteModule } from '../emitente/emitente.module';
import { SefazModule } from '../sefaz/sefaz.module';
import { InutilizacaoService } from './inutilizacao.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SerieNumeracaoEntity]),
    TenantModule,
    EmitenteModule,
    SefazModule,
  ],
  controllers: [SerieNumeracaoController],
  providers: [SerieNumeracaoService, InutilizacaoService],
  exports: [SerieNumeracaoService],
})
export class SerieNumeracaoModule {}
