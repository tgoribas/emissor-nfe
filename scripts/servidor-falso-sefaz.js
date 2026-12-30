/**
 * Servidor falso da SEFAZ (NF-e e NFC-e 4.00), para desenvolver e testar sem transmitir nada.
 *
 * Uso:     node scripts/servidor-falso-sefaz.js [porta]         (padrão: 8443, só em 127.0.0.1)
 * Emissor: SEFAZ_URL_TESTE=https://127.0.0.1:8443               (recusada com NODE_ENV=production)
 *
 * Confere o certificado do cliente, o hash da assinatura e a posição de infNFeSupl. Com
 * XSD_NFE=/pasta/com/nfe_v4.00.xsd (pacote de schemas do Portal da NF-e) e xmllint, confere também o XSD.
 * As notas ficam na memória e somem quando o servidor para.
 *
 * Um texto em qualquer campo da nota (informacoesComplementares, por exemplo) escolhe o que acontece:
 *   [teste:rejeitar]      rejeita com 778
 *   [teste:denegar]       denega com 302
 *   [teste:alerta]        autoriza com 120 e uma mensagem (NT 2026.002)
 *   [teste:queda]         autoriza e derruba a conexão: o emissor fica sem resposta
 *   [teste:ilegivel]      autoriza e responde com uma página HTML
 *   [teste:processando]   autoriza, mas responde 105 (lote em processamento)
 *   [teste:queda-antes]   derruba a conexão sem processar, só na primeira tentativa de cada nota
 *   [teste:erro500]       responde HTTP 500 sem processar, só na primeira tentativa de cada nota
 *   [teste:lento]         autoriza depois de 2 segundos
 *
 * GET /_estado devolve quantos pedidos chegaram e a situação das notas; DELETE /_estado zera tudo.
 * POST /_estado {"consultaForaDoAr": true} derruba as consultas até receber false.
 */
const crypto = require('crypto');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const forge = require('node-forge');

const PORTA = Number(process.argv[2] || 8443);
const NAMESPACE = 'http://www.portalfiscal.inf.br/nfe';
const XSD_NFE = process.env.XSD_NFE;
const NAO_CONSTA = ['217', 'Rejeição: NF-e não consta na base de dados da SEFAZ'];

let estado;
const zerar = () => {
  estado = { pedidos: {}, notas: new Map(), tentativas: new Map(), inutilizadas: [], consultaForaDoAr: false };
};
zerar();

const agora = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, '-03:00');
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tag = (xml, nome) => xml.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([^<]*)</${nome}>`))?.[1];
const grupo = (xml, nome) => xml.match(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`))?.[0];
/** SP usa 17 dígitos na NFC-e, o que não cabe em um número do JavaScript. */
const gerarProtocolo = (chave) => {
  const digitos = chave?.startsWith('35') && chave.slice(20, 22) === '65' ? 16 : 14;
  return `1${String(crypto.randomInt(1e12)).padStart(digitos, '3')}`;
};

/** Hash da parte assinada, na forma canônica. */
function hashConfere(xml, nome, pai) {
  const assinado = grupo(xml, nome);
  if (!assinado) return false;
  const namespace = xml.match(new RegExp(`<${pai}\\s[^>]*xmlns="([^"]+)"`))?.[1];
  const canonico = assinado
    .replace(`<${nome} `, `<${nome} xmlns="${namespace}" `)
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
  return crypto.createHash('sha1').update(canonico, 'utf8').digest('base64') === tag(xml, 'DigestValue');
}

function erroDoEsquema(nfe) {
  if (!XSD_NFE) return undefined;
  const arquivo = path.join(os.tmpdir(), `nfe-falsa-${process.pid}.xml`);
  fs.writeFileSync(arquivo, nfe);
  const { status, stderr } = spawnSync('xmllint', ['--noout', '--schema', path.join(XSD_NFE, 'nfe_v4.00.xsd'), arquivo]);
  fs.unlinkSync(arquivo);
  return status === 0 ? undefined : stderr.toString().split('\n')[0].slice(-200);
}

