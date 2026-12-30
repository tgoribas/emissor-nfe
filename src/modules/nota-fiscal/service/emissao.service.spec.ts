import { BadRequestException } from '@nestjs/common';
import { StatusNfeEnum as Status } from '../enum/status-nfe.enum';
import { EmissaoService } from './emissao.service';

const emitente = { id: 'e', codigoMunicipioIbge: '3550308', cnpj: '11222333000181', uf: 'SP', regimeTributario: '1' };
const payload = {
  emitenteId: 'e',
  referenciaExterna: 'pedido-1',
  destinatario: { uf: 'SP', cpfCnpj: '12345678909' },
  itens: [{ cfop: '5102', quantidadeComercial: 1, valorUnitario: 10 }],
};
const protocolo = (digVal = 'hash') => ({
  xml: '<protNFe/>', numero: '135', dhRecbto: '2026-12-29T10:00:00-03:00', digVal,
});
const autorizada = { cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: protocolo() };

/** Banco em memória com uma única referência, suficiente para o fluxo da emissão. */
function montar(sefaz: Record<string, jest.Mock> = {}, nota?: any, parada = false) {
  const linhas: any[] = nota ? [{ id: 'n0', modeloDocumento: '55', serie: 1, numero: 7, tipoEmissao: '1', tentativasEnvio: 1, ...nota }] : [];
  const alterar = (filtro: any, campos: any) => {
    const linha = linhas.find((l) => Object.entries(filtro).every(([campo, valor]) => l[campo] === valor));
    if (linha) Object.assign(linha, campos);
    return { affected: linha ? 1 : 0 };
  };
  const manager = {
    query: async (sql: string) => (/^\s*SELECT id/.test(sql) ? linhas.map(({ id }) => ({ id, parada })) : []),
    findOneBy: async (_: any, { id }: any) => ({ ...linhas.find((l) => l.id === id) }),
    create: (_: any, campos: any) => ({ ...campos }),
    save: async (n: any) => {
      n.id = `n${linhas.length + 1}`;
      linhas.push({ ...n });
      return n;
    },
    update: async (_: any, id: string, campos: any) => alterar({ id }, campos),
  };
  const sefazService = {
    prepararNota: jest.fn(async () => ({ xmlGerado: '<x/>', xmlAssinado: '<DigestValue>hash</DigestValue>' })),
    autorizar: jest.fn(async () => autorizada),
    consultarNota: jest.fn(),
    ...sefaz,
  };
  const serieService = { getNextNumberAndIncrement: jest.fn(async () => 8) };
  const webhook = { disparar: jest.fn(async () => undefined) };
  const calcularIbsCbs = jest.fn();
  const transaction = jest.fn((f: any) => f(manager));
  const service = new EmissaoService(
    { update: async (filtro: any, campos: any) => alterar(filtro, campos), findOneBy: async ({ id }: any) => linhas.find((l) => l.id === id) } as any,
    { exists: async () => false, save: jest.fn(), create: (x: any) => x } as any,
    serieService as any,
    { findByIdAndTenant: async () => emitente } as any,
    { calcularIbsCbs } as any,
    sefazService as any,
    webhook as any,
    { findById: async () => ({ id: 't', webhookUrl: 'http://x' }) } as any,
    { transaction, query: async () => [{ parada }] } as any,
  );
  const emitir = (extra = {}) => service.emitir('t', { ...payload, idempotente: true, ...extra } as any);
  return { service, emitir, linhas, sefazService, serieService, webhook, calcularIbsCbs, transaction };
}
const falhar = (mensagem = 'socket hang up') => jest.fn(async () => Promise.reject(new BadRequestException(mensagem)));
const chaveAcesso = '35261211222333000181550010000000071123456789';

describe('validação', () => {
  it.each([
    ['falta o CEST de um item com ST', { itens: [{ cfop: '5405', quantidadeComercial: 1, icmsCst: '60' }] }, 'não é suportado no Simples'],
    ['a devolução não tem nota de origem', { finalidadeEmissao: '4', itens: [{ cfop: '5202', quantidadeComercial: 1 }] }, 'chaveNotaReferenciada'],
    ['a NF-e não tem destinatário', { destinatario: undefined }, 'destinatario é obrigatório'],
  ])('não reserva numeração quando %s', async (_motivo, extra, mensagem) => {
    for (const idempotente of [false, true]) {
      const { emitir, serieService } = montar();
      const erro = await emitir({ idempotente, ...extra }).catch((e) => e);
      expect(erro).toBeInstanceOf(BadRequestException);
      expect(JSON.stringify(erro.getResponse())).toContain(mensagem);
      expect(serieService.getNextNumberAndIncrement).not.toHaveBeenCalled();
    }
  });
  it('não reserva numeração quando a classificação de IBS/CBS é inválida', async () => {
    const { emitir, calcularIbsCbs, transaction } = montar();
    calcularIbsCbs.mockImplementation(() => {
      throw new BadRequestException('cClassTrib inválido');
    });
    await expect(emitir({ idempotente: false })).rejects.toThrow('cClassTrib inválido');
    expect(transaction).not.toHaveBeenCalled();
  });
  it('idempotente exige referenciaExterna', async () => {
    await expect(montar().emitir({ referenciaExterna: ' ' })).rejects.toThrow('referenciaExterna');
  });
});

