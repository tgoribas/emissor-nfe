import { errosTexto } from './validar-texto';

it('aceita acentos e a pontuação que o emissor substitui', () => {
  expect(errosTexto({ naturezaOperacao: 'Venda – “balcão”', itens: [{ descricao: 'Aço' }] }, { razaoSocial: 'X – EPP' })).toEqual([]);
});

it('aponta o campo da nota e do emitente', () => {
  const dto = { referenciaExterna: '🎁', dataEmissao: undefined, itens: [{ descricao: 'Aço' }, { descricao: 'Kit 🎁' }] };
  expect(errosTexto(dto, { razaoSocial: 'Loja ★', certificado: { x: '★' } })).toEqual([
    'itens.1.descricao tem caracteres que a SEFAZ não aceita: 🎁',
    'emitente.razaoSocial tem caracteres que a SEFAZ não aceita: ★',
  ]);
});
