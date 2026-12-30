import { XMLParser } from 'fast-xml-parser';

// Dependências também usadas pelo nfe-danfe-pdf; não publicam tipos
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

/**
 * DANFE NFC-e em cupom de 80 mm, conforme o Manual de Padrões do DANFE NFC-e e QR Code 6.1.
 * O nfe-danfe-pdf também gera cupom, mas corta a descrição dos itens, usa página de altura fixa,
 * falha em nota sem infAdic e não imprime os textos de homologação nem os tributos.
 */
const MM = 72 / 25.4;
const LARGURA_PAGINA = 80 * MM;
const MARGEM = 4 * MM;
const LARGURA = LARGURA_PAGINA - 2 * MARGEM;
/** O mínimo do manual é 25 mm. */
const LADO_QR = 38 * MM;
/** Altura da folha usada só para medir o conteúdo (limite do formato PDF). */
const ALTURA_RASCUNHO = 14400;

const FORMAS_PAGAMENTO = {
  '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartão de Crédito', '04': 'Cartão de Débito', '05': 'Crédito Loja',
  '10': 'Vale Alimentação', '11': 'Vale Refeição', '12': 'Vale Presente', '13': 'Vale Combustível',
  '15': 'Boleto Bancário', '16': 'Depósito Bancário', '17': 'PIX', '18': 'Transferência/Carteira Digital',
  '19': 'Fidelidade/Cashback', '20': 'PIX Estático', '21': 'Crédito em Loja',
};

const parser = new XMLParser({
  parseTagValue: false, // protocolo, chave e códigos com zero à esquerda ficam como texto
  removeNSPrefix: true,
  isArray: (nome) => ['det', 'detPag', 'cMsg', 'xMsg'].includes(nome),
});

const numero = (valor: string | undefined, casas = 2, maximo = casas) =>
  Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: maximo });
const dataHora = (iso: string) => iso.replace(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d:\d\d).*$/, '$3/$2/$1 $4');
const mascararCnpj = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
const mascararCpf = (cpf: string) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
const endereco = (e: any) =>
  [e.xLgr, e.nro, e.xCpl, e.xBairro, `${e.xMun}-${e.UF}`].filter(Boolean).join(', ');

export async function gerarCupomNfce(xml: string, cancelada = false): Promise<Buffer> {
  const lido = parser.parse(xml);
  const nfe = lido.nfeProc?.NFe || lido.NFe;
  const protocolo = lido.nfeProc?.protNFe?.infProt;
  const qrCode = await QRCode.toBuffer(nfe.infNFeSupl.qrCode, { errorCorrectionLevel: 'M', scale: 8 });

  const rascunho = new PDFDocument({ size: [LARGURA_PAGINA, ALTURA_RASCUNHO], margin: MARGEM });
  let coube = true;
  rascunho.on('pageAdded', () => (coube = false));
  desenhar(rascunho, nfe, protocolo, qrCode, cancelada);
  // Cupom com centenas de itens não cabe em uma página PDF: sai em várias, do tamanho máximo
  const altura = coube ? rascunho.y + MARGEM : ALTURA_RASCUNHO;

  // Margem inferior zero: a página já tem o tamanho do conteúdo, e o pdfkit não deve abrir outra
  const margins = { top: MARGEM, left: MARGEM, right: MARGEM, bottom: 0 };
  const doc = new PDFDocument({ size: [LARGURA_PAGINA, altura], margins });
  const partes: Buffer[] = [];
  const pronto = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  desenhar(doc, nfe, protocolo, qrCode, cancelada);
  doc.end();
  return pronto;
}

function desenhar(doc: any, nfe: any, protocolo: any, qrCode: Buffer, cancelada: boolean): void {
  const { ide, emit, dest, det, total, pag, infAdic } = nfe.infNFe;
  cabecalho(doc, emit);
  if (cancelada) texto(doc, 'NFC-e CANCELADA - SEM VALOR FISCAL', { tamanho: 9, negrito: true });
  separador(doc);
  itens(doc, det);
  separador(doc);
  totais(doc, det, total, pag);
  separador(doc);
  consulta(doc, nfe, qrCode);
  consumidor(doc, dest);
  identificacao(doc, ide, protocolo);
  mensagens(doc, ide, protocolo, infAdic);
}

function texto(doc: any, valor: string, { tamanho = 7, negrito = false, align = 'center' } = {}): void {
  doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(tamanho);
  doc.text(valor, MARGEM, doc.y, { width: LARGURA, align });
}

/** Rótulo à esquerda e valor à direita, na mesma linha. */
function linha(doc: any, rotulo: string, valor: string, negrito = false): void {
  const y = doc.y;
  texto(doc, rotulo, { align: 'left', negrito });
  const fim = doc.y;
  doc.text(valor, MARGEM, y, { width: LARGURA, align: 'right' });
  doc.y = Math.max(fim, doc.y);
}

function separador(doc: any): void {
  const y = doc.y + 3;
  doc.moveTo(MARGEM, y).lineTo(MARGEM + LARGURA, y).dash(2, { space: 2 }).lineWidth(0.5).stroke().undash();
  doc.y = y + 4;
}

