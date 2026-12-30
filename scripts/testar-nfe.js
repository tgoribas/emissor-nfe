/**
 * Teste ponta a ponta da NF-e e da NFC-e: emissor de verdade, banco de verdade e SEFAZ falsa.
 *
 * Suba antes o servidor falso e o emissor (veja "Testar sem a SEFAZ" no README) e rode:
 *   ADMIN_API_KEY=... node scripts/testar-nfe.js [http://127.0.0.1:3000/api/v1] [https://127.0.0.1:8443]
 *
 * Cria um tenant e um emitente novos a cada execução. Use só em banco descartável.
 */
const assert = require('assert');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const axios = require('axios');

const [api = 'http://127.0.0.1:3000/api/v1', sefaz = 'https://127.0.0.1:8443'] = process.argv.slice(2);
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nfe-e2e-'));
const falsa = axios.create({ baseURL: sefaz, httpsAgent: new https.Agent({ rejectUnauthorized: false }) });
const transmissoes = async () => (await falsa.get('/_estado')).data.pedidos.NFeAutorizacao4 || 0;
const CSC = '0123456789ABCDEF0123456789ABCDEF0123';

let cliente;
let emitenteId;
const item = {
  codigo: 'P1', descricao: 'Café torrado & moído', ncm: '09012100', cfop: '5102', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 25, icmsCst: '102', pisCst: '99', cofinsCst: '99',
};
const destinatario = {
  cpfCnpj: '12345678909', nome: 'Cliente de Teste', logradouro: 'Rua Dois', numero: '1', bairro: 'Centro',
  codigoMunicipioIbge: '3550308', municipio: 'São Paulo', uf: 'SP', cep: '01310-100',
};
const nfe = (referenciaExterna, texto, extra = {}) => ({
  emitenteId, referenciaExterna, idempotente: true, naturezaOperacao: 'VENDA', destinatario, itens: [item],
  ...(texto ? { informacoesComplementares: texto } : {}),
  ...extra,
});
const nfce = (referenciaExterna, texto, extra = {}) =>
  nfe(referenciaExterna, texto, { modelo: '65', destinatario: undefined, ...extra });
const emitir = async (dados) => (await cliente.post('/nfe/emitir', dados)).data;
const baixar = async (id, tipo) => (await cliente.get(`/nfe/${id}/${tipo}`, { responseType: 'arraybuffer' })).data;
const recusa = (mensagem) => (e) => e.response?.status === 400 && mensagem.test(JSON.stringify(e.response.data));

async function preparar() {
  const { data: tenant } = await axios.post(
    `${api}/tenants`,
    { nome: 'Teste NF-e', email: `nfe-${Date.now()}@exemplo.com.br` },
    { headers: { 'x-admin-key': process.env.ADMIN_API_KEY } },
  );
  cliente = axios.create({ baseURL: api, headers: { 'x-api-key': tenant.apiKey } });
  const { data: emitente } = await cliente.post('/emitentes', {
    cnpj: '11222333000181', razaoSocial: 'EMPRESA DE TESTE LTDA', inscricaoEstadual: '111111111111', regimeTributario: '1',
    ambienteSefaz: '2', logradouro: 'Rua Um', numero: '10', bairro: 'Centro', cep: '01001000', uf: 'SP',
    codigoMunicipioIbge: '3550308', municipio: 'São Paulo',
  });
  emitenteId = emitente.id;
  const pfx = path.join(pasta, 'teste.pfx');
  const upload = execFileSync('node', [path.join(__dirname, 'gerar-certificado-teste.js'), pfx], { stdio: ['ignore', 'pipe', 'ignore'] });
  await cliente.post('/certificados/upload', { emitenteId, ...JSON.parse(upload) });
  for (const tipoDocumento of ['55', '65']) {
    await cliente.post('/series-numeracao', { emitenteId, serie: 1, tipoDocumento, ultimoNumero: 0 });
  }
  await falsa.delete('/_estado');
}

