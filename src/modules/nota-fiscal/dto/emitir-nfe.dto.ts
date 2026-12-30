import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TipoEmissaoNfeEnum } from '../enum/tipo-emissao-nfe.enum';

export class DestinatarioDto {
  @IsString()
  @IsNotEmpty()
  cpfCnpj: string;

  @IsString()
  @IsNotEmpty()
  nome: string;

  @IsString()
  @IsOptional()
  inscricaoEstadual?: string;

  @IsString()
  @IsOptional()
  indicadorIeDest?: string; // 1 = Contribuinte, 2 = Isento, 9 = Nao Contribuinte

  @IsString()
  @IsNotEmpty()
  logradouro: string;

  @IsString()
  @IsNotEmpty()
  numero: string;

  @IsString()
  @IsOptional()
  complemento?: string;

  @IsString()
  @IsNotEmpty()
  bairro: string;

  @IsString()
  @IsNotEmpty()
  codigoMunicipioIbge: string;

  @IsString()
  @IsOptional()
  municipio?: string;

  @IsString()
  @IsNotEmpty()
  uf: string;

  @IsString()
  @IsNotEmpty()
  cep: string;

  @IsString()
  @IsOptional()
  telefone?: string;

  @IsString()
  @IsOptional()
  email?: string;
}

/** Na NFC-e, o documento basta. O endereço é opcional, mas vai completo ou não vai. */
export class DestinatarioNfceDto {
  @IsString()
  @IsNotEmpty()
  cpfCnpj: string;

  @IsString()
  @Length(2, 60)
  @IsOptional()
  nome?: string;

  @IsString()
  @IsOptional()
  indicadorIeDest?: string; // só 9: a NFC-e é para não contribuinte

  @IsString()
  @Length(2, 60)
  @IsOptional()
  logradouro?: string;

  @IsString()
  @Length(1, 60)
  @IsOptional()
  numero?: string;

  @IsString()
  @Length(1, 60)
  @IsOptional()
  complemento?: string;

  @IsString()
  @Length(2, 60)
  @IsOptional()
  bairro?: string;

  @Matches(/^\d{7}$/, { message: 'codigoMunicipioIbge deve ter 7 dígitos' })
  @IsOptional()
  codigoMunicipioIbge?: string;

  @IsString()
  @Length(2, 60)
  @IsOptional()
  municipio?: string;

  @IsString()
  @Length(2, 2)
  @IsOptional()
  uf?: string;

  @Matches(/^\d{5}-?\d{3}$/, { message: 'cep deve ter 8 dígitos' })
  @IsOptional()
  cep?: string;

  @Matches(/^(\D*\d){6,14}\D*$/, { message: 'telefone deve ter de 6 a 14 dígitos' })
  @IsOptional()
  telefone?: string;

  @IsString()
  @Length(1, 60)
  @IsOptional()
  email?: string;
}

/** Local de entrega ou de retirada, quando é diferente do endereço do destinatário. */
export class LocalDto {
  @IsString()
  @IsOptional()
  cpfCnpj?: string; // de quem recebe ou entrega; sem ele, a nota usa o do destinatário

  @IsString()
  @Length(2, 60)
  @IsOptional()
  nome?: string; // de quem recebe ou entrega, se não for o destinatário

  @IsString()
  @Length(2, 60)
  logradouro: string;

  @IsString()
  @Length(1, 60)
  numero: string;

  @IsString()
  @Length(1, 60)
  @IsOptional()
  complemento?: string;

  @IsString()
  @Length(2, 60)
  bairro: string;

  @Matches(/^\d{7}$/, { message: 'codigoMunicipioIbge deve ter 7 dígitos' })
  codigoMunicipioIbge: string;

  @IsString()
  @Length(2, 60)
  municipio: string;

  @IsString()
  @Length(2, 2)
  uf: string;

  @Matches(/^\d{5}-?\d{3}$/, { message: 'cep deve ter 8 dígitos' })
  cep: string;

  @Matches(/^(\D*\d){6,14}\D*$/, { message: 'telefone deve ter de 6 a 14 dígitos' })
  @IsOptional()
  telefone?: string;
}

export class ItemNfeDto {
  @IsInt()
  @Min(1)
  @IsOptional()
  numeroItem?: number;

  @IsString()
  @IsNotEmpty()
  codigo: string;

  @IsString()
  @IsNotEmpty()
  descricao: string;

  @IsString()
  @IsNotEmpty()
  ncm: string;

  @IsString()
  @IsNotEmpty()
  cfop: string;

