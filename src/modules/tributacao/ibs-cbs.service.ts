import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { EmitirNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import { calcularIbsCbsItem, IbsCbsItem } from './ibs-cbs.calculator';

export interface ContextoIbsCbs {
  regimeTributario: string;
  /** Dia fiscal de dhEmi (AAAA-MM-DD). */
  dataEmissao: string;
}

@Injectable()
export class IbsCbsService {
  private readonly logger = new Logger(IbsCbsService.name);

  /** Uma posição por item da nota; `undefined` quando o item sai sem o grupo IBSCBS. */
  calcularNota(dto: EmitirNfeDto, ctx: ContextoIbsCbs): (IbsCbsItem | undefined)[] {
    const finalidade = dto.finalidadeEmissao || '1';

    if (ctx.regimeTributario !== '3') {
      if (dto.itens.some((i) => i.ibsCbsClassificacaoTributaria)) {
        this.logger.warn('IBS/CBS ignorado: Simples Nacional ainda não suportado (NT 2026.005)');
      }
      return dto.itens.map(() => undefined);
    }

    // Obrigatório por lei no Regime Normal. Complementar, ajuste e devolução podem sair sem o grupo.
    const obrigatorio = finalidade === '1';
    const erros: string[] = [];

    const itens = dto.itens.map((item, indice) => {
      const nItem = item.numeroItem || indice + 1;
      if (!item.ibsCbsClassificacaoTributaria) {
        if (obrigatorio) erros.push(`Item ${nItem}: ibsCbsClassificacaoTributaria (cClassTrib) é obrigatório`);
        else this.logger.warn(`Item ${nItem} sem cClassTrib: nota seguirá sem o grupo IBSCBS`);
        return undefined;
      }
      try {
        return calcularIbsCbsItem(item, ctx.dataEmissao, finalidade);
      } catch (e) {
        erros.push(`Item ${nItem}: ${e.message}`);
        return undefined;
      }
    });

    if (erros.length) throw new BadRequestException(erros);
    return itens;
  }
}
