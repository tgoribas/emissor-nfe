import { caracteresInvalidos } from '../../../common/utils/texto-fiscal.util';

/** Campos do payload que não vão para o XML. */
const FORA_DO_XML = ['referenciaExterna', 'impostos', 'modelo'];
const TEXTOS_EMITENTE = ['razaoSocial', 'nomeFantasia', 'logradouro', 'numero', 'bairro', 'municipio'];

/** Textos da nota e do cadastro do emitente com caracteres que o schema da SEFAZ recusa. */
export function errosTexto(dto: object, emitente: object): string[] {
  const doEmitente = Object.fromEntries(TEXTOS_EMITENTE.map((campo) => [campo, emitente[campo]]));
  return [...percorrer(dto), ...percorrer(doEmitente, 'emitente.')];
}

function percorrer(valor: object, prefixo = ''): string[] {
  return Object.entries(valor).flatMap(([campo, conteudo]) => {
    if (FORA_DO_XML.includes(campo)) return [];
    if (typeof conteudo === 'string') {
      const invalidos = caracteresInvalidos(conteudo);
      return invalidos.length
        ? [`${prefixo}${campo} tem caracteres que a SEFAZ não aceita: ${invalidos.join(' ')}`]
        : [];
    }
    return conteudo && typeof conteudo === 'object' ? percorrer(conteudo, `${prefixo}${campo}.`) : [];
  });
}
