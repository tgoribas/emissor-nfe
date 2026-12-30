export interface ChaveDps {
  municipioEmissor: string;
  cpfCnpj: string;
  serie: number;
  numero: number;
}

/** Id da DPS (45 posições): DPS + município emissor + tipo e número da inscrição + série + número. */
export function montarIdDps({ municipioEmissor, cpfCnpj, serie, numero }: ChaveDps): string {
  const tipoInscricao = cpfCnpj.length === 11 ? '1' : '2';
  return [
    'DPS',
    municipioEmissor.padStart(7, '0'),
    tipoInscricao,
    cpfCnpj.padStart(14, '0'),
    String(serie).padStart(5, '0'),
    String(numero).padStart(15, '0'),
  ].join('');
}

export const EVENTO_CANCELAMENTO = '101101';

/** Id do pedido de cancelamento: PRE + chave da NFS-e + tipo do evento. */
export function montarIdPedidoCancelamento(chaveAcesso: string): string {
  return `PRE${chaveAcesso}${EVENTO_CANCELAMENTO}`;
}
