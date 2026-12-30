import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';

/** Dados da operação já com os valores padrão da API. Usados na validação e no XML. */
export interface Operacao {
  tpNF: string;
  finNFe: string;
  /** 1 = interna, 2 = interestadual, 3 = exterior. */
  idDest: string;
  indFinal: string;
  indPres: string;
  indIEDest: string;
  ufOrigem: string;
  /**
   * UF onde a mercadoria é entregue ou, em nota de entrada, de onde ela volta.
   * Define se a operação é interestadual e a UF do DIFAL.
   */
  ufDestino: string;
}

export const ehNfce = (dto: Pick<EmitirNfeDto, 'modelo'>) => dto.modelo === '65';

/** NFC-e: sempre venda interna a consumidor final não contribuinte (rejeições 706, 707, 715 e 716). */
function lerOperacaoNfce(dto: EmitirNfeDto, uf: string): Operacao {
  return {
    tpNF: '1',
    finNFe: '1',
    idDest: '1',
    indFinal: '1',
    indPres: dto.presencaComprador || '1',
    indIEDest: '9',
    ufOrigem: uf,
    ufDestino: uf,
  };
}

export function lerOperacao(dto: EmitirNfeDto, emitente: Pick<EmitenteEntity, 'uf'>): Operacao {
  if (ehNfce(dto)) return lerOperacaoNfce(dto, emitente.uf);
  const { indicadorIeDest, inscricaoEstadual } = dto.destinatario;
  const tpNF = dto.tipoDocumento || '1';
  const local = tpNF === '0' ? dto.retirada : dto.entrega;
  const uf = local?.uf || dto.destinatario.uf;
  const finNFe = dto.finalidadeEmissao || '1';
  return {
    tpNF,
    finNFe,
    idDest: uf === emitente.uf ? '1' : uf === 'EX' ? '3' : '2',
    indFinal: dto.consumidorFinal || '1',
    // Complementar e ajuste não têm comprador presente (0 = não se aplica)
    indPres: dto.presencaComprador || (['2', '3'].includes(finNFe) ? '0' : '1'),
    indIEDest: indicadorIeDest || (inscricaoEstadual ? '1' : '9'),
    ufOrigem: emitente.uf,
    ufDestino: uf,
  };
}