/** Recusas que a SEFAZ faria antes de olhar o cenário pedido no texto. */
function recusar(nfe, chave) {
  const modelo = chave.slice(20, 22);
  const esquema = erroDoEsquema(nfe);
  if (esquema) return ['225', `Rejeição: Falha no Schema XML do lote de NFe: ${esquema.replace(/[<>&]/g, ' ')}`];
  if (!hashConfere(nfe, 'infNFe', 'NFe')) return ['297', 'Rejeição: Assinatura difere do calculado'];
  if (modelo === '65' && !/<\/infNFe><infNFeSupl><qrCode>.*<\/infNFeSupl><Signature/.test(nfe)) {
    return ['394', 'Rejeição: Nota Fiscal sem a informação do QR-Code'];
  }
  if (estado.notas.has(chave)) return ['204', 'Rejeição: Duplicidade de NF-e'];
  const numeracao = chave.slice(6, 34);
  const mesmoNumero = [...estado.notas.keys()].find((outra) => outra.slice(6, 34) === numeracao);
  if (mesmoNumero) {
    return ['539', `Rejeição: Duplicidade de NF-e com diferença na Chave de Acesso [chNFe: ${mesmoNumero}]`];
  }
  const numero = Number(chave.slice(25, 34));
  const inutilizada = estado.inutilizadas.some(
    (f) => f.serie === numeracao.slice(0, 19) && numero >= f.inicio && numero <= f.fim,
  );
  return inutilizada ? ['206', 'Rejeição: NF-e já está inutilizada na Base de Dados da SEFAZ'] : undefined;
}

