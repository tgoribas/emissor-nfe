import { Body, Controller, Get, HttpStatus, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { CancelarNfseDto } from './dto/cancelar-nfse.dto';
import { EmitirNfseDto } from './dto/emitir-nfse.dto';
import { NfseService } from './nfse.service';

@Controller('nfse')
@UseGuards(ApiKeyGuard)
export class NfseController {
  constructor(private readonly nfseService: NfseService) {}

  @Post('emitir')
  async emitir(@TenantId() tenantId: string, @Body() dto: EmitirNfseDto) {
    return this.nfseService.emitir(tenantId, dto);
  }

  @Get('referencia/:referencia')
  async buscarPorReferencia(
    @Param('referencia') referencia: string,
    @TenantId() tenantId: string,
    @Query('emitenteId', new ParseUUIDPipe({ optional: true })) emitenteId?: string,
  ) {
    return this.nfseService.buscarPorReferencia(referencia, tenantId, emitenteId);
  }

  @Post(':id/consultar')
  async consultar(@Param('id', ParseUUIDPipe) id: string, @TenantId() tenantId: string) {
    return this.nfseService.consultar(id, tenantId);
  }

  @Post(':id/cancelar')
  async cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @Body() dto: CancelarNfseDto,
  ) {
    return this.nfseService.cancelar(id, tenantId, dto);
  }

  @Get(':id/xml')
  async baixarXml(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @Res() res: Response,
    @Query('tipo') tipo?: string,
  ) {
    const xml = await this.nfseService.obterXml(id, tenantId, tipo);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nfse_${id}.xml"`);
    return res.status(HttpStatus.OK).send(xml);
  }

  @Get(':id/danfse')
  async baixarDanfse(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @Res() res: Response,
  ) {
    const pdf = await this.nfseService.obterDanfse(id, tenantId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="danfse_${id}.pdf"`);
    return res.status(HttpStatus.OK).send(pdf);
  }

  @Get(':id')
  async buscarPorId(@Param('id', ParseUUIDPipe) id: string, @TenantId() tenantId: string) {
    return this.nfseService.buscarPorId(id, tenantId);
  }
}
