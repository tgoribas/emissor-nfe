import { BadRequestException } from '@nestjs/common';
import { parseDataFiscal } from '../../../common/utils/data-fiscal.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';
import { errosFinalidade } from './validar-finalidade';
import { ehNfce } from './operacao';
import { errosNfce } from './validar-nfce';
import { errosOperacao } from './validar-operacao';
import { errosTexto } from './validar-texto';

/** Lança BadRequestException com todos os problemas da nota, antes de consumir numeração. */
export function validarNota(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'cnpj' | 'codigoMunicipioIbge' | 'uf' | 'regimeTributario'>,
): void {
  if (!ehNfce(dto) && !dto.destinatario) {
    throw new BadRequestException(['destinatario é obrigatório na NF-e (modelo 55)']);
  }
  if (dto.dataEmissao && Number.isNaN(parseDataFiscal(dto.dataEmissao).getTime())) {
    throw new BadRequestException([`dataEmissao ${dto.dataEmissao} inválida`]);
  }
  const erros = [
    ...(ehNfce(dto) ? errosNfce(dto, emitente) : []),
    ...errosFinalidade(dto, emitente),
    ...errosOperacao(dto, emitente),
    ...errosTexto(dto, emitente),
  ];
  if (erros.length) throw new BadRequestException(erros);
}
