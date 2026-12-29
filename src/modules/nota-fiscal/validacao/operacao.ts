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
  /** UF onde a mercadoria é entregue. Define se a operação é interestadual e quem recebe o DIFAL. */
  ufDestino: string;
}

export function lerOperacao(dto: EmitirNfeDto, emitente: Pick<EmitenteEntity, 'uf'>): Operacao {
  const { indicadorIeDest, inscricaoEstadual } = dto.destinatario;
  const uf = dto.entrega?.uf || dto.destinatario.uf;
  const finNFe = dto.finalidadeEmissao || '1';
  return {
    tpNF: dto.tipoDocumento || '1',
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