describe('sem idempotente', () => {
  it('autorizada: devolve a nota com o protocolo', async () => {
    const { emitir, webhook } = montar();
    expect(await emitir({ idempotente: false })).toMatchObject({ status: Status.AUTORIZADA, protocoloAutorizacao: '135', numero: 8 });
    expect(webhook.disparar).toHaveBeenCalledWith('t', 'http://x', 'nfe.autorizada', expect.anything(), 'n1');
  });
  it('rejeitada: devolve a nota, sem erro HTTP', async () => {
    const { emitir } = montar({ autorizar: jest.fn(async () => ({ cStat: '539', xMotivo: 'Rejeição' })) });
    expect(await emitir({ idempotente: false })).toMatchObject({ status: Status.REJEITADA, cStat: '539' });
  });
  it('erro antes do envio: REJEITADA e HTTP 400', async () => {
    const { emitir, linhas, sefazService } = montar({ prepararNota: falhar('Certificado A1 vencido') });
    await expect(emitir({ idempotente: false })).rejects.toThrow('Erro na transmissão para a SEFAZ: Certificado A1 vencido');
    expect(linhas[0].status).toBe(Status.REJEITADA);
    expect(sefazService.autorizar).not.toHaveBeenCalled();
  });
  it('erro depois de iniciar o envio: ERRO_ENVIO e HTTP 400, com o XML assinado guardado', async () => {
    const { emitir, linhas } = montar({ autorizar: falhar() });
    await expect(emitir({ idempotente: false })).rejects.toThrow(BadRequestException);
    expect(linhas[0]).toMatchObject({ status: Status.ERRO_ENVIO, xmlAssinado: expect.stringContaining('hash') });
  });
  it.each(['103', '105', '999'])('cStat %s: ERRO_ENVIO e HTTP 400', async (cStat) => {
    const { emitir, linhas } = montar({ autorizar: jest.fn(async () => ({ cStat, xMotivo: 'x' })) });
    await expect(emitir({ idempotente: false })).rejects.toThrow(cStat);
    expect(linhas[0].status).toBe(Status.ERRO_ENVIO);
  });
  it('repetir a referência cria outra nota, como sempre foi', async () => {
    const { emitir, linhas } = montar({}, { status: Status.AUTORIZADA, chaveAcesso });
    await emitir({ idempotente: false });
    expect(linhas).toHaveLength(2);
  });
});

it.each(['100', '120', '150'])('cStat %s é autorizada', async (cStat) => {
  const { emitir } = montar({ autorizar: jest.fn(async () => ({ ...autorizada, cStat })) });
  expect((await emitir()).status).toBe(Status.AUTORIZADA);
});

describe('duplicidade (cStat 204)', () => {
  const autorizar = jest.fn(async () => ({ cStat: '204', xMotivo: 'Duplicidade de NF-e' }));
  it('consulta pela chave e autoriza', async () => {
    const { emitir } = montar({ autorizar, consultarNota: jest.fn(async () => autorizada) });
    expect(await emitir()).toMatchObject({ status: Status.AUTORIZADA, protocoloAutorizacao: '135' });
  });
  it('se a consulta falhar, fica em ERRO_ENVIO', async () => {
    const { emitir } = montar({ autorizar, consultarNota: falhar() });
    expect((await emitir()).status).toBe(Status.ERRO_ENVIO);
  });
});

