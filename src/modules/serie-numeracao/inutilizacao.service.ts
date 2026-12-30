import { BadRequestException, Injectable } from '@nestjs/common';
import { caracteresInvalidos } from '../../common/utils/texto-fiscal.util';
import { EmitenteEntity } from '../emitente/entity/emitente.entity';
import { SefazInutilizacaoResult, SefazService } from '../sefaz/sefaz.service';
import { InutilizarNumeracaoDto } from './dto/inutilizar-numeracao.dto';

/** Rejeição 201 */
const FAIXA_MAXIMA = 10000;

@Injectable()
export class InutilizacaoService {
  constructor(private readonly sefazService: SefazService) {}

  /** Informa à SEFAZ que a faixa não será usada. A resposta traz o ProcInutNFe, que o emitente deve guardar. */
  async inutilizar(emitente: EmitenteEntity, dto: InutilizarNumeracaoDto): Promise<SefazInutilizacaoResult> {
    const erros = this.errosFaixa(dto);
    if (erros.length) throw new BadRequestException(erros);

    const resultado = await this.sefazService.inutilizar(emitente, dto);
    if (!resultado.sucesso) {
      throw new BadRequestException(
        `SEFAZ rejeitou a inutilização (#${resultado.cStat}): ${resultado.xMotivo}`,
      );
    }
    return resultado;
  }

  private errosFaixa({ numeroInicial, numeroFinal, justificativa }: InutilizarNumeracaoDto): string[] {
    const erros: string[] = [];
    if (numeroInicial > numeroFinal) erros.push('numeroInicial não pode ser maior que numeroFinal'); // 224
    if (numeroFinal - numeroInicial >= FAIXA_MAXIMA) {
      erros.push(`a faixa pode ter no máximo ${FAIXA_MAXIMA} números`);
    }
    const invalidos = caracteresInvalidos(justificativa);
    if (invalidos.length) {
      erros.push(`justificativa tem caracteres que a SEFAZ não aceita: ${invalidos.join(' ')}`);
    }
    return erros;
  }
}
