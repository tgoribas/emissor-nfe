/**
 * Servidor falso da SEFIN Nacional (NFS-e, leiaute 1.02), para desenvolver e testar sem internet.
 *
 * Uso:     node scripts/servidor-falso-nfse.js [porta]          (padrão: 8444, só em 127.0.0.1)
 * Emissor: NFSE_URL_TESTE=https://127.0.0.1:8444                (recusada com NODE_ENV=production)
 *
 * Confere o certificado do cliente, a assinatura e, se houver xmllint, o XSD oficial.
 * As notas ficam na memória e somem quando o servidor para.
 *
 * O texto do serviço (ou da justificativa, no cancelamento) escolhe o que acontece:
 *   [teste:rejeitar]      recusa com E0312 (no cancelamento, E0822)
 *   [teste:municipio]     recusa com E0037, município sem convênio
 *   [teste:queda]         processa e derruba a conexão: o emissor fica sem resposta
 *   [teste:queda-antes]   derruba a conexão sem processar
 *   [teste:erro500]       responde HTTP 500 sem processar
 *   [teste:lento]         processa e responde depois de 2 segundos
 *
 * GET /_estado devolve quantos pedidos chegaram e o que foi gravado; DELETE /_estado zera tudo.
 */
const crypto = require('crypto');
const https = require('https');
const os = require('os');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { XMLParser } = require('fast-xml-parser');
const forge = require('node-forge');

const PORTA = Number(process.argv[2] || 8444);
const ESQUEMAS = path.join(__dirname, '../src/modules/nfse/schemas');
const NAMESPACE = 'http://www.sped.fazenda.gov.br/nfse';
const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const TEM_XMLLINT = spawnSync('xmllint', ['--version']).status === 0;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false });

let estado;
const zerar = () => {
  estado = { pedidos: { dps: 0, consultaDps: 0, eventos: 0 }, notas: new Map(), chavePorDps: new Map(), eventos: new Map() };
};
zerar();

const servidor = gerarCertificado();
const agora = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, '-03:00');
const compactar = (xml) => zlib.gzipSync(Buffer.from(xml)).toString('base64');
const descompactar = (base64) => zlib.gunzipSync(Buffer.from(base64, 'base64')).toString('utf8');
const semDeclaracao = (xml) => xml.replace(/^<\?xml[^>]*\?>/, '');
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Recusa extends Error {
  constructor(codigo, descricao, status = 400) {
    super(descricao);
    Object.assign(this, { codigo, descricao, status });
  }
}

function gerarCertificado() {
  const chaves = forge.pki.rsa.generateKeyPair(2048);
  const certificado = forge.pki.createCertificate();
  certificado.publicKey = chaves.publicKey;
  certificado.serialNumber = '01';
  certificado.validity.notBefore = new Date(Date.now() - 60 * 60 * 1000);
  certificado.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const nome = [{ name: 'commonName', value: 'SEFIN FALSA - SEM VALIDADE' }];
  certificado.setSubject(nome);
  certificado.setIssuer(nome);
  certificado.setExtensions([{ name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }, { type: 2, value: 'localhost' }] }]);
  certificado.sign(chaves.privateKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(chaves.privateKey), cert: forge.pki.certificateToPem(certificado) };
}

/** Assina como a SEFIN assinaria a NFS-e e o evento. O trecho já está na forma canônica. */
function assinar(trecho, tag, id) {
  const canonico = trecho.replace(`<${tag} `, `<${tag} xmlns="${NAMESPACE}" `);
  const resumo = crypto.createHash('sha1').update(canonico, 'utf8').digest('base64');
  const c14n = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
  const info =
    `<SignedInfo xmlns="${DSIG}"><CanonicalizationMethod Algorithm="${c14n}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${DSIG}rsa-sha1"></SignatureMethod><Reference URI="#${id}"><Transforms>` +
    `<Transform Algorithm="${DSIG}enveloped-signature"></Transform><Transform Algorithm="${c14n}"></Transform></Transforms>` +
    `<DigestMethod Algorithm="${DSIG}sha1"></DigestMethod><DigestValue>${resumo}</DigestValue></Reference></SignedInfo>`;
  const valor = crypto.createSign('sha1').update(info).sign(servidor.key, 'base64');
  const der = servidor.cert.replace(/-----[^-]+-----|\s/g, '');
  return (
    `<Signature xmlns="${DSIG}">${info}<SignatureValue>${valor}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${der}</X509Certificate></X509Data></KeyInfo></Signature>`
  );
}

