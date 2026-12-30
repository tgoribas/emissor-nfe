import { Transform } from 'class-transformer';
import { IsIn, IsString, Length } from 'class-validator';
import { normalizarTexto } from '../../../common/utils/texto-fiscal.util';

export class CancelarNfseDto {
  /** 1 = erro na emissão, 2 = serviço não prestado, 9 = outros. */
  @Transform(({ value }) => (typeof value === 'number' ? String(value) : value))
  @IsIn(['1', '2', '9'], { message: 'codigoMotivo deve ser 1 (erro na emissão), 2 (serviço não prestado) ou 9 (outros)' })
  codigoMotivo: '1' | '2' | '9';

  @Transform(({ value }) => (typeof value === 'string' ? normalizarTexto(value) : value))
  @IsString()
  @Length(15, 255, { message: 'justificativa deve ter de 15 a 255 caracteres' })
  justificativa: string;
}
