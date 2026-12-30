import { ambienteEfetivo, urlSefin } from './ambiente-nfse.util';

describe('ambiente da NFS-e', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = { ...original, NODE_ENV: 'development' };
    delete process.env.NFSE_URL_TESTE;
    delete process.env.SEFAZ_FORCE_HOMOLOGACAO;
    delete process.env.SEFAZ_DEFAULT_AMBIENTE;
  });
  afterAll(() => {
    process.env = original;
  });

  it('segue o emitente, e a variável global vence', () => {
    expect(ambienteEfetivo('1')).toBe('1');
    expect(ambienteEfetivo(undefined)).toBe('2');
    process.env.SEFAZ_FORCE_HOMOLOGACAO = 'true';
    expect(ambienteEfetivo('1')).toBe('2');
  });
  it('usa o endereço do leiaute 1.02 em produção', () => {
    expect(urlSefin('1')).toBe('https://sefin.nfse.gov.br/v2');
    expect(urlSefin('2')).toContain('producaorestrita');
  });
  it('troca o endereço só fora de produção', () => {
    process.env.NFSE_URL_TESTE = 'https://127.0.0.1:8444/';
    expect(urlSefin('1')).toBe('https://127.0.0.1:8444');
    process.env.NODE_ENV = 'production';
    expect(() => urlSefin('2')).toThrow('NFSE_URL_TESTE não é permitida');
  });
});
