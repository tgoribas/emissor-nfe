import { compactar, descompactar, lerJson, lerMensagens, lerNfse } from './nfse-retorno.util';

describe('retorno da SEFIN Nacional', () => {
  it('compacta e descompacta com acentos', () => {
    expect(descompactar(compactar('<a>São Paulo</a>'))).toBe('<a>São Paulo</a>');
  });
  it.each([
    [{ erros: [{ Codigo: 'E0001', Descricao: 'Falha', Complemento: 'campo x' }] }, [{ codigo: 'E0001', descricao: 'Falha - campo x' }]],
    [{ erro: { codigo: 'E0002', descricao: 'Outra' } }, [{ codigo: 'E0002', descricao: 'Outra' }]],
    [{ Erros: null }, []],
    [undefined, []],
  ])('lê as mensagens de %j', (json, esperado) => {
    expect(lerMensagens(json, 'erros', 'erro')).toEqual(esperado);
  });
  it('não confunde página HTML com JSON', () => {
    expect(lerJson('<html></html>')).toBeUndefined();
    expect(lerJson('"texto"')).toBeUndefined();
  });
  it('recusa XML que não é NFS-e', () => {
    expect(() => lerNfse('<outro/>')).toThrow('não contém uma NFS-e válida');
  });
});
