/**
 * Teste ponta a ponta da NFS-e: emissor de verdade, banco de verdade e SEFIN falsa.
 *
 * Suba antes o servidor falso e o emissor (veja docs/integracao-nfse.md) e rode:
 *   ADMIN_API_KEY=... node scripts/testar-nfse.js [http://127.0.0.1:3000/api/v1] [https://127.0.0.1:8444]
 *
 * Cria um tenant e um emitente novos a cada execução. Use só em banco descartável.
 */
const assert = require('assert');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const axios = require('axios');

const [api = 'http://127.0.0.1:3000/api/v1', sefin = 'https://127.0.0.1:8444'] = process.argv.slice(2);
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nfse-e2e-'));
const falsa = axios.create({ baseURL: sefin, httpsAgent: new https.Agent({ rejectUnauthorized: false }) });
const pedidos = async () => (await falsa.get('/_estado')).data.pedidos;
const hoje = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

let cliente;
let emitenteId;
let numero = 0;
const corpo = (referenciaExterna, descricao, extra = {}) => ({
  emitenteId,
  referenciaExterna,
  serie: 1,
  numero: ++numero,
  dataCompetencia: hoje,
  municipioPrestacaoIbge: '3550308',
  prestador: { optanteSimples: 'NAO', regimeEspecial: '0' },
  tomador: {
    cpfCnpj: '12.345.678/0001-95',
    nome: 'Cliente & Filhos – Ltda',
    endereco: { cep: '01310-100', codigoMunicipioIbge: '3550308', logradouro: 'Av. Paulista', numero: '1000', bairro: 'Bela Vista' },
    email: 'cliente@exemplo.com.br',
  },
  servico: { codigoTributacaoNacional: '01.07.01', codigoNbs: '1.1502.10.00', descricao },
  valores: {
    servico: 1500.5,
    issRetido: false,
    retencoes: { pis: 9.75, cofins: 45.02, csll: 15.01, irrf: 22.51 },
    tributosPorEsfera: { federal: 13.45, estadual: 0, municipal: 5 },
  },
  ibsCbs: { cst: '000', classificacaoTributaria: '000001', indicadorOperacao: '100301' },
  ...extra,
});
const emitir = async (dados) => (await cliente.post('/nfse/emitir', dados)).data;

function validar(xml, esquema) {
  const arquivo = path.join(pasta, 'resposta.xml');
  fs.writeFileSync(arquivo, xml);
  const saida = spawnSync('xmllint', ['--noout', '--schema', path.join(__dirname, '../src/modules/nfse/schemas', esquema), arquivo], { encoding: 'utf8' });
  assert.strictEqual(saida.status, 0, saida.stderr);
}

async function preparar() {
  const { data: tenant } = await axios.post(
    `${api}/tenants`,
    { nome: 'Teste NFS-e', email: `nfse-${Date.now()}@exemplo.com.br` },
    { headers: { 'x-admin-key': process.env.ADMIN_API_KEY } },
  );
  cliente = axios.create({ baseURL: api, headers: { 'x-api-key': tenant.apiKey } });
  const { data: emitente } = await cliente.post('/emitentes', {
    cnpj: '11222333000181', razaoSocial: 'EMPRESA DE TESTE LTDA', inscricaoEstadual: 'ISENTO', regimeTributario: '3',
    ambienteSefaz: '2', uf: 'SP', codigoMunicipioIbge: '3550308', municipio: 'São Paulo',
  });
  emitenteId = emitente.id;
  const pfx = path.join(pasta, 'teste.pfx');
  const upload = execFileSync('node', [path.join(__dirname, 'gerar-certificado-teste.js'), pfx], { stdio: ['ignore', 'pipe', 'ignore'] });
  await cliente.post('/certificados/upload', { emitenteId, ...JSON.parse(upload) });
  await falsa.delete('/_estado');
}

