import { cnpjValido } from '../../../common/utils/cnpj.util';
import { cpfValido } from '../../../common/utils/cpf.util';
import { parseDataFiscal } from '../../../common/utils/data-fiscal.util';
import { CODIGO_UF } from '../../../common/utils/uf.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto, ItemNfeDto } from '../dto/emitir-nfe.dto';
import { valorNota } from './totais';

type Emitente = Pick<EmitenteEntity, 'cnpj' | 'uf' | 'regimeTributario'>;

const MINUTO_MS = 60 * 1000;
/** Rejeição 780. A UF pode fixar outro limite. */
const VALOR_MAXIMO = 200000;
/** Rejeição 750. A UF pode fixar um valor menor. */
const VALOR_SEM_DESTINATARIO = 10000;
/** Rejeições 857 (duplicata), 899 (sem pagamento) e 436 (outros). */
const PAGAMENTOS_RECUSADOS = ['14', '90', '99'];

const CFOP_COMUM = ['5101', '5102', '5103', '5104', '5115', '5910'];
const CFOP_ST_RETIDO = ['5405', '5656', '5667', '5910'];
/** CST ou CSOSN aceitos e os CFOP de cada um (rejeições 382, 383, 386, 725 e 766). */
const CFOP_POR_CST: Record<'normal' | 'simples', Record<string, string[]>> = {
  normal: {
    '00': CFOP_COMUM, '20': CFOP_COMUM, '40': CFOP_COMUM, '41': CFOP_COMUM, '90': CFOP_COMUM,
    '60': CFOP_ST_RETIDO,
  },
  simples: {
    '102': CFOP_COMUM, '103': CFOP_COMUM, '300': CFOP_COMUM, '400': CFOP_COMUM, '900': CFOP_COMUM,
    '500': CFOP_ST_RETIDO,
  },
};
/** Combinações que só algumas UF aceitam (observações das regras I08-150, N12-40 e N12a-40). */
const EXCECOES_UF: Record<string, string[]> = {
  RS: ['90/5949', '900/5949'],
  SP: ['40/5949', '900/5949'],
  CE: ['90/5405', '900/5405'],
};

/** Regras próprias da NFC-e (modelo 65), conforme a NT 2026.002 e o MOC 7.0. */
export function errosNfce(dto: EmitirNfeDto, emitente: Emitente): string[] {
  const erros = [
    ...errosCabecalho(dto),
    ...errosData(dto),
    ...errosDestinatario(dto, emitente),
    ...errosValores(dto, emitente),
  ];
  dto.itens.forEach((item, indice) => {
    erros.push(...errosItem(item, emitente).map((erro) => `Item ${item.numeroItem || indice + 1}: ${erro}`));
  });
  return erros;
}

function errosCabecalho(dto: EmitirNfeDto): string[] {
  const { transporte } = dto;
  const soSemFrete = !transporte || Object.entries(transporte).every(
    ([campo, valor]) => valor === undefined || (campo === 'modalidadeFrete' && valor === '9'),
  );
  const regras: [boolean, string][] = [
    [(dto.tipoDocumento || '1') !== '1', 'NFC-e só pode ser de saída (tipoDocumento "1")'], // 706
    [(dto.finalidadeEmissao || '1') !== '1', 'NFC-e só pode ter finalidadeEmissao "1"'], // 715
    [(dto.consumidorFinal || '1') !== '1', 'NFC-e só pode ser para consumidorFinal "1"'], // 716
    [(dto.tipoEmissao || '1') !== '1', 'NFC-e em contingência não é suportada (tipoEmissao "1")'],
    [!!dto.dataSaidaEntrada, 'NFC-e não aceita dataSaidaEntrada'], // 705
    [!!dto.chaveNotaReferenciada, 'NFC-e não aceita chaveNotaReferenciada'], // 708
    [!!dto.cobranca, 'NFC-e não aceita cobranca'], // 760
    [!soSemFrete, 'NFC-e não aceita transporte (sai com modalidadeFrete "9")'], // 753, 755 e 756
    [!!dto.entrega || !!dto.retirada, 'NFC-e não aceita entrega nem retirada; use o endereço do destinatario'], // 669 e 670
  ];
  return regras.filter(([falhou]) => falhou).map(([, erro]) => erro);
}

/** Rejeição 704: a NFC-e é autorizada na hora da venda, com tolerância de 5 minutos. */
function errosData(dto: EmitirNfeDto): string[] {
  if (!dto.dataEmissao) return [];
  const diferenca = Math.abs(Date.now() - parseDataFiscal(dto.dataEmissao).getTime());
  return diferenca <= 5 * MINUTO_MS
    ? []
    : ['dataEmissao da NFC-e deve ser a hora atual (tolerância de 5 minutos); não envie o campo para usar a do servidor'];
}

