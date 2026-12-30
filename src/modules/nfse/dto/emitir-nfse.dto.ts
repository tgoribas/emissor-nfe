import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';

const paraTexto = ({ value }) => (typeof value === 'number' ? String(value) : value);
const soDigitos = ({ value }) =>
  typeof value === 'number' || typeof value === 'string' ? String(value).replace(/\D/g, '') : value;
const documento = ({ value }) =>
  typeof value === 'string' ? value.replace(/[.\-/\s]/g, '').toUpperCase() : value;
const inteiro = ({ value }) => (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
const vazioComoAusente = ({ value }) => (value === '' ? undefined : value);

const Dinheiro = () => applyDecorators(IsNumber({ maxDecimalPlaces: 2 }), Min(0), Max(999999999999.99));
const Percentual = () => applyDecorators(IsNumber({ maxDecimalPlaces: 2 }), Min(0), Max(100));
const Grupo = (classe: () => new () => any) => applyDecorators(ValidateNested(), Type(classe));

export class EnderecoNfseDto {
  @Transform(soDigitos)
  @Matches(/^\d{8}$/, { message: 'cep deve ter 8 dígitos' })
  cep: string;

  @Transform(soDigitos)
  @Matches(/^\d{7}$/, { message: 'codigoMunicipioIbge deve ter 7 dígitos' })
  codigoMunicipioIbge: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  logradouro: string;

  @Transform(paraTexto)
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  numero: string;

  @IsOptional()
  @IsString()
  @MaxLength(156)
  complemento?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  bairro: string;
}

export class PrestadorNfseDto {
  /** Só informe se o prestador tiver cadastro no CNC do município (rejeições E0116 e E0120). */
  @Transform(paraTexto)
  @IsOptional()
  @IsString()
  @MaxLength(15)
  inscricaoMunicipal?: string;

  /** regEspTrib: 0 nenhum, 1 cooperativa, 2 estimativa, 3 microempresa municipal, 4 notário, 5 autônomo, 6 sociedade de profissionais, 9 outros. */
  @Transform(paraTexto)
  @IsOptional()
  @IsIn(['0', '1', '2', '3', '4', '5', '6', '9'])
  regimeEspecial?: string;

  @IsIn(['NAO', 'MEI', 'ME_EPP'])
  optanteSimples: 'NAO' | 'MEI' | 'ME_EPP';

  /** regApTribSN, só para ME_EPP: 1 tudo pelo Simples, 2 ISS fora do Simples, 3 federais e ISS fora do Simples. */
  @Transform(paraTexto)
  @IsOptional()
  @IsIn(['1', '2', '3'])
  regimeApuracaoSimples?: string;

  @Transform(soDigitos)
  @Transform(vazioComoAusente)
  @IsOptional()
  @Matches(/^\d{6,20}$/, { message: 'telefone deve ter de 6 a 20 dígitos' })
  telefone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  email?: string;
}

class PessoaNfseDto {
  @Transform(documento)
  @IsString()
  @IsNotEmpty()
  cpfCnpj: string;

  @IsOptional()
  @Grupo(() => EnderecoNfseDto)
  endereco?: EnderecoNfseDto;

  @Transform(soDigitos)
  @Transform(vazioComoAusente)
  @IsOptional()
  @Matches(/^\d{6,20}$/, { message: 'telefone deve ter de 6 a 20 dígitos' })
  telefone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  email?: string;
}

export class TomadorNfseDto extends PessoaNfseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  nome: string;

  @Transform(paraTexto)
  @IsOptional()
  @IsString()
  @MaxLength(15)
  inscricaoMunicipal?: string;
}

export class DestinatarioNfseDto extends PessoaNfseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nome: string;
}

export class ObraNfseDto {
  /** CNO ou CEI da obra. */
  @Transform(paraTexto)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  codigo?: string;

  /** Cadastro Imobiliário Brasileiro. */
  @IsOptional()
  @Matches(/^[0-9A-Z]{8}$/, { message: 'cib deve ter 8 caracteres' })
  cib?: string;

  @IsOptional()
  @Grupo(() => EnderecoNfseDto)
  endereco?: EnderecoNfseDto;

  @Transform(paraTexto)
  @IsOptional()
  @IsString()
  @MaxLength(30)
  inscricaoImobiliaria?: string;
}

export class ServicoNfseDto {
  @Transform(soDigitos)
  @Matches(/^\d{6}$/, { message: 'codigoTributacaoNacional deve ter 6 dígitos (item, subitem e desdobro)' })
  codigoTributacaoNacional: string;

  @Transform(paraTexto)
  @Transform(vazioComoAusente)
  @IsOptional()
  @Matches(/^\d{3}$/, { message: 'codigoTributacaoMunicipal deve ter 3 dígitos' })
  codigoTributacaoMunicipal?: string;

  @Transform(soDigitos)
  @Transform(vazioComoAusente)
  @IsOptional()
  @Matches(/^\d{9}$/, { message: 'codigoNbs deve ter 9 dígitos' })
  codigoNbs?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  descricao: string;

  @IsOptional()
  @Grupo(() => ObraNfseDto)
  obra?: ObraNfseDto;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  informacoesComplementares?: string;
}

export class RetencoesNfseDto {
  @IsOptional() @Dinheiro() pis?: number;
  @IsOptional() @Dinheiro() cofins?: number;
  @IsOptional() @Dinheiro() inss?: number;
  @IsOptional() @Dinheiro() irrf?: number;
  @IsOptional() @Dinheiro() csll?: number;
}

