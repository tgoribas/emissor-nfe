import { cnpjValido } from '../../../common/utils/cnpj.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { aliquotaInterestadual, ehVendaInterestadual, errosDifal, temDifal } from '../../tributacao/difal';
import { errosIcms } from '../../tributacao/icms';
import { EmitirNfeDto, ItemNfeDto } from '../dto/emitir-nfe.dto';
import { lerOperacao, Operacao } from './operacao';

/** 4 (entrega em domicílio) exige DANFE simplificado, que o emissor não gera. */
const PRESENCAS = ['0', '1', '2', '3', '5', '9'];
const PRESENCAS_A_DISTANCIA = ['2', '3', '9'];
const CFOP_VENDA_A_ORDEM = ['6118', '6119', '6122', '6123'];
const CST_COM_ALIQUOTA = ['00', '10', '20', '70', '90'];

/** Problemas de presença do comprador, intermediador, pagamento, ICMS e DIFAL. */
export function errosOperacao(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'uf' | 'regimeTributario'>,
): string[] {
  const op = lerOperacao(dto, emitente);
  const erros = [...errosIntermediador(dto, op)];

  dto.pagamentos?.forEach((p) => {
    if (p.formaPagamento === '99' && !p.descricaoPagamento) {
      erros.push('descricaoPagamento é obrigatório para a formaPagamento 99');
    } else if (p.formaPagamento !== '99' && p.descricaoPagamento) {
      erros.push('descricaoPagamento só é aceito com a formaPagamento 99');
    }
  });

  const regime = emitente.regimeTributario || '3';
  dto.itens.forEach((item, indice) => {
    const doItem = [
      ...errosIcms(item, regime),
      ...errosDifal(item, op, regime),
      ...errosIcmsDaOperacao(item, op, regime),
    ];
    erros.push(...doItem.map((erro) => `Item ${item.numeroItem || indice + 1}: ${erro}`));
  });
  return erros;
}

function errosIntermediador(dto: EmitirNfeDto, op: Operacao): string[] {
  if (!PRESENCAS.includes(op.indPres)) {
    return [`presencaComprador ${op.indPres} não é aceita; use ${PRESENCAS.join(', ')}`];
  }
  const erros: string[] = [];
  const indicador = dto.indicadorIntermediador;
  const vendaADistancia = PRESENCAS_A_DISTANCIA.includes(op.indPres) && op.tpNF === '1' && op.finNFe === '1';

  if (!indicador && vendaADistancia) {
    erros.push('envie indicadorIntermediador: "0" para site próprio ou sem intermediador, "1" para marketplace');
  }
  if (indicador && ['0', '5'].includes(op.indPres)) {
    erros.push(`indicadorIntermediador não é aceito com presencaComprador ${op.indPres}`);
  }
  if (indicador === '1' && !dto.intermediador) {
    erros.push('envie intermediador (cnpj e identificador) quando indicadorIntermediador for "1"');
  }
  if (indicador !== '1' && dto.intermediador) {
    erros.push('intermediador só é aceito quando indicadorIntermediador for "1"');
  }
  if (dto.intermediador && !cnpjValido(dto.intermediador.cnpj)) {
    erros.push('intermediador.cnpj inválido');
  }
  return erros;
}

/** Regras de ICMS que dependem do destinatário e da UF. */
function errosIcmsDaOperacao(item: ItemNfeDto, op: Operacao, regime: string): string[] {
  if (['1', '2'].includes(regime) || op.tpNF !== '1') return [];
  const erros: string[] = [];
  const cst = item.icmsCst || '00';
  const naoContribuinte = op.indIEDest === '9';

  // Rejeição 508
  if (naoContribuinte && (['30', '70', '90'].includes(cst) || (cst === '10' && op.idDest !== '1'))) {
    erros.push(`icmsCst ${cst} não é aceito em venda a não contribuinte (indicadorIeDest 9)`);
  }
  // Rejeições 663 e 693
  const cfop = item.cfop.replace(/\D/g, '');
  if (
    op.idDest === '2' &&
    op.finNFe === '1' &&
    CST_COM_ALIQUOTA.includes(cst) &&
    ehVendaInterestadual(cfop) &&
    !CFOP_VENDA_A_ORDEM.includes(cfop)
  ) {
    const maxima = aliquotaInterestadual(op.ufOrigem, op.ufDestino, item.origem);
    if (Number(item.icmsAliquota) > maxima) {
      erros.push(`icmsAliquota ${item.icmsAliquota}% acima da interestadual (máximo ${maxima}%)`);
    }
  }
  // Rejeição 876
  if (Number(item.fcpPercentual) > 0 && temDifal(item)) {
    erros.push('em venda com DIFAL, envie o FCP em fcpValorUfDestino, não em fcpValor');
  }
  return erros;
}
