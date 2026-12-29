import { BadRequestException } from '@nestjs/common';
import { ChaveAcesso, lerChaveAcesso } from '../../../common/utils/chave-acesso.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';

/** Devolução de vasilhame: a SEFAZ dispensa a nota de origem (regra VC01-50). */
const CFOP_SEM_ORIGEM = ['5921', '6921'];

/**
 * Confere os dados que dependem da finalidade: nota de origem, pagamento, CFOP e quantidade.
 * Lança BadRequestException com todos os problemas, antes de consumir numeração.
 */
export function validarFinalidade(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'cnpj' | 'codigoMunicipioIbge'>,
): void {
  const finalidade = dto.finalidadeEmissao || '1';
  const complementar = finalidade === '2';
  const devolucao = finalidade === '4';
  const erros: string[] = [];

  const ler = (chave: string, prefixo = ''): ChaveAcesso | undefined => {
    try {
      return lerChaveAcesso(chave);
    } catch (e) {
      erros.push(`${prefixo}${e.message}`);
      return undefined;
    }
  };

  const origem = dto.chaveNotaReferenciada ? ler(dto.chaveNotaReferenciada) : undefined;

  if (complementar && !dto.chaveNotaReferenciada) {
    erros.push('Nota complementar exige chaveNotaReferenciada (chave da nota de origem)');
  }
  if (complementar && origem) {
    const cnpj = emitente.cnpj.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    if (origem.emitente !== cnpj || origem.uf !== emitente.codigoMunicipioIbge.slice(0, 2)) {
      erros.push('Nota complementar deve referenciar uma nota do mesmo emitente e da mesma UF');
    }
  }
  if (['3', '4'].includes(finalidade) && dto.pagamentos?.some((p) => p.formaPagamento !== '90')) {
    erros.push('Em ajuste e devolução, não envie pagamentos: a nota sai como "90 - Sem pagamento"');
  }

  dto.itens.forEach((item, indice) => {
    const prefixo = `Item ${item.numeroItem || indice + 1}: `;
    const cfop = item.cfop.replace(/\D/g, '');

    if (!complementar && !(item.quantidadeComercial > 0)) {
      erros.push(`${prefixo}quantidadeComercial deve ser maior que zero`);
    }
    if (item.numeroItemReferenciado && !item.chaveNotaReferenciada) {
      erros.push(`${prefixo}numeroItemReferenciado exige chaveNotaReferenciada no mesmo item`);
    }
    if (item.chaveNotaReferenciada) {
      if (!devolucao) {
        erros.push(`${prefixo}chaveNotaReferenciada no item só é aceita em devolução; envie na nota`);
      } else if (dto.chaveNotaReferenciada) {
        erros.push(`${prefixo}envie chaveNotaReferenciada na nota ou no item, não nos dois`);
      } else {
        ler(item.chaveNotaReferenciada, prefixo);
      }
    } else if (devolucao && !dto.chaveNotaReferenciada && !CFOP_SEM_ORIGEM.includes(cfop)) {
      erros.push(`${prefixo}informe chaveNotaReferenciada (chave da nota devolvida)`);
    }
    const temPercentual = item.percentualDevolvido !== undefined;
    const temIpiDevolvido = item.ipiDevolvidoValor !== undefined;
    if ((temPercentual || temIpiDevolvido) && !devolucao) {
      erros.push(`${prefixo}percentualDevolvido e ipiDevolvidoValor só são aceitos em devolução`);
    } else if (temPercentual !== temIpiDevolvido) {
      erros.push(`${prefixo}envie percentualDevolvido e ipiDevolvidoValor juntos`);
    }
    if (devolucao) {
      const tipoEsperado = /^[123]/.test(cfop) ? '0' : '1';
      if ((dto.tipoDocumento || '1') !== tipoEsperado) {
        erros.push(`${prefixo}CFOP ${cfop} exige tipoDocumento "${tipoEsperado}"`);
      }
    }
  });

  if (erros.length) throw new BadRequestException(erros);
}
