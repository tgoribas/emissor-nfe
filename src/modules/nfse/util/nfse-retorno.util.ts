import { XMLParser } from 'fast-xml-parser';
import { gunzipSync, gzipSync } from 'zlib';
import { MensagemNfse } from '../entity/nota-servico.entity';

const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  parseAttributeValue: false,
  removeNSPrefix: true,
});

export function compactar(xml: string): string {
  return gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
}

export function descompactar(base64: string): string {
  return gunzipSync(Buffer.from(base64, 'base64'), { maxOutputLength: TAMANHO_MAXIMO }).toString('utf8');
}

/** Lê o JSON da resposta; undefined quando o corpo não é um objeto JSON (página de erro de proxy, por exemplo). */
export function lerJson(corpo: unknown): Record<string, any> | undefined {
  try {
    const json = typeof corpo === 'string' ? JSON.parse(corpo) : corpo;
    return json && typeof json === 'object' ? (json as Record<string, any>) : undefined;
  } catch {
    return undefined;
  }
}

/** A documentação e os exemplos oficiais divergem no uso de maiúsculas nos nomes dos campos. */
export function campo(objeto: any, nome: string): any {
  if (!objeto || typeof objeto !== 'object') return undefined;
  const chave = Object.keys(objeto).find((k) => k.toLowerCase() === nome.toLowerCase());
  return chave === undefined ? undefined : objeto[chave];
}

/** Aceita `erros` (lista), `erro` (objeto ou lista) e `alertas`. */
export function lerMensagens(json: any, ...campos: string[]): MensagemNfse[] {
  return campos
    .flatMap((nome) => campo(json, nome) ?? [])
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      codigo: String(campo(item, 'codigo') ?? '').trim() || 'SEM_CODIGO',
      descricao:
        [campo(item, 'descricao') || campo(item, 'mensagem'), campo(item, 'complemento')]
          .filter(Boolean)
          .join(' - ') || 'Sem descrição',
    }));
}

export interface DadosNfse {
  chaveAcesso: string;
  numeroNfse: string;
  dhAutorizacao: Date;
  valorIss: number | null;
  /** DigestValue da assinatura da DPS que originou a nota. */
  resumoDps?: string;
  infNFSe: any;
}

export function lerXml(xml: string): any {
  return parser.parse(xml);
}

/** Extrai os dados da NFS-e autorizada. Lança erro se o XML não for uma NFS-e completa. */
export function lerNfse(xml: string): DadosNfse {
  const infNFSe = lerXml(xml)?.NFSe?.infNFSe;
  const chaveAcesso = String(infNFSe?.['@Id'] || '').replace(/^NFS/, '');
  const dhAutorizacao = new Date(infNFSe?.dhProc);
  if (!/^[0-9A-Z]{50}$/.test(chaveAcesso) || !infNFSe.nNFSe || isNaN(dhAutorizacao.getTime())) {
    throw new Error('A resposta não contém uma NFS-e válida');
  }
  const iss = infNFSe.valores?.vISSQN;
  return {
    chaveAcesso,
    numeroNfse: String(infNFSe.nNFSe),
    dhAutorizacao,
    valorIss: iss === undefined ? null : Number(iss),
    resumoDps: infNFSe.DPS?.Signature?.SignedInfo?.Reference?.DigestValue,
    infNFSe,
  };
}
