import { EmitirNfseDto } from '../dto/emitir-nfse.dto';

/** Pedido válido de não optante, usado nos testes. */
export function pedidoExemplo(): EmitirNfseDto {
  return {
    emitenteId: '3f0c2a52-8d0e-4c55-9f0e-0f5a2a0f7a11',
    referenciaExterna: 'venda-1',
    serie: 1,
    numero: 42,
    dataCompetencia: '2026-12-29',
    municipioPrestacaoIbge: '3550308',
    prestador: { optanteSimples: 'NAO' },
    tomador: {
      cpfCnpj: '12345678000195',
      nome: 'Cliente & Filhos – "Ltda"',
      endereco: {
        cep: '01310100',
        codigoMunicipioIbge: '3550308',
        logradouro: 'Av. Paulista',
        numero: '1000',
        bairro: 'Bela Vista',
      },
      email: 'cliente@exemplo.com.br',
    },
    servico: {
      codigoTributacaoNacional: '010701',
      codigoNbs: '115021000',
      descricao: 'Manutenção de computadores\nVisita <técnica>',
    },
    valores: {
      servico: 1500.5,
      issRetido: false,
      tributosPorEsfera: { federal: 13.45, estadual: 0, municipal: 5 },
    },
    ibsCbs: { cst: '000', classificacaoTributaria: '000001', indicadorOperacao: '100301' },
  };
}

export const AGORA = new Date('2026-12-29T15:00:00-03:00');
export const EMITENTE = { cnpj: '11222333000181', codigoMunicipioIbge: '3550308' };
