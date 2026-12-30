import { cnpjValido } from '../../../common/utils/cnpj.util';
import { PagamentoItemDto } from '../dto/emitir-nfe.dto';

const CARTAO = ['03', '04'];
/** Cartão de crédito, de débito e PIX dinâmico: a SEFAZ exige o grupo card (rejeição 391). */
const COM_GRUPO_CARD = [...CARTAO, '17'];

export const exigeGrupoCard = (formaPagamento: string) => COM_GRUPO_CARD.includes(formaPagamento);

export function errosPagamento(pagamento: PagamentoItemDto): string[] {
  const { formaPagamento, descricaoPagamento, tipoIntegracao, cnpjInstituicaoPagamento, bandeira, codigoAutorizacao } =
    pagamento;
  const erros: string[] = [];

  if (formaPagamento === '99' && !descricaoPagamento) {
    erros.push('descricaoPagamento é obrigatório para a formaPagamento 99');
  } else if (formaPagamento !== '99' && descricaoPagamento) {
    erros.push('descricaoPagamento só é aceito com a formaPagamento 99');
  }

  if (!exigeGrupoCard(formaPagamento)) {
    if (tipoIntegracao || cnpjInstituicaoPagamento || bandeira || codigoAutorizacao) {
      erros.push(
        'tipoIntegracao, cnpjInstituicaoPagamento, bandeira e codigoAutorizacao só são aceitos com formaPagamento 03, 04 ou 17',
      );
    }
    return erros;
  }
  // Rejeição 392
  if (tipoIntegracao === '1' && !(cnpjInstituicaoPagamento && codigoAutorizacao)) {
    erros.push('tipoIntegracao "1" exige cnpjInstituicaoPagamento e codigoAutorizacao');
  }
  if (cnpjInstituicaoPagamento && !cnpjValido(cnpjInstituicaoPagamento)) {
    erros.push('cnpjInstituicaoPagamento inválido');
  }
  if (bandeira && !CARTAO.includes(formaPagamento)) {
    erros.push('bandeira só é aceita com formaPagamento 03 ou 04');
  }
  return erros;
}