export class TributosPorEsferaDto {
  @Percentual() federal: number;
  @Percentual() estadual: number;
  @Percentual() municipal: number;
}

export class ValoresNfseDto {
  @Dinheiro()
  @Min(0.01, { message: 'valores.servico deve ser maior que zero' })
  servico: number;

  @IsOptional() @Dinheiro() descontoIncondicionado?: number;
  @IsOptional() @Dinheiro() descontoCondicionado?: number;

  /** Deduções da base de cálculo do ISS (vAjusteBCISSQN). */
  @IsOptional() @Dinheiro() deducoes?: number;

  @IsBoolean()
  issRetido: boolean;

  /** Percentual. No município conveniado o próprio sistema nacional calcula: veja o guia antes de informar. */
  @IsOptional()
  @Percentual()
  aliquotaIss?: number;

  /** Padrão: NAO_INCIDENCIA para os códigos 99.xx.xx e TRIBUTAVEL para os demais. */
  @IsOptional()
  @IsIn(['TRIBUTAVEL', 'NAO_INCIDENCIA'])
  tributacaoIss?: 'TRIBUTAVEL' | 'NAO_INCIDENCIA';

  @IsOptional()
  @Grupo(() => RetencoesNfseDto)
  retencoes?: RetencoesNfseDto;

  /** Alíquota total do Simples Nacional (pTotTribSN). Obrigatória para ME_EPP. */
  @IsOptional()
  @Percentual()
  totalTributosPercentual?: number;

  /** Percentuais aproximados por esfera (Lei 12.741/2012). Obrigatórios para não optante. */
  @IsOptional()
  @Grupo(() => TributosPorEsferaDto)
  tributosPorEsfera?: TributosPorEsferaDto;
}

export class TributacaoRegularNfseDto {
  @Matches(/^\d{3}$/) cst: string;
  @Matches(/^\d{6}$/) classificacaoTributaria: string;
}

export class DiferimentoNfseDto {
  @Percentual() ibsUf: number;
  @Percentual() ibsMunicipio: number;
  @Percentual() cbs: number;
}

export class IbsCbsNfseDto {
  @Matches(/^\d{3}$/, { message: 'ibsCbs.cst deve ter 3 dígitos' })
  cst: string;

  @Matches(/^\d{6}$/, { message: 'ibsCbs.classificacaoTributaria deve ter 6 dígitos' })
  classificacaoTributaria: string;

  /** cIndOp, conforme o Anexo VII. */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'ibsCbs.indicadorOperacao deve ter 6 dígitos' })
  indicadorOperacao?: string;

  @IsOptional()
  @IsBoolean()
  consumidorFinal?: boolean;

  /** tpOper, só em operação com ente público: 1 a 5. */
  @Transform(paraTexto)
  @IsOptional()
  @IsIn(['1', '2', '3', '4', '5'])
  tipoOperacao?: string;

  /** tpEnteGov: 1 União, 2 Estado, 3 Distrito Federal, 4 Município. */
  @Transform(paraTexto)
  @IsOptional()
  @IsIn(['1', '2', '3', '4'])
  tipoEnteGovernamental?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(99)
  @Matches(/^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/, {
    each: true,
    message: 'notasReferenciadas deve conter chaves de NFS-e com 50 posições',
  })
  notasReferenciadas?: string[];

  @IsOptional()
  @Matches(/^\d{2}$/, { message: 'ibsCbs.creditoPresumido deve ter 2 dígitos' })
  creditoPresumido?: string;

  @IsOptional()
  @Grupo(() => TributacaoRegularNfseDto)
  tributacaoRegular?: TributacaoRegularNfseDto;

  @IsOptional()
  @Grupo(() => DiferimentoNfseDto)
  diferimento?: DiferimentoNfseDto;

  /** Só quando o destinatário do serviço não é o próprio tomador. */
  @IsOptional()
  @Grupo(() => DestinatarioNfseDto)
  destinatario?: DestinatarioNfseDto;
}

export class EmitirNfseDto {
  @IsUUID()
  emitenteId: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : paraTexto({ value })))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  referenciaExterna: string;

  @Transform(inteiro)
  @IsInt()
  @Min(1)
  @Max(49999, { message: 'serie deve ficar entre 1 e 49999, faixa dos aplicativos próprios' })
  serie: number;

  /** Número da DPS, controlado pelo ERP. O número da NFS-e quem gera é o sistema nacional. */
  @Transform(inteiro)
  @IsInt()
  @Min(1)
  @Max(999999999999999)
  numero: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dataCompetencia deve estar no formato AAAA-MM-DD' })
  dataCompetencia: string;

  @Transform(soDigitos)
  @Matches(/^\d{7}$/, { message: 'municipioPrestacaoIbge deve ter 7 dígitos' })
  municipioPrestacaoIbge: string;

  @IsDefined()
  @Grupo(() => PrestadorNfseDto)
  prestador: PrestadorNfseDto;

  @IsOptional()
  @Grupo(() => TomadorNfseDto)
  tomador?: TomadorNfseDto;

  @IsDefined()
  @Grupo(() => ServicoNfseDto)
  servico: ServicoNfseDto;

  @IsDefined()
  @Grupo(() => ValoresNfseDto)
  valores: ValoresNfseDto;

  @IsOptional()
  @Grupo(() => IbsCbsNfseDto)
  ibsCbs?: IbsCbsNfseDto;
}
