import { BadRequestException } from '@nestjs/common';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';
import { errosFinalidade } from './validar-finalidade';
import { errosOperacao } from './validar-operacao';
import { errosTexto } from './validar-texto';

/** Lança BadRequestException com todos os problemas da nota, antes de consumir numeração. */
export function validarNota(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'cnpj' | 'codigoMunicipioIbge' | 'uf' | 'regimeTributario'>,
): void {
  const erros = [
    ...errosFinalidade(dto, emitente),
    ...errosOperacao(dto, emitente),
    ...errosTexto(dto, emitente),
  ];
  if (erros.length) throw new BadRequestException(erros);
}