function errosDestinatario(dto: EmitirNfeDto, emitente: Emitente): string[] {
  const dest = dto.destinatario;
  const entregaEmDomicilio = dto.presencaComprador === '4';
  if (!dest) return entregaEmDomicilio ? ['presencaComprador 4 exige destinatario com nome e endereço'] : []; // 787

  const erros: string[] = [];
  if (!cpfValido(dest.cpfCnpj) && !cnpjValido(dest.cpfCnpj)) erros.push('destinatario.cpfCnpj inválido'); // 208 e 237
  if (dest.cpfCnpj.replace(/\W/g, '').toUpperCase() === emitente.cnpj.replace(/\W/g, '').toUpperCase()) {
    erros.push('destinatario.cpfCnpj não pode ser o do emitente'); // 220
  }
  if ((dest.indicadorIeDest || '9') !== '9') erros.push('NFC-e só aceita destinatario.indicadorIeDest "9"');

  const endereco = [dest.logradouro, dest.numero, dest.bairro, dest.codigoMunicipioIbge, dest.uf, dest.cep];
  const completo = endereco.every(Boolean);
  if (endereco.some(Boolean) && !completo) {
    erros.push('envie o endereço do destinatario completo (logradouro, numero, bairro, codigoMunicipioIbge, uf e cep) ou não envie');
  }
  if (completo && !dest.codigoMunicipioIbge.startsWith(CODIGO_UF[dest.uf] ?? '-')) {
    erros.push(`destinatario.codigoMunicipioIbge ${dest.codigoMunicipioIbge} não é de ${dest.uf}`);
  }
  if (entregaEmDomicilio && !(completo && dest.nome)) {
    erros.push('presencaComprador 4 exige destinatario com nome e endereço'); // 788
  }
  return erros;
}

function errosValores(dto: EmitirNfeDto, emitente: Emitente): string[] {
  const erros: string[] = [];
  const vNF = valorNota(dto, emitente.regimeTributario);
  if (vNF > VALOR_MAXIMO) erros.push(`NFC-e não pode passar de R$ ${VALOR_MAXIMO.toFixed(2)}`);
  if (vNF > VALOR_SEM_DESTINATARIO && !dto.destinatario) {
    erros.push(`NFC-e acima de R$ ${VALOR_SEM_DESTINATARIO.toFixed(2)} exige destinatario`);
  }

  const recusado = dto.pagamentos?.find((p) => PAGAMENTOS_RECUSADOS.includes(p.formaPagamento));
  if (recusado) erros.push(`formaPagamento ${recusado.formaPagamento} não é aceita na NFC-e`);

  if (dto.pagamentos?.length) {
    const falta = vNF - dto.pagamentos.reduce((soma, p) => soma + Number(p.valorPagamento), 0);
    if (falta > 0.005) erros.push(`a soma dos pagamentos é menor que o total da nota (${vNF.toFixed(2)})`); // 865
    if (falta < -0.005 && dto.valorTroco === undefined) {
      erros.push(`a soma dos pagamentos passa do total da nota (${vNF.toFixed(2)}); envie valorTroco`); // 866
    }
  }
  return erros;
}

function errosItem(item: ItemNfeDto, emitente: Emitente): string[] {
  const erros: string[] = [];
  const simples = ['1', '2'].includes(emitente.regimeTributario);
  const cst = item.icmsCst || (simples ? '102' : '00');
  const cfop = item.cfop.replace(/\D/g, '');
  const cfops = CFOP_POR_CST[simples ? 'simples' : 'normal'];

  if (!cfops[cst]) {
    erros.push(`icmsCst ${cst} não é aceito na NFC-e; use ${Object.keys(cfops).sort().join(', ')}`);
  } else if (!cfops[cst].includes(cfop) && !EXCECOES_UF[emitente.uf]?.includes(`${cst}/${cfop}`)) {
    erros.push(`CFOP ${cfop} não é aceito na NFC-e com icmsCst ${cst}; use ${cfops[cst].join(', ')}`);
  }
  if (cst === '90' && item.icmsStValor !== undefined) erros.push('NFC-e não aceita ICMS-ST no icmsCst 90'); // 381
  if (item.ipiCst || item.ipiValor) erros.push('NFC-e não aceita IPI'); // 742
  return erros;
}
