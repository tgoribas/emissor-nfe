import { Module } from '@nestjs/common';
import { IbsCbsService } from './ibs-cbs.service';

@Module({ providers: [IbsCbsService], exports: [IbsCbsService] })
export class TributacaoModule {}
