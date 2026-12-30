import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import axios from 'axios';
import * as https from 'https';
import { MensagemNfse } from '../entity/nota-servico.entity';
import { urlDeTeste, urlSefin } from '../util/ambiente-nfse.util';
import { EVENTO_CANCELAMENTO } from '../util/id-nfse.util';
import { campo, compactar, descompactar, lerJson, lerMensagens, lerNfse } from '../util/nfse-retorno.util';

export interface CredenciaisNfse {
  certPem: string;
  keyPem: string;
}

/** Não sabemos se a SEFIN processou o pedido: só uma consulta decide. */
export type Inconclusivo = { tipo: 'INCONCLUSIVO'; mensagens: MensagemNfse[] };
export type Rejeitado = { tipo: 'REJEITADO'; mensagens: MensagemNfse[] };

export type ResultadoXml = { tipo: 'OK'; xml: string; mensagens: MensagemNfse[] };
export type ResultadoConsultaDps = { tipo: 'LOCALIZADA'; chaveAcesso: string } | { tipo: 'NAO_LOCALIZADA' };

const TEMPO_LIMITE_MS = 45_000;

/** API da SEFIN Nacional: JSON com o XML em GZip e Base64, por TLS com o certificado do emitente. */
@Injectable()
export class NfseClientService implements OnModuleInit {
  private readonly logger = new Logger(NfseClientService.name);

  onModuleInit() {
    const url = urlDeTeste();
    if (url) this.logger.warn(`NFSE_URL_TESTE ativa: a NFS-e vai para ${url}, e não para o sistema nacional`);
  }

  /** POST /nfse */
  async enviarDps(
    xmlDps: string,
    ambiente: '1' | '2',
    cred: CredenciaisNfse,
  ): Promise<ResultadoXml | Rejeitado | Inconclusivo> {
    const resposta = await this.requisitar('POST', '/nfse', ambiente, cred, { dpsXmlGZipB64: compactar(xmlDps) });
    return this.interpretarEnvio(resposta, 'nfseXmlGZipB64', lerNfse);
  }

  /** GET /dps/{id}: diz se a DPS já virou NFS-e. */
  async consultarDps(
    idDps: string,
    ambiente: '1' | '2',
    cred: CredenciaisNfse,
  ): Promise<ResultadoConsultaDps | Inconclusivo> {
    const resposta = await this.requisitar('GET', `/dps/${idDps}`, ambiente, cred);
    if ('tipo' in resposta) return resposta;
    const chaveAcesso = campo(resposta.json, 'chaveAcesso');
    if (resposta.status === 200 && /^[0-9A-Z]{50}$/.test(chaveAcesso || '')) {
      return { tipo: 'LOCALIZADA', chaveAcesso };
    }
    // Um 404 com página HTML é endereço errado ou proxy, e não a SEFIN dizendo que a DPS não existe
    if (resposta.status === 404 && (resposta.json || !resposta.corpo)) return { tipo: 'NAO_LOCALIZADA' };
    return this.inconclusivo(resposta);
  }

  /** GET /nfse/{chave} */
  async baixarNfse(
    chaveAcesso: string,
    ambiente: '1' | '2',
    cred: CredenciaisNfse,
  ): Promise<ResultadoXml | Inconclusivo> {
    const resposta = await this.requisitar('GET', `/nfse/${chaveAcesso}`, ambiente, cred);
    if ('tipo' in resposta) return resposta;
    const xml = this.lerXmlCompactado(campo(resposta.json, 'nfseXmlGZipB64'), lerNfse);
    return resposta.status === 200 && xml ? { tipo: 'OK', xml, mensagens: [] } : this.inconclusivo(resposta);
  }

  /** POST /nfse/{chave}/eventos */
  async enviarEvento(
    chaveAcesso: string,
    xmlPedido: string,
    ambiente: '1' | '2',
    cred: CredenciaisNfse,
  ): Promise<ResultadoXml | Rejeitado | Inconclusivo> {
    const resposta = await this.requisitar('POST', `/nfse/${chaveAcesso}/eventos`, ambiente, cred, {
      pedidoRegistroEventoXmlGZipB64: compactar(xmlPedido),
    });
    return this.interpretarEnvio(resposta, 'eventoXmlGZipB64', exigirCancelamento);
  }