function conferirAssinatura(xml, tag) {
  const trecho = xml.match(new RegExp(`<${tag} Id="([^"]+)">[\\s\\S]*</${tag}>`));
  const info = xml.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)?.[0];
  const certificado = xml.match(/<X509Certificate>([^<]+)</)?.[1];
  const valor = xml.match(/<SignatureValue>([^<]+)</)?.[1];
  const recusar = () => { throw new Recusa('E0714', 'Arquivo enviado com erro na assinatura.'); };
  if (!trecho || !info || !certificado || !valor || !info.includes(`URI="#${trecho[1]}"`)) recusar();
  const hash = info.includes('rsa-sha256') ? 'sha256' : 'sha1';
  const canonico = trecho[0].replace(`<${tag} `, `<${tag} xmlns="${NAMESPACE}" `);
  const resumo = crypto.createHash(hash).update(canonico, 'utf8').digest('base64');
  const chave = new crypto.X509Certificate(Buffer.from(certificado, 'base64')).publicKey;
  if (!info.includes(`<DigestValue>${resumo}<`)) recusar();
  if (!crypto.createVerify(hash).update(info, 'utf8').verify(chave, valor, 'base64')) recusar();
}

function conferirEsquema(xml, esquema) {
  if (!TEM_XMLLINT) return;
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nfse-falsa-'));
  const arquivo = path.join(pasta, 'pedido.xml');
  try {
    fs.writeFileSync(arquivo, xml);
    const saida = spawnSync('xmllint', ['--noout', '--schema', path.join(ESQUEMAS, esquema), arquivo], { encoding: 'utf8' });
    if (saida.status !== 0) {
      throw new Recusa('E1235', `Falha no esquema XML: ${saida.stderr.replaceAll(arquivo, '').split('\n')[0]}`);
    }
  } finally {
    fs.rmSync(pasta, { recursive: true });
  }
}

