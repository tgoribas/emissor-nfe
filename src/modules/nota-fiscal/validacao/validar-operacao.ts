import { cnpjValido } from '../../../common/utils/cnpj.util';
import { cpfValido } from '../../../common/utils/cpf.util';
import { CODIGO_UF } from '../../../common/utils/uf.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { aliquotaInterestadual, ehVendaInterestadual, errosDifal, temDifal } from '../../tributacao/difal';
import { errosIcms } from '../../tributacao/icms';
import { EmitirNfeDto, ItemNfeDto } from '../dto/emitir-nfe.dto';
import { ehNfce, lerOperacao, Operacao } from './operacao';
import { errosPagamento, errosTroco } from './validar-pagamento';

/** 4 (entrega em domicílio) exige DANFE simplificado, que o emissor não gera na NF-e. */
const PRESENCAS = ['0', '1', '2', '3', '5', '9'];
/** Rejeição 717. O 5 (fora do estabelecimento) é aceito pela SEFAZ, mas exige cMunFGIBS. */
const PRESENCAS_NFCE = ['1', '4'];
const PRESENCAS_A_DISTANCIA = ['2', '3', '4', '9'];
const CFOP_VENDA_A_ORDEM = ['6118', '6119', '6122', '6123'];
const CST_COM_ALIQUOTA = ['00', '10', '20', '70', '90'];

/** Problemas de presença do comprador, intermediador, entrega, retirada, pagamento, CFOP, ICMS e DIFAL. */
export function errosOperacao(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'uf' | 'regimeTributario'>,
): string[] {
  const op = lerOperacao(dto, emitente);
  const erros = [...errosIntermediador(dto, op), ...errosLocais(dto, op)];

  dto.pagamentos?.forEach((pagamento) => erros.push(...errosPagamento(pagamento)));

  const regime = emitente.regimeTributario || '3';
  erros.push(...errosTroco(dto, regime));
  dto.itens.forEach((item, indice) => {
    const doItem = [
      ...errosCfop(item, op),
      ...errosIcms(item, regime),
      ...errosDifal(item, op, regime),
      ...errosIcmsDaOperacao(item, op, regime),
    ];
    erros.push(...doItem.map((erro) => `Item ${item.numeroItem || indice + 1}: ${erro}`));
  });
  return erros;
}

function errosIntermediador(dto: EmitirNfeDto, op: Operacao): string[] {
  const presencas = ehNfce(dto) ? PRESENCAS_NFCE : PRESENCAS;
  if (!presencas.includes(op.indPres)) {
    return [`presencaComprador ${op.indPres} não é aceita; use ${presencas.join(', ')}`];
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

function errosLocais(dto: EmitirNfeDto, op: Operacao): string[] {
  const erros: string[] = [];
  if (dto.entrega && op.tpNF !== '1') {
    erros.push('entrega só é aceita em nota de saída (tipoDocumento "1")');
  }
  if (dto.retirada && op.tpNF !== '0') {
    erros.push('retirada só é aceita em nota de entrada (tipoDocumento "0")');
  }
  return [...erros, ...errosLocal('entrega', dto), ...errosLocal('retirada', dto)];
}

function errosLocal(campo: 'entrega' | 'retirada', dto: EmitirNfeDto): string[] {
  const local = dto[campo];
  if (!local) return [];
  if (dto.destinatario?.uf === 'EX') return [`${campo} não é aceita com destinatário no exterior`];

  const erros: string[] = [];
  if (!CODIGO_UF[local.uf]) {
    erros.push(`${campo}.uf ${local.uf} inválida`);
  } else if (!local.codigoMunicipioIbge.startsWith(CODIGO_UF[local.uf])) {
    erros.push(`${campo}.codigoMunicipioIbge ${local.codigoMunicipioIbge} não é de ${local.uf}`);
  }
  if (local.nome && !local.cpfCnpj) {
    erros.push(`${campo}.cpfCnpj é obrigatório quando ${campo}.nome é enviado`);
  }
  if (local.cpfCnpj && !cpfValido(local.cpfCnpj) && !cnpjValido(local.cpfCnpj)) {
    erros.push(`${campo}.cpfCnpj inválido`);
  }
  return erros;
}

/** O primeiro dígito do CFOP acompanha o destino da operação (rejeições 731, 732 e 733). */
function errosCfop(item: ItemNfeDto, op: Operacao): string[] {
  const cfop = item.cfop.replace(/\D/g, '');
  const digitos = { '1': ['1', '5'], '2': ['2', '6'], '3': ['3', '7'] }[op.idDest];
  if (digitos.includes(cfop[0])) return [];
  const esperado = digitos[op.tpNF === '0' ? 0 : 1];
  return [`CFOP ${cfop} não combina com a operação entre ${op.ufOrigem} e ${op.ufDestino}; use ${esperado}.xxx`];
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