const cenarios = {
  async 'autoriza e, repetida, devolve a mesma nota sem transmitir'() {
    const nota = await emitir(nfe('ok'));
    assert.strictEqual(nota.status, 'AUTORIZADA', JSON.stringify(nota));
    for (const campo of [
      'id', 'referenciaExterna', 'chaveAcesso', 'numero', 'serie', 'status', 'cStat', 'xMotivo', 'protocoloAutorizacao', 'dhAutorizacao',
    ]) assert.ok(nota[campo], campo);
    const antes = await transmissoes();
    assert.strictEqual((await emitir(nfe('ok'))).id, nota.id);
    assert.strictEqual(await transmissoes(), antes);
    assert.strictEqual((await cliente.get('/nfe/referencia/ok')).data.id, nota.id);
    fs.writeFileSync(path.join(pasta, 'nfe.xml'), await baixar(nota.id, 'xml'));
    assert.strictEqual((await baixar(nota.id, 'danfe')).subarray(0, 5).toString(), '%PDF-');
  },
  async 'rejeita, corrige na mesma linha e com o mesmo número'() {
    const rejeitada = await emitir(nfe('rejeitada', '[teste:rejeitar]'));
    assert.deepStrictEqual([rejeitada.status, rejeitada.cStat], ['REJEITADA', '778']);
    const corrigida = await emitir(nfe('rejeitada', 'Corrigida'));
    assert.strictEqual(corrigida.status, 'AUTORIZADA', JSON.stringify(corrigida));
    assert.deepStrictEqual([corrigida.id, corrigida.numero, corrigida.serie], [rejeitada.id, rejeitada.numero, rejeitada.serie]);
    assert.match((await baixar(corrigida.id, 'xml')).toString(), /<nfeProc.*Corrigida/s);
  },
  async 'queda, resposta ilegível ou 105 depois do envio: recupera pela consulta, sem retransmitir'() {
    for (const cenario of ['queda', 'ilegivel', 'processando']) {
      const semResposta = await emitir(nfe(cenario, `[teste:${cenario}]`));
      assert.strictEqual(semResposta.status, 'ERRO_ENVIO', cenario);
      const antes = await transmissoes();
      const recuperada = await emitir(nfe(cenario, 'Outro texto'));
      assert.strictEqual(recuperada.status, 'AUTORIZADA', JSON.stringify(recuperada));
      assert.deepStrictEqual([recuperada.id, recuperada.chaveAcesso], [semResposta.id, semResposta.chaveAcesso]);
      assert.strictEqual(await transmissoes(), antes);
      // O XML guardado é o que foi autorizado, não o da segunda chamada
      assert.match((await baixar(recuperada.id, 'xml')).toString(), new RegExp(`<nfeProc.*\\[teste:${cenario}\\]`, 's'));
    }
  },
  async 'queda e recuperação por /consultar'() {
    const nota = await emitir(nfe('queda-consultar', '[teste:queda]'));
    const { data } = await cliente.post(`/nfe/${nota.id}/consultar`);
    assert.strictEqual(data.status, 'AUTORIZADA');
    assert.ok(data.protocoloAutorizacao && data.dhAutorizacao);
  },
  async 'envio que não chegou: a consulta diz 217 e a nota é retransmitida com o mesmo número'() {
    for (const cenario of ['queda-antes', 'erro500']) {
      const semResposta = await emitir(nfe(cenario, `[teste:${cenario}]`));
      assert.strictEqual(semResposta.status, 'ERRO_ENVIO');
      const antes = await transmissoes();
      const reenviada = await emitir(nfe(cenario, 'Reenvio'));
      assert.deepStrictEqual([reenviada.status, reenviada.id, reenviada.numero], ['AUTORIZADA', semResposta.id, semResposta.numero]);
      assert.strictEqual(await transmissoes(), antes + 1);
    }
  },
  async 'consulta fora do ar: continua ERRO_ENVIO e não transmite'() {
    await emitir(nfe('fora-do-ar', '[teste:queda]'));
    await falsa.post('/_estado', { consultaForaDoAr: true });
    const antes = await transmissoes();
    try {
      assert.strictEqual((await emitir(nfe('fora-do-ar'))).status, 'ERRO_ENVIO');
    } finally {
      await falsa.post('/_estado', { consultaForaDoAr: false });
    }
    assert.strictEqual(await transmissoes(), antes);
    assert.strictEqual((await emitir(nfe('fora-do-ar'))).status, 'AUTORIZADA');
  },
  async '217 em /consultar encerra a nota como REJEITADA'() {
    const nota = await emitir(nfe('nao-consta', '[teste:queda-antes]'));
    const { data } = await cliente.post(`/nfe/${nota.id}/consultar`);
    assert.deepStrictEqual([data.status, data.cStat], ['REJEITADA', '217']);
  },
  async 'vinte chamadas simultâneas transmitem uma vez só'() {
    const antes = await transmissoes();
    const notas = await Promise.all(Array.from({ length: 20 }, () => emitir(nfe('simultanea', '[teste:lento]'))));
    assert.strictEqual(await transmissoes(), antes + 1);
    assert.strictEqual(new Set(notas.map((n) => n.id)).size, 1);
    assert.deepStrictEqual(notas.map((n) => n.status).sort(), ['AUTORIZADA', ...Array(19).fill('PROCESSANDO')]);
  },
  async 'reenvios simultâneos depois de rejeição ou de queda transmitem uma vez só'() {
    for (const [cenario, transmitidas] of [['rejeitar', 1], ['queda-antes', 1], ['queda', 0]]) {
      await emitir(nfe(`simultanea-${cenario}`, `[teste:${cenario}]`));
      const antes = await transmissoes();
      await Promise.all(Array.from({ length: 10 }, () => emitir(nfe(`simultanea-${cenario}`, '[teste:lento]'))));
      assert.strictEqual(await transmissoes(), antes + transmitidas, cenario);
      assert.strictEqual((await cliente.get(`/nfe/referencia/simultanea-${cenario}`)).data.status, 'AUTORIZADA');
    }
  },
  async 'denegada e autorizada com alerta'() {
    assert.strictEqual((await emitir(nfe('denegada', '[teste:denegar]'))).status, 'DENEGADA');
    const alerta = await emitir(nfe('alerta', '[teste:alerta]'));
    assert.deepStrictEqual([alerta.status, alerta.cStat], ['AUTORIZADA', '120']);
  },
  async 'sem idempotente: cada chamada cria uma nota, e falha vira 400'() {
    const antiga = { ...nfe('repetida'), idempotente: undefined };
    const [uma, outra] = [await emitir(antiga), await emitir(antiga)];
    assert.notStrictEqual(uma.id, outra.id);
    await assert.rejects(emitir({ ...antiga, referenciaExterna: 'antiga-queda', informacoesComplementares: '[teste:queda]' }), recusa(/Erro na transmissão/));
    assert.strictEqual((await cliente.get('/nfe/referencia/antiga-queda')).data.status, 'ERRO_ENVIO');
    const rejeitada = await emitir({ ...antiga, informacoesComplementares: '[teste:rejeitar]' });
    assert.strictEqual(rejeitada.status, 'REJEITADA');
  },
  async 'dado inválido devolve 400 e não cria nota'() {
    await assert.rejects(emitir({ ...nfe(), referenciaExterna: undefined }), recusa(/referenciaExterna/));
    await assert.rejects(emitir(nfe('invalida', '', { itens: [{ ...item, icmsCst: '201' }] })), recusa(/201/));
    await assert.rejects(emitir(nfe('invalida', '', { destinatario: undefined })), recusa(/destinat/i));
    await assert.rejects(emitir(nfe('invalida', '', { modelo: '57' })), recusa(/modelo/));
    await assert.rejects(cliente.get('/nfe/referencia/invalida'), (e) => e.response.status === 404);
  },
  async 'cancela, e a referência passa a devolver a nota cancelada'() {
    const nota = await emitir(nfe('cancelar'));
    const { data } = await cliente.post(`/nfe/${nota.id}/cancelar`, { justificativa: 'Pedido cancelado pelo cliente' });
    assert.deepStrictEqual([data.status, data.eventos.length], ['CANCELADA', 1]);
    assert.strictEqual((await cliente.get(`/nfe/${nota.id}`)).data.eventos.length, 1);
    const antes = await transmissoes();
    assert.strictEqual((await emitir(nfe('cancelar'))).status, 'CANCELADA');
    assert.strictEqual(await transmissoes(), antes);
  },
  async 'cancelamento sem resposta: /consultar mostra CANCELADA'() {
    const nota = await emitir(nfe('cancelar-queda'));
    await assert.rejects(cliente.post(`/nfe/${nota.id}/cancelar`, { justificativa: 'Pedido cancelado [teste:queda]' }));
    const { data } = await cliente.post(`/nfe/${nota.id}/consultar`);
    assert.deepStrictEqual([data.status, data.cStat], ['CANCELADA', '101']);
  },
  async 'inutiliza uma faixa, e recusa faixa já usada'() {
    const faixa = { serie: 9, modelo: '65', numeroInicial: 1, numeroFinal: 5, justificativa: 'Falha no sistema do caixa' };
    const url = `/series-numeracao/${emitenteId}/inutilizar`;
    const { data } = await cliente.post(url, faixa);
    assert.strictEqual(data.cStat, '102');
    fs.writeFileSync(path.join(pasta, 'inutilizacao.xml'), data.xml);
    await assert.rejects(cliente.post(url, faixa), recusa(/256/));
    await assert.rejects(cliente.post(url, { ...faixa, serie: 1, modelo: '55' }), recusa(/241/));
    await assert.rejects(cliente.post(url, { ...faixa, numeroInicial: 9 }), recusa(/numeroInicial/));
  },
  async 'NFC-e: numeração própria, QR Code versão 3 e cupom em PDF'() {
    const pagamentos = [{ formaPagamento: '01', valorPagamento: 60 }];
    const nota = await emitir(nfce('cupom', 'Volte sempre', { pagamentos, valorTroco: 10 }));
    assert.strictEqual(nota.status, 'AUTORIZADA', JSON.stringify(nota));
    assert.deepStrictEqual([nota.numero, nota.chaveAcesso.slice(20, 22)], [1, '65']);
    const xml = (await baixar(nota.id, 'xml')).toString();
    assert.match(xml, new RegExp(`p=${nota.chaveAcesso}\\|3\\|2</qrCode>`));
    assert.match(xml, /<vTroco>10.00<\/vTroco>/);
    fs.writeFileSync(path.join(pasta, 'nfce.xml'), xml);
    const cupom = await baixar(nota.id, 'danfe');
    assert.strictEqual(cupom.subarray(0, 5).toString(), '%PDF-');
    fs.writeFileSync(path.join(pasta, 'cupom.pdf'), cupom);
    const cancelada = nfce('cupom-cancelado');
    const { id } = await emitir(cancelada);
    await cliente.post(`/nfe/${id}/cancelar`, { justificativa: 'Cliente desistiu da compra' });
    assert.strictEqual((await emitir(cancelada)).status, 'CANCELADA');
    fs.writeFileSync(path.join(pasta, 'cupom-cancelado.pdf'), await baixar(id, 'danfe'));
  },
  async 'NFC-e: queda e recuperação, com CPF do consumidor'() {
    const dados = nfce('cupom-queda', '[teste:queda]', { destinatario: { cpfCnpj: '12345678909' } });
    const semResposta = await emitir(dados);
    assert.strictEqual(semResposta.status, 'ERRO_ENVIO');
    const recuperada = await emitir(dados);
    assert.deepStrictEqual([recuperada.status, recuperada.id], ['AUTORIZADA', semResposta.id]);
  },
  async 'NFC-e com CSC: QR Code versão 2, e o token nunca volta nas respostas'() {
    const { data: atualizado } = await cliente.put(`/emitentes/${emitenteId}`, { cscId: '1', cscToken: CSC });
    const { data: lido } = await cliente.get(`/emitentes/${emitenteId}`);
    const { data: lista } = await cliente.get('/emitentes');
    const nota = await emitir(nfce('cupom-csc'));
    const detalhe = (await cliente.get(`/nfe/${nota.id}`)).data;
    assert.doesNotMatch(JSON.stringify([atualizado, lido, lista, nota, detalhe]), new RegExp(`${CSC}|cscToken`, 'i'));
    const xml = (await baixar(nota.id, 'xml')).toString();
    assert.match(xml, new RegExp(`p=${nota.chaveAcesso}\\|2\\|2\\|1\\|[0-9A-F]{40}`));
    assert.ok(!xml.includes(CSC));
    await cliente.put(`/emitentes/${emitenteId}`, { cscId: null, cscToken: null });
  },
  async 'status do serviço nos dois modelos'() {
    for (const modelo of ['55', '65']) {
      const { data } = await cliente.get(`/sefaz/status/${emitenteId}?modelo=${modelo}`);
      assert.match(JSON.stringify(data), /107/);
    }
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
  console.log(`\n${Object.keys(cenarios).length - falhas} de ${Object.keys(cenarios).length} cenários. Arquivos em ${pasta}`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  console.error(erro.response?.data || erro.message);
  process.exit(1);
});