describe('idempotente', () => {
  it.each([Status.AUTORIZADA, Status.CANCELADA, Status.DENEGADA, Status.PROCESSANDO])(
    '%s: devolve a nota existente sem falar com a SEFAZ',
    async (status) => {
      const { emitir, linhas, sefazService } = montar({}, { status, chaveAcesso });
      expect(await emitir()).toMatchObject({ id: 'n0', status });
      expect(sefazService.autorizar).not.toHaveBeenCalled();
      expect(sefazService.consultarNota).not.toHaveBeenCalled();
      expect(linhas).toHaveLength(1);
    },
  );
  it('REJEITADA: retransmite o payload novo na mesma linha, com o mesmo número', async () => {
    const { emitir, linhas, serieService } = montar({}, { status: Status.REJEITADA, chaveAcesso, cStat: '539' });
    const nota = await emitir({ naturezaOperacao: 'CORRIGIDA' });
    expect(nota).toMatchObject({ id: 'n0', numero: 7, serie: 1, status: Status.AUTORIZADA, tentativasEnvio: 2 });
    expect(nota.payloadOriginal.naturezaOperacao).toBe('CORRIGIDA');
    expect(nota.chaveAcesso.substring(35, 43)).toBe(chaveAcesso.substring(35, 43));
    expect(linhas).toHaveLength(1);
    expect(serieService.getNextNumberAndIncrement).not.toHaveBeenCalled();
  });
  it('REJEITADA com payload ainda inválido: 400, sem mexer na nota', async () => {
    const { emitir, linhas } = montar({}, { status: Status.REJEITADA, chaveAcesso });
    await expect(emitir({ destinatario: undefined })).rejects.toThrow(BadRequestException);
    expect(linhas[0]).toMatchObject({ status: Status.REJEITADA, tentativasEnvio: 1 });
  });
  it.each([[Status.ERRO_ENVIO, false], [Status.PROCESSANDO, true]])(
    '%s (parada: %s): recupera pela consulta, sem transmitir',
    async (status, parada) => {
      const nota = { status, chaveAcesso, xmlAssinado: '<DigestValue>hash</DigestValue>' };
      const { emitir, sefazService } = montar({ consultarNota: jest.fn(async () => autorizada) }, nota, parada);
      const recuperada = await emitir();
      expect(recuperada).toMatchObject({ status: Status.AUTORIZADA, protocoloAutorizacao: '135', cStat: '100' });
      expect(recuperada.xmlProtocolado).toContain('<protNFe/>');
      expect(sefazService.autorizar).not.toHaveBeenCalled();
    },
  );
  it('ERRO_ENVIO que não consta na SEFAZ (217): retransmite com o mesmo número', async () => {
    const consultarNota = jest.fn(async () => ({ cStat: '217', xMotivo: 'Não consta' }));
    const { emitir, sefazService } = montar({ consultarNota }, { status: Status.ERRO_ENVIO, chaveAcesso });
    expect(await emitir()).toMatchObject({ id: 'n0', numero: 7, status: Status.AUTORIZADA });
    expect(sefazService.autorizar).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['falha', falhar()],
    ['não responde sobre a nota', jest.fn(async () => ({ cStat: '108', xMotivo: 'Serviço paralisado' }))],
  ])('ERRO_ENVIO e a consulta %s: continua ERRO_ENVIO, sem transmitir', async (_caso, consultarNota) => {
    const { emitir, sefazService } = montar({ consultarNota }, { status: Status.ERRO_ENVIO, chaveAcesso });
    expect((await emitir()).status).toBe(Status.ERRO_ENVIO);
    expect(sefazService.autorizar).not.toHaveBeenCalled();
  });
  it('falha de comunicação ou de certificado não vira erro HTTP', async () => {
    expect(await montar({ autorizar: falhar() }).emitir()).toMatchObject({ status: Status.ERRO_ENVIO, xMotivo: 'socket hang up' });
    expect(await montar({ prepararNota: falhar('vencido') }).emitir()).toMatchObject({ status: Status.REJEITADA, xMotivo: 'vencido' });
  });
  it('não aceita a referência de uma nota de outro modelo', async () => {
    const { emitir } = montar({}, { status: Status.AUTORIZADA, chaveAcesso, modeloDocumento: '65' });
    await expect(emitir()).rejects.toThrow('modelo 65');
  });
  it('quem perdeu a posse da nota não grava o resultado', async () => {
    const { emitir, linhas } = montar({
      autorizar: jest.fn(async () => {
        linhas[0].tentativasEnvio++; // outra chamada assumiu a nota
        return { cStat: '539', xMotivo: 'Rejeição' };
      }),
    });
    expect((await emitir()).status).toBe(Status.PROCESSANDO);
  });
});

describe('consultar', () => {
  const consultar = (nota: any, situacao: any, parada = false) => {
    const { service, linhas } = montar({ consultarNota: jest.fn(async () => situacao) }, { chaveAcesso, ...nota }, parada);
    return service.consultar(linhas[0]);
  };
  it.each([
    [Status.ERRO_ENVIO, '150', Status.AUTORIZADA],
    [Status.AUTORIZADA, '101', Status.CANCELADA],
    [Status.AUTORIZADA, '155', Status.CANCELADA],
    [Status.PROCESSANDO, '302', Status.DENEGADA],
    [Status.ERRO_ENVIO, '217', Status.REJEITADA],
    [Status.AUTORIZADA, '217', Status.AUTORIZADA],
    [Status.ERRO_ENVIO, '656', Status.ERRO_ENVIO],
    [Status.CANCELADA, '100', Status.CANCELADA],
  ])('%s com cStat %s vira %s', async (status, cStat, esperado) => {
    expect((await consultar({ status }, { cStat, xMotivo: 'x' })).status).toBe(esperado);
  });
  it('217 não encerra uma nota que está sendo enviada agora', async () => {
    const naoConsta = { cStat: '217', xMotivo: 'x' };
    expect((await consultar({ status: Status.PROCESSANDO }, naoConsta)).status).toBe(Status.PROCESSANDO);
    expect((await consultar({ status: Status.PROCESSANDO }, naoConsta, true)).status).toBe(Status.REJEITADA);
  });
  it('não junta o protocolo a um XML diferente do que a SEFAZ autorizou', async () => {
    const nota = await consultar(
      { status: Status.ERRO_ENVIO, xmlAssinado: '<DigestValue>outro</DigestValue>' }, autorizada,
    );
    expect(nota).toMatchObject({ status: Status.AUTORIZADA, protocoloAutorizacao: '135' });
    expect(nota.xmlProtocolado).toBeUndefined();
  });
});
