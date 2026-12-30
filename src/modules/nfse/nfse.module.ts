import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CertificadoModule } from '../certificado/certificado.module';
import { EmitenteModule } from '../emitente/emitente.module';
import { TenantModule } from '../tenant/tenant.module';
import { NotaServicoEntity } from './entity/nota-servico.entity';
import { NfseController } from './nfse.controller';
import { NfseService } from './nfse.service';
import { DanfseService } from './service/danfse.service';
import { DpsXmlBuilderService } from './service/dps-xml-builder.service';
import { NfseClientService } from './service/nfse-client.service';
import { NfseSignerService } from './service/nfse-signer.service';

@Module({
  imports: [TypeOrmModule.forFeature([NotaServicoEntity]), EmitenteModule, CertificadoModule, TenantModule],
  controllers: [NfseController],
  providers: [NfseService, DpsXmlBuilderService, NfseSignerService, NfseClientService, DanfseService],
  exports: [NfseService],
})
export class NfseModule {}