  /** GET /nfse/{chave}/eventos/101101/1 */
  async consultarCancelamento(
    chaveAcesso: string,
    ambiente: '1' | '2',
    cred: CredenciaisNfse,
  ): Promise<ResultadoXml | { tipo: 'NAO_LOCALIZADO' } | Inconclusivo> {
    const caminho = `/nfse/${chaveAcesso}/eventos/${EVENTO_CANCELAMENTO}/1`;
    const resposta = await this.requisitar('GET', caminho, ambiente, cred);
    if ('tipo' in resposta) return resposta;
    if (resposta.status === 404 && (resposta.json || !resposta.corpo)) return { tipo: 'NAO_LOCALIZADO' };
    // O swagger traz eventoXmlGZipB64; há relatos de resposta com a lista eventos[].arquivoXml
    const compactado =
      campo(resposta.json, 'eventoXmlGZipB64') ?? campo(campo(resposta.json, 'eventos')?.[0], 'arquivoXml');
    const xml = this.lerXmlCompactado(compactado, exigirCancelamento);
    return resposta.status === 200 && xml ? { tipo: 'OK', xml, mensagens: [] } : this.inconclusivo(resposta);
  }

  private interpretarEnvio(
    resposta: Resposta | Inconclusivo,
    campoXml: string,
    conferir: (xml: string) => unknown,
  ): ResultadoXml | Rejeitado | Inconclusivo {
    if ('tipo' in resposta) return resposta;
    if (resposta.status >= 200 && resposta.status < 300) {
      const xml = this.lerXmlCompactado(campo(resposta.json, campoXml), conferir);
      if (xml) return { tipo: 'OK', xml, mensagens: lerMensagens(resposta.json, 'alertas') };
      return this.inconclusivo(resposta);
    }
    // Só é rejeição quando a própria SEFIN explica o motivo; 5xx e páginas de proxy não provam nada
    const mensagens = lerMensagens(resposta.json, 'erros', 'erro');
    if (resposta.status >= 400 && resposta.status < 500 && mensagens.length) {
      return { tipo: 'REJEITADO', mensagens };
    }
    return this.inconclusivo(resposta);
  }

  private lerXmlCompactado(base64: unknown, conferir: (xml: string) => unknown): string | undefined {
    if (typeof base64 !== 'string' || !base64) return undefined;
    try {
      const xml = descompactar(base64);
      conferir(xml);
      return xml;
    } catch (erro) {
      this.logger.warn(`XML da resposta da SEFIN ilegível: ${erro.message}`);
      return undefined;
    }
  }

  private inconclusivo({ status, json }: Resposta): Inconclusivo {
    return {
      tipo: 'INCONCLUSIVO',
      mensagens: [
        { codigo: `HTTP_${status}`, descricao: `Resposta inesperada do Sistema Nacional NFS-e (HTTP ${status})` },
        ...lerMensagens(json, 'erros', 'erro'),
      ],
    };
  }

  private async requisitar(
    metodo: 'GET' | 'POST',
    caminho: string,
    ambiente: '1' | '2',
    { certPem, keyPem }: CredenciaisNfse,
    corpo?: Record<string, string>,
  ): Promise<Resposta | Inconclusivo> {
    // O servidor falso usa certificado autoassinado; o oficial é sempre verificado
    const agente = new https.Agent({
      cert: certPem,
      key: keyPem,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: !urlDeTeste(),
    });
    try {
      const { status, data } = await axios.request({
        method: metodo,
        url: `${urlSefin(ambiente)}${caminho}`,
        data: corpo,
        httpsAgent: agente,
        // `timeout` conta só a inatividade; o sinal limita a duração total, da qual a trava depende
        timeout: TEMPO_LIMITE_MS,
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
        maxRedirects: 0,
        headers: { Accept: 'application/json' },
        responseType: 'text',
        transformResponse: (texto) => texto,
        validateStatus: () => true,
      });
      return { status, corpo: data || '', json: lerJson(data) };
    } catch (erro) {
      this.logger.warn(`${metodo} ${caminho.replace(/\d{20,}/g, '…')} falhou: ${erro.code || erro.message}`);
      return {
        tipo: 'INCONCLUSIVO',
        mensagens: [
          {
            codigo: 'FALHA_COMUNICACAO',
            descricao: `Sem resposta do Sistema Nacional NFS-e (${erro.code || erro.message})`,
          },
        ],
      };
    } finally {
      agente.destroy();
    }
  }
}

interface Resposta {
  status: number;
  corpo: string;
  json?: Record<string, any>;
}

function exigirCancelamento(xml: string): void {
  if (!/<(\w+:)?e101101[\s>]/.test(xml)) throw new Error('A resposta não contém o evento de cancelamento');
}