/** Divisão I */
function cabecalho(doc: any, emit: any): void {
  texto(doc, emit.xNome, { tamanho: 9, negrito: true });
  texto(doc, `${emit.CNPJ ? `CNPJ: ${mascararCnpj(emit.CNPJ)}` : `CPF: ${mascararCpf(emit.CPF)}`}  IE: ${emit.IE}`);
  texto(doc, endereco(emit.enderEmit));
  doc.y += 3;
  texto(doc, 'Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica', { negrito: true });
}

/** Divisão II */
function itens(doc: any, det: any[]): void {
  linha(doc, 'Código  Descrição', 'Valor total', true);
  det.forEach(({ prod }) => {
    texto(doc, `${prod.cProd}  ${prod.xProd}`, { align: 'left' });
    linha(doc, `    ${numero(prod.qCom, 0, 4)} ${prod.uCom} x ${numero(prod.vUnCom, 2, 4)}`, numero(prod.vProd));
  });
}

/** Divisão III */
function totais(doc: any, det: any[], { ICMSTot: t, IBSCBSTot: ibsCbs }: any, pag: any): void {
  const acrescimo = Number(t.vFrete) + Number(t.vSeg) + Number(t.vOutro);
  linha(doc, 'Qtde. total de itens', String(det.length));
  linha(doc, 'Valor total R$', numero(t.vProd));
  if (acrescimo > 0) linha(doc, 'Acréscimos (frete, seguro e outras) R$', numero(String(acrescimo)));
  if (Number(t.vDesc) > 0) linha(doc, 'Desconto R$', numero(t.vDesc));
  linha(doc, 'Valor a Pagar R$', numero(t.vNF), true);
  doc.y += 3;
  linha(doc, 'FORMA DE PAGAMENTO', 'VALOR PAGO R$', true);
  pag.detPag.forEach((p: any) => linha(doc, FORMAS_PAGAMENTO[p.tPag] || p.xPag || 'Outros', numero(p.vPag)));
  linha(doc, 'Troco R$', numero(pag.vTroco));

  if (!ibsCbs) return;
  doc.y += 3;
  texto(doc, 'TRIBUTOS MERAMENTE INFORMATIVOS', { negrito: true });
  linha(doc, 'IBS R$', numero(ibsCbs.gIBS?.vIBS));
  linha(doc, 'CBS R$', numero(ibsCbs.gCBS?.vCBS));
}

/** Divisões IV e V */
function consulta(doc: any, nfe: any, qrCode: Buffer): void {
  const chave = lerChave(nfe);
  texto(doc, 'Consulte pela Chave de Acesso em', { negrito: true });
  texto(doc, nfe.infNFeSupl.urlChave);
  texto(doc, chave.replace(/(.{4})(?=.)/g, '$1 '));
  doc.y += 3;
  const y = doc.y;
  doc.image(qrCode, (LARGURA_PAGINA - LADO_QR) / 2, y, { width: LADO_QR });
  doc.y = y + LADO_QR + 3;
}

/** A chave está no QR Code, e assim o atributo Id não precisa ser lido. */
const lerChave = (nfe: any): string => nfe.infNFeSupl.qrCode.match(/\?p=(\w{44})/)[1];

/** Divisão VI */
function consumidor(doc: any, dest: any): void {
  if (!dest) {
    texto(doc, 'CONSUMIDOR NÃO IDENTIFICADO', { negrito: true });
    return;
  }
  texto(
    doc,
    dest.CPF ? `CONSUMIDOR CPF: ${mascararCpf(dest.CPF)}` : `CONSUMIDOR CNPJ: ${mascararCnpj(dest.CNPJ)}`,
    { negrito: true },
  );
  if (dest.xNome) texto(doc, dest.xNome);
  if (dest.enderDest) texto(doc, endereco(dest.enderDest));
}

/** Divisão VII */
function identificacao(doc: any, ide: any, protocolo: any): void {
  doc.y += 3;
  texto(doc, `NFC-e nº ${ide.nNF.padStart(9, '0')}  Série ${ide.serie.padStart(3, '0')}`, { negrito: true });
  texto(doc, `Emissão: ${dataHora(ide.dhEmi)}`);
  if (!protocolo) {
    texto(doc, 'NÃO AUTORIZADA PELA SEFAZ - SEM VALOR FISCAL', { negrito: true });
    return;
  }
  texto(doc, `Protocolo de autorização: ${protocolo.nProt}`);
  texto(doc, `Data de autorização: ${dataHora(protocolo.dhRecbto)}`);
}

/** Divisões VIII e IX */
function mensagens(doc: any, ide: any, protocolo: any, infAdic: any): void {
  const avisos = [
    ide.tpAmb === '2' && 'EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL',
    ...(protocolo?.xMsg || []),
    infAdic?.infAdFisco,
  ].filter(Boolean);
  if (avisos.length) separador(doc);
  avisos.forEach((aviso) => texto(doc, aviso, { negrito: true }));
  if (!infAdic?.infCpl) return;
  separador(doc);
  texto(doc, infAdic.infCpl, { align: 'left' });
}