function protocolar(nfe, chave, cStat, xMotivo, extra = '') {
  const protocolo =
    `<protNFe versao="4.00"><infProt><tpAmb>${tag(nfe, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
    `<chNFe>${chave}</chNFe><dhRecbto>${agora()}</dhRecbto><nProt>${gerarProtocolo(chave)}</nProt>` +
    `<digVal>${tag(nfe, 'DigestValue')}</digVal><cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo>${extra}</infProt></protNFe>`;
  estado.notas.set(chave, { protocolo, cStat, xMotivo, cancelamento: undefined });
  return protocolo;
}

const rejeitar = (nfe, chave, cStat, xMotivo) =>
  `<protNFe versao="4.00"><infProt><tpAmb>${tag(nfe, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
  `<chNFe>${chave}</chNFe><dhRecbto>${agora()}</dhRecbto><cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo></infProt></protNFe>`;

const retornoLote = (nfe, cStat, xMotivo, protocolo = '') =>
  `<retEnviNFe versao="4.00" xmlns="${NAMESPACE}"><tpAmb>${tag(nfe, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
  `<cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo><cUF>${tag(nfe, 'cUF')}</cUF><dhRecbto>${agora()}</dhRecbto>${protocolo}</retEnviNFe>`;

async function autorizar(xml) {
  const nfe = grupo(xml, 'NFe');
  const chave = nfe.match(/Id="NFe(\d{44})"/)[1];
  const cenario = (nome) => nfe.includes(`[teste:${nome}]`);
  const tentativa = (estado.tentativas.get(chave) || 0) + 1;
  estado.tentativas.set(chave, tentativa);
  const lote = (protocolo) => ({ xml: retornoLote(nfe, '104', 'Lote processado', protocolo) });

  if (tentativa === 1 && cenario('queda-antes')) return { derrubar: true };
  if (tentativa === 1 && cenario('erro500')) return { status: 500, xml: 'erro' };
  const recusa = recusar(nfe, chave);
  if (recusa) return lote(rejeitar(nfe, chave, ...recusa));
  if (cenario('rejeitar')) return lote(rejeitar(nfe, chave, '778', 'Rejeição: Informado NCM inexistente [nItem:1]'));
  if (cenario('denegar')) {
    return lote(protocolar(nfe, chave, '302', 'Uso Denegado: Irregularidade fiscal do destinatário'));
  }
  if (cenario('lento')) await esperar(2000);

  const protocolo = cenario('alerta')
    ? protocolar(nfe, chave, '120', 'Autorizado o uso da NF-e, com alerta', '<cMsg>1</cMsg><xMsg>Alerta de teste</xMsg>')
    : protocolar(nfe, chave, '100', 'Autorizado o uso da NF-e');
  if (cenario('queda')) return { derrubar: true };
  if (cenario('ilegivel')) return { xml: '<html><body>Manutenção</body></html>', semEnvelope: true };
  if (cenario('processando')) return { xml: retornoLote(nfe, '105', 'Lote em processamento') };
  return lote(protocolo);
}

function consultar(xml) {
  if (estado.consultaForaDoAr) return { derrubar: true };
  const chave = tag(xml, 'chNFe');
  const nota = estado.notas.get(chave);
  const [cStat, xMotivo] = !nota
    ? NAO_CONSTA
    : nota.cancelamento
      ? ['101', 'Cancelamento de NF-e homologado']
      : [nota.cStat, nota.xMotivo];
  return {
    xml:
      `<retConsSitNFe versao="4.00" xmlns="${NAMESPACE}"><tpAmb>${tag(xml, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
      `<cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo><cUF>${chave.slice(0, 2)}</cUF><dhRecbto>${agora()}</dhRecbto>` +
      `<chNFe>${chave}</chNFe>${nota ? nota.protocolo + (nota.cancelamento || '') : ''}</retConsSitNFe>`,
  };
}

function registrarEvento(xml) {
  const evento = grupo(xml, 'evento');
  const chave = tag(evento, 'chNFe');
  const tpEvento = tag(evento, 'tpEvento');
  const nota = estado.notas.get(chave);
  let resultado = ['135', 'Evento registrado e vinculado a NF-e'];
  if (!hashConfere(evento, 'infEvento', 'evento')) resultado = ['297', 'Rejeição: Assinatura difere do calculado'];
  else if (!nota) resultado = NAO_CONSTA;
  else if (nota.cancelamento) resultado = ['573', 'Rejeição: Duplicidade de Evento'];

  const [cStat, xMotivo] = resultado;
  const protocolo = cStat === '135' ? `<nProt>${gerarProtocolo(chave)}</nProt>` : '';
  const retorno =
    `<retEvento versao="1.00"><infEvento><tpAmb>${tag(evento, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
    `<cOrgao>${tag(evento, 'cOrgao')}</cOrgao><cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo><chNFe>${chave}</chNFe>` +
    `<tpEvento>${tpEvento}</tpEvento><nSeqEvento>${tag(evento, 'nSeqEvento')}</nSeqEvento>` +
    `<dhRegEvento>${agora()}</dhRegEvento>${protocolo}</infEvento></retEvento>`;
  if (cStat === '135' && tpEvento === '110111') {
    nota.cancelamento = `<procEventoNFe versao="1.00">${evento}${retorno}</procEventoNFe>`;
  }
  return {
    // Na justificativa do cancelamento, [teste:queda] registra o evento e derruba a conexão
    derrubar: evento.includes('[teste:queda]'),
    xml:
      `<retEnvEvento versao="1.00" xmlns="${NAMESPACE}"><idLote>1</idLote><tpAmb>${tag(evento, 'tpAmb')}</tpAmb>` +
      `<verAplic>FALSA-1.0</verAplic><cOrgao>${tag(evento, 'cOrgao')}</cOrgao><cStat>128</cStat>` +
      `<xMotivo>Lote de Evento Processado</xMotivo>${retorno}</retEnvEvento>`,
  };
}

function inutilizar(xml) {
  const ler = (nome) => tag(xml, nome);
  const inicio = Number(ler('nNFIni'));
  const fim = Number(ler('nNFFin'));
  const serie = ler('CNPJ') + ler('mod') + ler('serie').padStart(3, '0');
  const usada = [...estado.notas.keys()].some(
    (chave) => chave.slice(6, 25) === serie && Number(chave.slice(25, 34)) >= inicio && Number(chave.slice(25, 34)) <= fim,
  );
  const repetida = estado.inutilizadas.some((f) => f.serie === serie && inicio <= f.fim && fim >= f.inicio);
  let resultado = ['102', 'Inutilização de número homologado'];
  if (!hashConfere(xml, 'infInut', 'inutNFe')) resultado = ['297', 'Rejeição: Assinatura difere do calculado'];
  else if (usada) resultado = ['241', 'Rejeição: Um número da faixa já foi utilizado'];
  else if (repetida) resultado = ['256', 'Rejeição: Uma NF-e da faixa já está inutilizada na Base de dados da SEFAZ'];
  else estado.inutilizadas.push({ serie, inicio, fim });

  const [cStat, xMotivo] = resultado;
  const dados = ['ano', 'CNPJ', 'mod', 'serie', 'nNFIni', 'nNFFin'].map((n) => `<${n}>${ler(n)}</${n}>`).join('');
  return {
    xml:
      `<retInutNFe versao="4.00" xmlns="${NAMESPACE}"><infInut><tpAmb>${ler('tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
      `<cStat>${cStat}</cStat><xMotivo>${xMotivo}</xMotivo><cUF>${ler('cUF')}</cUF>${cStat === '102' ? dados : ''}` +
      `<dhRecbto>${agora()}</dhRecbto>${cStat === '102' ? `<nProt>${gerarProtocolo()}</nProt>` : ''}</infInut></retInutNFe>`,
  };
}

const situarServico = (xml) => ({
  xml:
    `<retConsStatServ versao="4.00" xmlns="${NAMESPACE}"><tpAmb>${tag(xml, 'tpAmb')}</tpAmb><verAplic>FALSA-1.0</verAplic>` +
    `<cStat>107</cStat><xMotivo>Serviço em Operação</xMotivo><cUF>${tag(xml, 'cUF')}</cUF><dhRecbto>${agora()}</dhRecbto></retConsStatServ>`,
});

const SERVICOS = {
  NFeAutorizacao4: autorizar,
  NFeConsultaProtocolo4: consultar,
  NFeRecepcaoEvento4: registrarEvento,
  NFeInutilizacao4: inutilizar,
  NFeStatusServico4: situarServico,
};

const envelope = (servico, xml) =>
  '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>' +
  `<nfeResultMsg xmlns="${NAMESPACE}/wsdl/${servico}">${xml}</nfeResultMsg></soap:Body></soap:Envelope>`;

function gerarCertificado() {
  const chaves = forge.pki.rsa.generateKeyPair(2048);
  const certificado = forge.pki.createCertificate();
  certificado.publicKey = chaves.publicKey;
  certificado.serialNumber = '01';
  certificado.validity.notBefore = new Date(Date.now() - 60 * 60 * 1000);
  certificado.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const nome = [{ name: 'commonName', value: 'SEFAZ FALSA - SEM VALIDADE' }];
  certificado.setSubject(nome);
  certificado.setIssuer(nome);
  certificado.sign(chaves.privateKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(chaves.privateKey), cert: forge.pki.certificateToPem(certificado) };
}

function atenderEstado(req, corpo) {
  if (req.method === 'DELETE') zerar();
  if (req.method === 'POST') estado.consultaForaDoAr = JSON.parse(corpo).consultaForaDoAr === true;
  const { pedidos, notas, inutilizadas } = estado;
  return {
    pedidos,
    inutilizadas,
    notas: Object.fromEntries([...notas].map(([chave, n]) => [chave, n.cancelamento ? '101' : n.cStat])),
  };
}

https
  .createServer({ ...gerarCertificado(), requestCert: true, rejectUnauthorized: false }, async (req, res) => {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    const corpo = Buffer.concat(partes).toString('utf8');
    if (req.url === '/_estado') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(atenderEstado(req, corpo)));
    }

    const servico = req.url.slice(1);
    if (!req.socket.getPeerCertificate()?.raw || !SERVICOS[servico]) return res.writeHead(403).end();
    estado.pedidos[servico] = (estado.pedidos[servico] || 0) + 1;
    try {
      const { status = 200, xml, derrubar, semEnvelope } = await SERVICOS[servico](corpo);
      console.log(`${servico} -> ${derrubar ? 'conexão derrubada' : `${status} ${tag(xml.split('<protNFe').pop(), 'cStat') || ''}`}`);
      if (derrubar) return req.socket.destroy();
      res.writeHead(status, { 'Content-Type': 'application/soap+xml; charset=utf-8' });
      return res.end(semEnvelope ? xml : envelope(servico, xml));
    } catch (erro) {
      console.error(erro);
      return res.writeHead(500).end();
    }
  })
  .listen(PORTA, '127.0.0.1', () => {
    console.log(`SEFAZ falsa em https://127.0.0.1:${PORTA} (XSD ${XSD_NFE ? 'conferido' : 'não conferido: defina XSD_NFE'})`);
  });