  @IsString()
  @IsNotEmpty()
  unidadeComercial: string;

  @IsNumber()
  @Min(0)
  quantidadeComercial: number; // zero só é aceito em nota complementar

  @IsNumber()
  @Min(0)
  valorUnitario: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  valorTotalBruto?: number;

  @IsString()
  @IsOptional()
  codigoBarras?: string;

  @IsString()
  @IsOptional()
  origem?: string; // 0 a 8

  // ICMS
  @IsString()
  @IsOptional()
  icmsCst?: string; // 00, 10, 20, 30, 40, 41, 50, 60, 70 ou 90 (CSOSN no Simples)

  @IsString()
  @IsOptional()
  icmsModBc?: string;

  @IsNumber()
  @IsOptional()
  icmsReducaoBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  icmsBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  icmsAliquota?: number;

  @IsNumber()
  @IsOptional()
  icmsValorTotal?: number;

  // Simples Nacional com permissão de crédito (CSOSN 101)
  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsPercentualCreditoSn?: number; // pCredSN: alíquota aplicável de cálculo do crédito

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsValorCreditoSn?: number; // vCredICMSSN

  // FCP da operação própria (CST 00, 10, 20, 70 e 90)
  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpPercentual?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpValor?: number;

  // Substituição tributária
  @IsString()
  @IsOptional()
  cest?: string; // 7 dígitos

  // ICMS-ST cobrado nesta operação (CST 10, 30, 70 e 90)
  @IsIn(['0', '1', '2', '3', '4', '5', '6'])
  @IsOptional()
  icmsStModBc?: string; // padrão: 4 (MVA), se icmsStMva for enviado

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStMva?: number; // %

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStReducaoBaseCalculo?: number; // %

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStAliquota?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStValor?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStPercentual?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStValor?: number;

  // ICMS-ST retido em operação anterior (CST 60)
  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStRetidoBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStRetidoAliquota?: number; // pST: alíquota suportada pelo consumidor final

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsStRetidoValor?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsSubstitutoValor?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStRetidoBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStRetidoPercentual?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  fcpStRetidoValor?: number;

  // ICMS efetivo (CST 60 a consumidor final, conforme a UF)
  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsEfetivoReducaoBaseCalculo?: number; // %

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsEfetivoBaseCalculo?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsEfetivoAliquota?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  icmsEfetivoValor?: number;

  @IsString()
  @IsOptional()
  codigoBeneficioFiscal?: string;

  // PIS
  @IsString()
  @IsOptional()
  pisCst?: string;

  @IsNumber()
  @IsOptional()
  pisBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  pisAliquota?: number;

  @IsNumber()
  @IsOptional()
  pisValor?: number;

  // COFINS
  @IsString()
  @IsOptional()
  cofinsCst?: string;

  @IsNumber()
  @IsOptional()
  cofinsBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  cofinsAliquota?: number;

  @IsNumber()
  @IsOptional()
  cofinsValor?: number;

  // IPI
  @IsString()
  @IsOptional()
  ipiCst?: string;

  @IsString()
  @IsOptional()
  ipiCodigoEnquadramento?: string;

  @IsNumber()
  @IsOptional()
  ipiBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  ipiAliquota?: number;

  @IsNumber()
  @IsOptional()
  ipiValor?: number;

  // Reforma Tributária (IBS / CBS 2026)
  @IsString()
  @IsOptional()
  ibsCbsCst?: string;

  @IsString()
  @IsOptional()
  ibsCbsClassificacaoTributaria?: string;

  @IsNumber()
  @IsOptional()
  ibsCbsBaseCalculo?: number;

  @IsNumber()
  @IsOptional()
  ibsUfAliquota?: number;

  @IsNumber()
  @IsOptional()
  ibsUfValor?: number;

  @IsNumber()
  @IsOptional()
  ibsMunAliquota?: number;

  @IsNumber()
  @IsOptional()
  ibsMunValor?: number;

  @IsNumber()
  @IsOptional()
  cbsAliquota?: number;

  @IsNumber()
  @IsOptional()
  cbsValor?: number;

  // DIFAL / FCP
  @IsNumber()
  @IsOptional()
  fcpPercentualUfDestino?: number;

  @IsNumber()
  @IsOptional()
  icmsPercentualPartilha?: number;

  @IsNumber()
  @IsOptional()
  icmsAliquotaInternaUfDestino?: number;

  @IsNumber()
  @IsOptional()
  fcpValorUfDestino?: number;

  @IsNumber()
  @IsOptional()
  icmsValorUfDestino?: number;

