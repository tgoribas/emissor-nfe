import { spawnSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as forge from 'node-forge';
import * as os from 'os';
import * as path from 'path';
import { EmitirNfseDto } from '../dto/emitir-nfse.dto';
import { AGORA, EMITENTE, pedidoExemplo } from '../util/exemplo-nfse.fixture';
import { DpsXmlBuilderService } from './dps-xml-builder.service';
import { NfseSignerService } from './nfse-signer.service';

const temXmllint = spawnSync('xmllint', ['--version']).status === 0;
const comXmllint = temXmllint ? it : it.skip;
const CHAVE = '35503082211222333000181000000000000126120000000010';

describe('XML da DPS e do cancelamento', () => {
  const builder = new DpsXmlBuilderService();
  const signer = new NfseSignerService();
  let pasta: string;
  let keyPem: string;
  let certPem: string;

  beforeAll(() => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nfse-spec-'));
    const chaves = forge.pki.rsa.generateKeyPair(2048);
    const certificado = forge.pki.createCertificate();
    certificado.publicKey = chaves.publicKey;
    certificado.serialNumber = '01';
    certificado.validity.notAfter = new Date(Date.now() + 86_400_000);
    certificado.setSubject([{ name: 'commonName', value: 'TESTE' }]);
    certificado.setIssuer([{ name: 'commonName', value: 'TESTE' }]);
    certificado.sign(chaves.privateKey, forge.md.sha256.create());
    keyPem = forge.pki.privateKeyToPem(chaves.privateKey);
    certPem = forge.pki.certificateToPem(certificado);
  });
  afterAll(() => fs.rmSync(pasta, { recursive: true }));
  afterEach(() => delete process.env.NFSE_ASSINATURA_SHA256);

  const montar = (mudar: (dto: EmitirNfseDto) => void = () => undefined) => {
    const dto = pedidoExemplo();
    mudar(dto);
    return builder.montarDps(dto, EMITENTE, '2', AGORA).xml;
  };
  const errosDoXsd = (xml: string, esquema: string) => {
    const arquivo = path.join(pasta, 'documento.xml');
    fs.writeFileSync(arquivo, xml);
    const saida = spawnSync('xmllint', ['--noout', '--schema', path.join(__dirname, '../schemas', esquema), arquivo], {
      encoding: 'utf8',
    });
    return saida.status === 0 ? '' : saida.stderr;
  };

  const casos: [string, (dto: EmitirNfseDto) => void][] = [
    ['não optante', () => undefined],
    ['MEI sem tomador', (d) => {
      d.prestador = { optanteSimples: 'MEI', telefone: '11999998888', email: 'a@b.com' };
      d.tomador = undefined;
      d.ibsCbs = undefined;
      d.valores = { servico: 0.5, issRetido: false };
    }],
    ['ME_EPP com retenção de ISS e tomador pessoa física', (d) => {
      d.prestador = { optanteSimples: 'ME_EPP', regimeApuracaoSimples: '1', inscricaoMunicipal: '12345' };
      d.tomador.cpfCnpj = '12345678909';
      d.valores = { servico: 1000, issRetido: true, aliquotaIss: 2, totalTributosPercentual: 6.5 };
    }],
    ['descontos, deduções e todas as retenções', (d) => {
      d.servico.codigoTributacaoMunicipal = '001';
      Object.assign(d.valores, {
        descontoIncondicionado: 10,
        descontoCondicionado: 5.5,
        deducoes: 100,
        retencoes: { pis: 9.75, cofins: 45.02, csll: 15.01, inss: 165.05, irrf: 22.51 },
      });
    }],
    ['só INSS retido', (d) => (d.valores.retencoes = { inss: 11 })],
    ['obra com endereço', (d) => {
      d.servico.codigoTributacaoNacional = '070201';
      d.servico.obra = { inscricaoImobiliaria: '99', endereco: { ...d.tomador.endereco, complemento: 'Lote 2' } };
      d.servico.informacoesComplementares = 'Contrato 10/2026';
    }],
    ['serviço sem incidência de ISS', (d) => (d.servico.codigoTributacaoNacional = '990101')],
    ['compra governamental com todos os grupos de IBS/CBS', (d) => {
      d.ibsCbs = {
        cst: '550',
        classificacaoTributaria: '550001',
        indicadorOperacao: '100301',
        consumidorFinal: false,
        tipoOperacao: '2',
        tipoEnteGovernamental: '4',
        notasReferenciadas: [CHAVE],
        creditoPresumido: '01',
        tributacaoRegular: { cst: '000', classificacaoTributaria: '000001' },
        diferimento: { ibsUf: 100, ibsMunicipio: 50, cbs: 0 },
        destinatario: { cpfCnpj: '12345678909', nome: 'Pessoa', endereco: d.tomador.endereco, telefone: '1133334444' },
      };
    }],
  ];

  comXmllint.each(casos)('DPS assinada segue o XSD oficial: %s', (_nome, mudar) => {
    const { xml } = signer.assinar(montar(mudar), 'infDPS', keyPem, certPem);
    expect(errosDoXsd(xml, 'DPS_v1.02.xsd')).toBe('');
  });

  comXmllint('pedido de cancelamento assinado segue o XSD oficial', () => {
    const pedido = builder.montarPedidoCancelamento(
      CHAVE,
      { codigoMotivo: '1', justificativa: 'Erro no valor & na descrição' },
      EMITENTE,
      '2',
      AGORA,
    );
    const { xml } = signer.assinar(pedido, 'infPedReg', keyPem, certPem);
    expect(errosDoXsd(xml, 'pedRegEvento_v1.02.xsd')).toBe('');
    expect(xml).toContain(`<infPedReg Id="PRE${CHAVE}101101">`);
  });

  comXmllint.each(['sha1', 'sha256'])('assinatura %s confere com o C14N do xmllint', (hash) => {
    if (hash === 'sha256') process.env.NFSE_ASSINATURA_SHA256 = 'true';
    const { xml, resumo } = signer.assinar(montar(), 'infDPS', keyPem, certPem);
    // Isola a tag assinada com o namespace herdado e deixa outro programa canonicalizar
    const canonicalizar = (trecho: string) => {
      const arquivo = path.join(pasta, 'trecho.xml');
      fs.writeFileSync(arquivo, trecho);
      return spawnSync('xmllint', ['--c14n', arquivo]).stdout;
    };
    const infDps = xml
      .match(/<infDPS[\s\S]*<\/infDPS>/)[0]
      .replace('<infDPS ', '<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" ');
    expect(crypto.createHash(hash).update(canonicalizar(infDps)).digest('base64')).toBe(resumo);

    const signedInfo = canonicalizar(xml.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0]);
    const valor = xml.match(/<SignatureValue>([^<]+)/)[1];
    expect(crypto.createVerify(hash).update(signedInfo).verify(certPem, valor, 'base64')).toBe(true);
    expect(xml).toContain(hash === 'sha256' ? 'xmldsig-more#rsa-sha256' : 'xmldsig#rsa-sha1');
  });

  it('não envia nome nem endereço do prestador', () => {
    expect(montar().match(/<prest>.*<\/prest>/)[0]).toBe(
      '<prest><CNPJ>11222333000181</CNPJ><regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib></prest>',
    );
  });

  it.each([
    [{ pis: 1, cofins: 2, csll: 3 }, '3', '6.00'],
    [{ pis: 1, cofins: 2 }, '4', '3.00'],
    [{ pis: 0.1, csll: 0.2 }, '9', '0.30'],
    [{ csll: 3 }, '8', '3.00'],
  ])('soma as contribuições retidas %j em vRetCSLL', (retencoes, tipo, soma) => {
    const xml = montar((d) => (d.valores.retencoes = retencoes));
    expect(xml).toContain(
      `<piscofins><CST>00</CST><tpRetPisCofins>${tipo}</tpRetPisCofins></piscofins><vRetCSLL>${soma}</vRetCSLL>`,
    );
  });

  it('dá folga ao relógio sem recuar para antes da competência', () => {
    const emissao = (agora: string) =>
      builder.montarDps(pedidoExemplo(), EMITENTE, '2', new Date(agora)).xml.match(/<dhEmi>([^<]+)/)[1];
    expect(emissao('2026-12-29T15:00:00-03:00')).toBe('2026-12-29T14:59:00-03:00');
    expect(emissao('2026-12-29T00:00:30-03:00')).toBe('2026-12-29T00:00:30-03:00');
  });
});