const cenarios = {
  async 'autoriza, repete sem transmitir de novo e baixa XML e PDF'() {
    const dados = corpo('ref-ok', 'Manutenção de computadores');
    const nota = await emitir(dados);
    assert.strictEqual(nota.status, 'AUTORIZADA', JSON.stringify(nota));
    assert.match(nota.chaveAcesso, /^\w{50}$/);
    assert.strictEqual(nota.valorIss, 75.03);
    const antes = (await pedidos()).dps;
    assert.strictEqual((await emitir(dados)).id, nota.id);
    assert.strictEqual((await pedidos()).dps, antes);

    const { data: xml } = await cliente.get(`/nfse/${nota.id}/xml`);
    validar(xml, 'NFSe_v1.02.xsd');
    const { data: pdf } = await cliente.get(`/nfse/${nota.id}/danfse`, { responseType: 'arraybuffer' });
    assert.strictEqual(pdf.subarray(0, 5).toString(), '%PDF-');
    fs.writeFileSync(path.join(pasta, 'danfse.pdf'), pdf);
    assert.strictEqual((await cliente.get('/nfse/referencia/ref-ok')).data.id, nota.id);
    assert.strictEqual((await cliente.get(`/nfse/${nota.id}`)).data.numeroNfse, nota.numeroNfse);
  },
  async 'rejeita, corrige na mesma linha e com o mesmo número'() {
    const dados = corpo('ref-rejeitada', 'Serviço [teste:rejeitar]');
    const rejeitada = await emitir(dados);
    assert.strictEqual(rejeitada.status, 'REJEITADA');
    assert.strictEqual(rejeitada.mensagens[0].codigo, 'E0312');
    dados.servico.descricao = 'Serviço corrigido';
    const corrigida = await emitir(dados);
    assert.strictEqual(corrigida.status, 'AUTORIZADA');
    assert.deepStrictEqual([corrigida.id, corrigida.numero, corrigida.mensagens], [rejeitada.id, dados.numero, []]);
  },
  async 'explica o município que não aderiu'() {
    const nota = await emitir(corpo('ref-municipio', 'Serviço [teste:municipio]'));
    assert.strictEqual(nota.status, 'REJEITADA');
    assert.deepStrictEqual(nota.mensagens.map((m) => m.codigo), ['E0037', 'MUNICIPIO_NAO_ATENDIDO']);
  },
  async 'queda depois do processamento: recupera sem emitir em dobro'() {
    const dados = corpo('ref-queda', 'Serviço [teste:queda]');
    const semResposta = await emitir(dados);
    assert.strictEqual(semResposta.status, 'ERRO_ENVIO');
    assert.strictEqual(semResposta.mensagens[0].codigo, 'FALHA_COMUNICACAO');
    const antes = (await pedidos()).dps;
    const recuperada = await emitir({ ...dados, servico: { ...dados.servico, descricao: 'Outro texto' } });
    assert.strictEqual(recuperada.status, 'AUTORIZADA');
    assert.strictEqual((await pedidos()).dps, antes);
    assert.strictEqual(recuperada.id, semResposta.id);
  },
  async 'queda depois do processamento: /consultar também recupera'() {
    const nota = await emitir(corpo('ref-queda-consulta', 'Serviço [teste:queda]'));
    assert.strictEqual((await cliente.post(`/nfse/${nota.id}/consultar`)).data.status, 'AUTORIZADA');
  },
  async 'queda antes do processamento: consulta, não acha e reenvia com o mesmo número'() {
    const dados = corpo('ref-queda-antes', 'Serviço [teste:queda-antes]');
    const semResposta = await emitir(dados);
    assert.strictEqual(semResposta.status, 'ERRO_ENVIO');
    const consulta = (await cliente.post(`/nfse/${semResposta.id}/consultar`)).data;
    assert.deepStrictEqual([consulta.status, consulta.mensagens[0].codigo], ['ERRO_ENVIO', 'DPS_NAO_LOCALIZADA']);
    dados.servico.descricao = 'Serviço reenviado';
    await assert.rejects(emitir({ ...dados, numero: 9999 }), (e) => e.response.status === 400);
    const reenviada = await emitir(dados);
    assert.deepStrictEqual([reenviada.status, reenviada.numero], ['AUTORIZADA', dados.numero]);
  },
  async 'HTTP 500 fica como ERRO_ENVIO'() {
    assert.strictEqual((await emitir(corpo('ref-500', 'Serviço [teste:erro500]'))).status, 'ERRO_ENVIO');
  },
  async 'vinte chamadas simultâneas transmitem uma vez só'() {
    const dados = corpo('ref-simultanea', 'Serviço [teste:lento]');
    const antes = (await pedidos()).dps;
    const notas = await Promise.all(Array.from({ length: 20 }, () => emitir(dados)));
    assert.strictEqual((await pedidos()).dps, antes + 1);
    assert.strictEqual(new Set(notas.map((n) => n.id)).size, 1);
    assert.strictEqual(notas.filter((n) => n.status === 'AUTORIZADA').length, 1);
    assert.strictEqual(notas.filter((n) => n.status === 'PROCESSANDO').length, 19);
  },
  async 'reenvios simultâneos depois de rejeição transmitem uma vez só'() {
    const dados = corpo('ref-simultanea-rejeitada', 'Serviço [teste:rejeitar]');
    await emitir(dados);
    dados.servico.descricao = 'Serviço [teste:lento]';
    const antes = (await pedidos()).dps;
    await Promise.all(Array.from({ length: 10 }, () => emitir(dados)));
    assert.strictEqual((await pedidos()).dps, antes + 1);
  },
  async 'número de outra referência é recusado com 400'() {
    const dados = corpo('ref-numero-repetido', 'Serviço');
    await assert.rejects(emitir({ ...dados, numero: 1 }), (e) => e.response.status === 400 && /já foi usada/.test(e.response.data.message));
  },
  async 'dado inválido devolve 400'() {
    const dados = corpo('ref-invalida', 'Serviço');
    const recusado = (e) => e.response.status === 400;
    await assert.rejects(emitir({ ...dados, dataCompetencia: '2026-02-30' }), recusado);
    await assert.rejects(emitir({ ...dados, referenciaExterna: undefined }), recusado);
    await assert.rejects(emitir({ ...dados, tomador: { ...dados.tomador, cpfCnpj: '11111111111' } }), recusado);
    await assert.rejects(axios.post(`${api}/nfse/emitir`, dados), (e) => e.response.status === 401);
  },
  async 'cancelamento recusado mantém a nota; aceito cancela; repetido não transmite'() {
    const nota = await emitir(corpo('ref-cancelar', 'Serviço a cancelar'));
    const cancelar = async (justificativa) =>
      (await cliente.post(`/nfse/${nota.id}/cancelar`, { codigoMotivo: 1, justificativa })).data;
    const recusado = await cancelar('Prazo vencido [teste:rejeitar]');
    assert.deepStrictEqual([recusado.status, recusado.mensagens[0].codigo], ['AUTORIZADA', 'E0822']);
    const cancelada = await cancelar('Erro no valor do serviço & na descrição');
    assert.deepStrictEqual([cancelada.status, cancelada.mensagens], ['CANCELADA', []]);
    const antes = (await pedidos()).eventos;
    assert.strictEqual((await cancelar('Erro no valor do serviço')).status, 'CANCELADA');
    assert.strictEqual((await pedidos()).eventos, antes);
    validar((await cliente.get(`/nfse/${nota.id}/xml?tipo=cancelamento`)).data, 'evento_v1.02.xsd');
    const { data: pdf } = await cliente.get(`/nfse/${nota.id}/danfse`, { responseType: 'arraybuffer' });
    fs.writeFileSync(path.join(pasta, 'danfse-cancelada.pdf'), pdf);
    assert.strictEqual((await emitir(corpo('ref-cancelar', 'Outro'))).status, 'CANCELADA');
  },
  async 'cancelamento com queda se resolve na própria chamada ou na próxima'() {
    const nota = await emitir(corpo('ref-cancelar-queda', 'Serviço a cancelar'));
    const { data } = await cliente.post(`/nfse/${nota.id}/cancelar`, {
      codigoMotivo: '9',
      justificativa: 'Desistência do cliente [teste:queda]',
    });
    assert.strictEqual(data.status, 'CANCELADA');
  },
};

(async () => {
  await preparar();
  let falhas = 0;
  for (const [nome, testar] of Object.entries(cenarios)) {
    try {
      await testar();
      console.log(`ok     ${nome}`);
    } catch (erro) {
      falhas++;
      console.log(`FALHOU ${nome}\n       ${erro.response ? JSON.stringify(erro.response.data) : erro.stack}`);
    }
  }
  console.log(`\n${Object.keys(cenarios).length - falhas} de ${Object.keys(cenarios).length} cenários. PDFs em ${pasta}`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  console.error(erro.response?.data || erro.message);
  process.exit(1);
});