  @IsNumber()
  @IsOptional()
  icmsValorUfRemetente?: number;

  @IsNumber()
  @IsOptional()
  icmsBaseCalculoUfDestino?: number;

  @IsNumber()
  @IsOptional()
  fcpBaseCalculoUfDestino?: number;

  // Pedido de compra
  @IsString()
  @IsOptional()
  pedidoCompra?: string;

  @IsString()
  @IsOptional()
  numeroItemPedidoCompra?: string;

  // Devolução: nota de origem do item (alternativa a chaveNotaReferenciada na nota)
  @IsString()
  @IsOptional()
  chaveNotaReferenciada?: string;

  @IsInt()
  @Min(1)
  @Max(990)
  @IsOptional()
  numeroItemReferenciado?: number; // nItem na nota de origem

  // Devolução: IPI da nota de origem, quando quem devolve não é contribuinte do IPI
  @IsNumber()
  @Min(0.01)
  @Max(100)
  @IsOptional()
  percentualDevolvido?: number; // % da mercadoria devolvida

  @IsNumber()
  @Min(0)
  @IsOptional()
  ipiDevolvidoValor?: number;

  @IsString()
  @MaxLength(500)
  @IsOptional()
  informacoesAdicionais?: string; // infAdProd; na devolução, o motivo

  @IsObject()
  @IsOptional()
  impostos?: Record<string, any>;
}

export class DuplicataDto {
  @IsString()
  @IsNotEmpty()
  numero: string;

  @IsString()
  @IsNotEmpty()
  dataVencimento: string;

  @IsNumber()
  @Min(0)
  valor: number;
}

export class FaturaDto {
  @IsString()
  @IsOptional()
  numero?: string;

  @IsNumber()
  @IsOptional()
  valorOriginal?: number;

  @IsNumber()
  @IsOptional()
  valorDesconto?: number;

  @IsNumber()
  @IsOptional()
  valorLiquido?: number;
}

export class PagamentoItemDto {
  @IsString()
  @IsNotEmpty()
  formaPagamento: string; // ex: 01=Dinheiro, 15=Boleto, 90=Sem Pagamento, etc.

  @IsNumber()
  @Min(0)
  valorPagamento: number;

  @IsString()
  @IsOptional()
  indicadorPagamento?: string; // 0=A Vista, 1=A Prazo

  @IsString()
  @Length(2, 60)
  @IsOptional()
  descricaoPagamento?: string; // só com formaPagamento 99

  // Cartão (03 e 04) e PIX dinâmico (17)
  @IsIn(['1', '2'])
  @IsOptional()
  tipoIntegracao?: string; // 1 = TEF, e-commerce ou POS integrado, 2 = não integrado (padrão)

  @IsString()
  @IsOptional()
  cnpjInstituicaoPagamento?: string; // credenciadora do cartão ou instituição do PIX

  @Matches(/^\d{2}$/, { message: 'bandeira deve ter 2 dígitos' })
  @IsOptional()
  bandeira?: string; // tBand: 01 = Visa, 02 = Mastercard, 99 = Outros, etc.

  @IsString()
  @Length(1, 128)
  @IsOptional()
  codigoAutorizacao?: string; // autorização do cartão ou identificador da transação PIX
}

export class IntermediadorDto {
  @IsString()
  @IsNotEmpty()
  cnpj: string;

  @IsString()
  @Length(2, 60)
  identificador: string; // usuário ou perfil do vendedor no marketplace
}

export class VolumeDto {
  @IsNumber()
  @IsOptional()
  quantidade?: number;

  @IsString()
  @IsOptional()
  especie?: string;

  @IsString()
  @IsOptional()
  marca?: string;

  @IsString()
  @IsOptional()
  numero?: string;

  @IsNumber()
  @IsOptional()
  pesoLiquido?: number;

  @IsNumber()
  @IsOptional()
  pesoBruto?: number;
}

export class RetencaoIcmsTransporteDto {
  @IsNumber()
  @IsOptional()
  valorServico?: number;

  @IsNumber()
  @IsOptional()
  baseCalculo?: number;

  @IsNumber()
  @IsOptional()
  aliquota?: number;

  @IsNumber()
  @IsOptional()
  valorIcmsRetido?: number;

  @IsString()
  @IsOptional()
  cfop?: string;

  @IsString()
  @IsOptional()
  codigoMunicipio?: string;
}

export class TransporteDto {
  @IsString()
  @IsOptional()
  modalidadeFrete?: string; // 0=Emitente, 1=Destinatario, 2=Terceiros, 9=Sem Frete