/** Dígito verificador da chave (módulo 11). */
function digito(chave49) {
  let soma = 0;
  let peso = 2;
  for (let i = chave49.length - 1; i >= 0; i--) {
    soma += (chave49.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

function autorizar(xmlDps) {
  const inf = parser.parse(xmlDps).DPS.infDPS;
  const numero = estado.notas.size + 1;
  const { CNPJ, CPF } = inf.prest;
  const inicio =
    `${inf.cLocEmi}2${CNPJ ? 2 : 1}${(CNPJ || CPF).padStart(14, '0')}${String(numero).padStart(13, '0')}` +
    `${inf.dhEmi.slice(2, 4)}${inf.dhEmi.slice(5, 7)}${String(numero).padStart(9, '0')}`;
  const chave = `${inicio}${digito(inicio)}`;

  const { valores, serv } = inf;
  const valor = (texto) => Number(texto || 0);
  const servico = valor(valores.vServPrest.vServ);
  const desconto = valor(valores.vDescCondIncond?.vDescIncond);
  const base = servico - desconto - valor(valores.vAjusteBC?.vAjusteBCISSQN);
  const { tribMun, tribFed } = valores.trib;
  const tributavel = tribMun.tribISSQN === '1' && inf.prest.regTrib.opSimpNac !== '2';
  const aliquota = valor(tribMun.pAliq || 5);
  const iss = Math.round(base * aliquota) / 100;
  const retido =
    valor(tribFed?.vRetCP) + valor(tribFed?.vRetIRRF) + valor(tribFed?.vRetCSLL) + (tribMun.tpRetISSQN === '2' ? iss : 0);
  const liquido = servico - desconto - valor(valores.vDescCondIncond?.vDescCond) - retido;

  const baseIbs = tributavel ? base - iss : base;
  const ibs = Math.round(baseIbs * 0.1) / 100;
  const cbs = Math.round(baseIbs * 0.9) / 100;
  const ibsCbs = !inf.IBSCBS ? '' :
    `<IBSCBS><cLocalidadeIncid>${serv.locPrest.cLocPrestacao}</cLocalidadeIncid><xLocalidadeIncid>Cidade de Teste</xLocalidadeIncid>` +
    `<valores><vBC>${baseIbs.toFixed(2)}</vBC><uf><pIBSUF>0.10</pIBSUF><pAliqEfetUF>0.10</pAliqEfetUF></uf>` +
    `<mun><pIBSMun>0.00</pIBSMun><pAliqEfetMun>0.00</pAliqEfetMun></mun><fed><pCBS>0.90</pCBS><pAliqEfetCBS>0.90</pAliqEfetCBS></fed></valores>` +
    `<totCIBS><vTotNF>${liquido.toFixed(2)}</vTotNF><gIBS><vIBSTot>${ibs.toFixed(2)}</vIBSTot><gIBSUFTot><vIBSUF>${ibs.toFixed(2)}</vIBSUF></gIBSUFTot>` +
    `<gIBSMunTot><vIBSMun>0.00</vIBSMun></gIBSMunTot></gIBS><gCBS><vCBS>${cbs.toFixed(2)}</vCBS></gCBS></totCIBS></IBSCBS>`;

  const conteudo =
    `<infNFSe Id="NFS${chave}"><xLocEmi>Cidade de Teste</xLocEmi><xLocPrestacao>Cidade de Teste</xLocPrestacao><nNFSe>${numero}</nNFSe>` +
    (tributavel ? `<cLocIncid>${inf.cLocEmi}</cLocIncid><xLocIncid>Cidade de Teste</xLocIncid>` : '') +
    `<xTribNac>Serviço de teste ${serv.cServ.cTribNac}</xTribNac><verAplic>SEFIN-FALSA</verAplic><ambGer>2</ambGer><tpEmis>1</tpEmis>` +
    `<cStat>100</cStat><dhProc>${agora()}</dhProc><nDFSe>${numero}</nDFSe>` +
    `<emit>${CNPJ ? `<CNPJ>${CNPJ}</CNPJ>` : `<CPF>${CPF}</CPF>`}<xNome>EMPRESA DE TESTE LTDA</xNome><enderNac><xLgr>Rua de Teste</xLgr><nro>100</nro>` +
    `<xBairro>Centro</xBairro><cMun>${inf.cLocEmi}</cMun><UF>SP</UF><CEP>01001000</CEP></enderNac></emit>` +
    `<valores>${tributavel ? `<vBC>${base.toFixed(2)}</vBC><pAliqAplic>${aliquota.toFixed(2)}</pAliqAplic><vISSQN>${iss.toFixed(2)}</vISSQN>` : ''}` +
    `<vTotalRet>${retido.toFixed(2)}</vTotalRet><vLiq>${liquido.toFixed(2)}</vLiq></valores>${ibsCbs}` +
    // Namespace repetido, como na concatenação de documentos já assinados
    `${semDeclaracao(xmlDps)}</infNFSe>`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?><NFSe xmlns="${NAMESPACE}" versao="1.02">${conteudo}` +
    `${assinar(conteudo, 'infNFSe', `NFS${chave}`)}</NFSe>`;
  estado.notas.set(chave, { xml, idDps: inf['@Id'] });
  estado.chavePorDps.set(inf['@Id'], chave);
  return { chave, xml };
}

function registrarEvento(xmlPedido, chave) {
  const conteudo =
    `<infEvento Id="EVT${chave}101101001"><verAplic>SEFIN-FALSA</verAplic><ambGer>2</ambGer><nSeqEvento>1</nSeqEvento>` +
    `<dhProc>${agora()}</dhProc><nDFSe>${estado.eventos.size + 1}</nDFSe>${semDeclaracao(xmlPedido)}</infEvento>`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?><evento xmlns="${NAMESPACE}" versao="1.02">${conteudo}` +
    `${assinar(conteudo, 'infEvento', `EVT${chave}101101001`)}</evento>`;
  estado.eventos.set(chave, xml);
  return xml;
}

/** Simula as falhas pedidas no texto. Devolve depois de processar, se for o caso. */
async function comCenario(texto, rejeicao, processar) {
  const cenario = texto.match(/\[teste:([a-z0-9-]+)\]/)?.[1];
  if (cenario === 'queda-antes') return { derrubar: true };
  if (cenario === 'erro500') return { status: 500, corpo: {} };
  if (cenario === 'rejeitar') throw rejeicao;
  if (cenario === 'municipio') {
    throw new Recusa('E0037', 'O código do município emissor informado na DPS não existe no cadastro de convênio municipal.');
  }
  const corpo = processar();
  if (cenario === 'lento') await esperar(2000);
  return cenario === 'queda' ? { derrubar: true } : { status: 201, corpo };
}

async function atender(metodo, caminho, corpo) {
  let partes;
  if (metodo === 'POST' && caminho === '/nfse') {
    estado.pedidos.dps++;
    const xml = descompactar(corpo.dpsXmlGZipB64);
    conferirEsquema(xml, 'DPS_v1.02.xsd');
    conferirAssinatura(xml, 'infDPS');
    const inf = parser.parse(xml).DPS.infDPS;
    if (estado.chavePorDps.has(inf['@Id'])) {
      throw new Recusa('E0014', 'Conjunto de Série, Número, Código do Município Emissor e CNPJ/CPF informado nesta DPS já existe em uma NFS-e gerada a partir de uma DPS enviada anteriormente.');
    }
    const rejeicao = new Recusa('E0312', 'O código de tributação nacional informado não está administrado pelo município na competência.');
    return comCenario(inf.serv.cServ.xDescServ, rejeicao, () => {
      const nota = autorizar(xml);
      return { idDps: inf['@Id'], chaveAcesso: nota.chave, nfseXmlGZipB64: compactar(nota.xml), alertas: null };
    });
  }
  if ((partes = caminho.match(/^\/dps\/(\w+)$/)) && ['GET', 'HEAD'].includes(metodo)) {
    estado.pedidos.consultaDps++;
    const chaveAcesso = estado.chavePorDps.get(partes[1]);
    if (!chaveAcesso) throw new Recusa('E2220', 'DPS não encontrada.', 404);
    return { status: 200, corpo: { idDps: partes[1], chaveAcesso } };
  }
  if ((partes = caminho.match(/^\/nfse\/(\w{50})$/)) && metodo === 'GET') {
    const nota = estado.notas.get(partes[1]);
    if (!nota) throw new Recusa('E2221', 'NFS-e não encontrada.', 404);
    return { status: 200, corpo: { chaveAcesso: partes[1], nfseXmlGZipB64: compactar(nota.xml) } };
  }
  if ((partes = caminho.match(/^\/nfse\/(\w{50})\/eventos$/)) && metodo === 'POST') {
    estado.pedidos.eventos++;
    const chave = partes[1];
    const xml = descompactar(corpo.pedidoRegistroEventoXmlGZipB64);
    conferirEsquema(xml, 'pedRegEvento_v1.02.xsd');
    conferirAssinatura(xml, 'infPedReg');
    if (!estado.notas.has(chave)) throw new Recusa('E2221', 'NFS-e não encontrada.', 404);
    if (estado.eventos.has(chave)) throw new Recusa('E0840', 'O evento já está vinculado à NFS-e.');
    const rejeicao = new Recusa('E0822', 'O prazo para o cancelamento da NFS-e no município foi excedido.');
    const motivo = parser.parse(xml).pedRegEvento.infPedReg.e101101.xMotivo;
    return comCenario(motivo, rejeicao, () => ({ eventoXmlGZipB64: compactar(registrarEvento(xml, chave)) }));
  }
  if ((partes = caminho.match(/^\/nfse\/(\w{50})\/eventos\/101101\/1$/)) && metodo === 'GET') {
    const evento = estado.eventos.get(partes[1]);
    if (!evento) throw new Recusa('E2222', 'Evento não encontrado.', 404);
    return { status: 200, corpo: { eventoXmlGZipB64: compactar(evento) } };
  }
  throw new Recusa('E9999', 'Caminho desconhecido no servidor falso.', 404);
}

https
  .createServer({ ...servidor, requestCert: true, rejectUnauthorized: false }, async (req, res) => {
    const responder = (status, corpo) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(corpo));
    };
    const comum = { tipoAmbiente: 2, versaoAplicativo: 'SEFIN-FALSA', dataHoraProcessamento: agora() };
    try {
      if (req.url === '/_estado') {
        if (req.method === 'DELETE') zerar();
        const { pedidos, chavePorDps, eventos } = estado;
        return responder(200, { pedidos, notas: Object.fromEntries(chavePorDps), canceladas: [...eventos.keys()] });
      }
      if (!req.socket.getPeerCertificate()?.raw) return responder(403, {});
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const texto = Buffer.concat(partes).toString('utf8');
      const resultado = await atender(req.method, req.url, texto ? JSON.parse(texto) : {});
      console.log(`${req.method} ${req.url.slice(0, 40)} -> ${resultado.derrubar ? 'conexão derrubada' : resultado.status}`);
      if (resultado.derrubar) return req.socket.destroy();
      return responder(resultado.status, { ...comum, ...resultado.corpo });
    } catch (erro) {
      if (!(erro instanceof Recusa)) {
        console.error(erro);
        return responder(500, comum);
      }
      console.log(`${req.method} ${req.url.slice(0, 40)} -> ${erro.status} ${erro.codigo}`);
      const { codigo, descricao, status } = erro;
      // Como no swagger: `erros` na emissão, `erro` nas demais operações
      const corpo = req.url === '/nfse' ? { erros: [{ codigo, descricao }] } : { erro: { codigo, descricao } };
      return responder(status, { ...comum, ...corpo });
    }
  })
  .listen(PORTA, '127.0.0.1', () => {
    console.log(`SEFIN falsa em https://127.0.0.1:${PORTA} (XSD ${TEM_XMLLINT ? 'conferido' : 'não conferido: falta xmllint'})`);
  });
