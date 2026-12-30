import { IsIn, IsInt, IsString, Length, Max, Min } from 'class-validator';

const NUMERO_MAXIMO = 999999999;

export class InutilizarNumeracaoDto {
  @IsInt()
  @Min(0)
  @Max(999)
  serie: number;

  @IsIn(['55', '65'])
  modelo: string;

  @IsInt()
  @Min(1)
  @Max(NUMERO_MAXIMO)
  numeroInicial: number;

  @IsInt()
  @Min(1)
  @Max(NUMERO_MAXIMO)
  numeroFinal: number;

  @IsString()
  @Length(15, 255)
  justificativa: string;
}