  @IsString()
  @IsOptional()
  cnpjCpf?: string;

  @IsString()
  @IsOptional()
  nome?: string;

  @IsString()
  @IsOptional()
  inscricaoEstadual?: string;

  @IsString()
  @IsOptional()
  endereco?: string;

  @IsString()
  @IsOptional()
  municipio?: string;

  @IsString()
  @IsOptional()
  uf?: string;

  @IsString()
  @IsOptional()
  placaVeiculo?: string;

  @IsString()
  @IsOptional()
  ufVeiculo?: string;

  @IsString()
  @IsOptional()
  rntcVeiculo?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => VolumeDto)
  volumes?: VolumeDto[];

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => RetencaoIcmsTransporteDto)
  icmsRetencao?: RetencaoIcmsTransporteDto;
}

export class CobrancaDto {
  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => FaturaDto)
  fatura?: FaturaDto;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => DuplicataDto)
  duplicatas?: DuplicataDto[];
}

export class EmitirNfeDto {
  @IsUUID()
  @IsNotEmpty()
  emitenteId: string;

  @IsString()
  @IsOptional()
  referenciaExterna?: string;

  @IsIn(['55', '65'])
  @IsOptional()
  modelo?: string; // 55 = NF-e (padrão), 65 = NFC-e

  /**
   * Com true, a referenciaExterna identifica a nota: repetir a chamada não emite outra, e
   * rejeição ou falha de comunicação volta como 201 com o status, em vez de 400.
   */
  @IsBoolean()
  @IsOptional()
  idempotente?: boolean;

  @IsInt()
  @Min(1)
  @IsOptional()
  serie?: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  numero?: number;

  @IsEnum(TipoEmissaoNfeEnum)
  @IsOptional()
  tipoEmissao?: TipoEmissaoNfeEnum;

  @IsString()
  @IsOptional()
  tipoDocumento?: string; // 1 = Saída, 0 = Entrada

  @IsString()
  @IsOptional()
  finalidadeEmissao?: string; // 1 = Normal, 2 = Complementar, 3 = Ajuste, 4 = Devolução

  @IsString()
  @IsOptional()
  chaveNotaReferenciada?: string; // Chave da nota de origem (complementar e devolução)

  @IsString()
  @IsOptional()
  presencaComprador?: string; // 0, 1, 2 (internet), 3 (teleatendimento), 5, 9; na NFC-e, 1 ou 4 (entrega em domicílio)

  @IsIn(['0', '1'])
  @IsOptional()
  indicadorIntermediador?: string; // 0 = site próprio ou sem intermediador, 1 = marketplace

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => IntermediadorDto)
  intermediador?: IntermediadorDto;

  @IsString()
  @IsOptional()
  consumidorFinal?: string; // 0 = Não, 1 = Sim

  @IsString()
  @IsOptional()
  dataEmissao?: string;

  @IsString()
  @IsOptional()
  dataSaidaEntrada?: string;

  @IsString()
  @IsNotEmpty()
  naturezaOperacao: string;

  // Obrigatório na NF-e (conferido em validarNota) e opcional na NFC-e
  @ValidateNested()
  @Type((opcoes) => (opcoes?.object?.modelo === '65' ? DestinatarioNfceDto : DestinatarioDto))
  destinatario?: DestinatarioDto;

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalDto)
  entrega?: LocalDto; // só em nota de saída

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalDto)
  retirada?: LocalDto; // só em nota de entrada: de onde a mercadoria volta

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemNfeDto)
  itens: ItemNfeDto[];

  @IsNumber()
  @IsOptional()
  valorFrete?: number;

  @IsNumber()
  @IsOptional()
  valorSeguro?: number;

  @IsNumber()
  @IsOptional()
  valorDesconto?: number;

  @IsNumber()
  @IsOptional()
  valorOutrasDespesas?: number;

  @IsNumber()
  @IsOptional()
  valorTotalNfe?: number;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PagamentoItemDto)
  pagamentos?: PagamentoItemDto[];

  @IsNumber()
  @Min(0)
  @IsOptional()
  valorTroco?: number; // vTroco: soma dos pagamentos menos o total da nota

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => CobrancaDto)
  cobranca?: CobrancaDto;

  @IsObject()
  @IsOptional()
  @ValidateNested()
  @Type(() => TransporteDto)
  transporte?: TransporteDto;

  @IsString()
  @IsOptional()
  informacoesComplementares?: string;

  @IsString()
  @IsOptional()
  informacoesAdicionaisFisco?: string;
}
