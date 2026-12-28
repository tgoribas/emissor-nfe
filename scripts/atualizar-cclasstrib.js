/**
 * Atualiza src/modules/tributacao/data/cclasstrib.json a partir da tabela pública da SVRS.
 * Uso: node scripts/atualizar-cclasstrib.js [arquivo.html]
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const URL_TABELA = 'https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria';
const DESTINO = path.join(__dirname, '../src/modules/tributacao/data/cclasstrib.json');

function extrairTabela(html) {
  const linha = html.split('\n').find((l) => /dadosOriginais\s*=\s*\[/.test(l));
  if (!linha) throw new Error('Tabela não encontrada: o formato da página da SVRS mudou.');
  return JSON.parse(linha.slice(linha.indexOf('['), linha.lastIndexOf(']') + 1));
}

const dia = (valor) => (valor ? valor.slice(0, 10) : null);

function converter(dados) {
  const csts = {};
  const classificacoes = {};
  let publicacao = '';
  for (const c of dados) {
    csts[c.Cst] = {
      descricao: c.NomeCst,
      exigeTributacao: c.IndExigeTrib,
      reducaoAliquota: c.IndReducaoAliq,
      grupoEspecial:
        c.IndMonofasica || c.IndDiferimento || c.IndReducaoBc ||
        c.IndTransferenciaCred || c.IndCredPresIbsZfm || c.IndAjusteCompet,
    };
    for (const k of c.ClassificacoesTributarias) {
      if (dia(k.DthPublicacao) > publicacao) publicacao = dia(k.DthPublicacao);
      classificacoes[k.CodClassTrib] = {
        cst: k.Cst,
        descricao: k.NomeReduzido,
        reducaoIbs: k.PercRedIbs,
        reducaoCbs: k.PercRedCbs,
        permiteNfe: k.IndNfe,
        grupoEspecial: k.IndTribRegular || k.IndEstornoCred,
        exigeIndDoacao: k.TipoDoacao === 1,
        inicioVigencia: dia(k.DthIniVig),
        fimVigencia: dia(k.DthFimVig),
      };
    }
  }
  return { fonte: URL_TABELA, publicacao, csts, classificacoes };
}

// curl valida o TLS pelas raízes do sistema; o Node pode não ter a raiz usada pela SVRS.
function baixar() {
  return execFileSync('curl', ['-fsSL', '--max-time', '60', URL_TABELA], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function main() {
  const arquivo = process.argv[2];
  const html = arquivo ? fs.readFileSync(arquivo, 'utf8') : baixar();
  const tabela = converter(extrairTabela(html));
  const total = Object.keys(tabela.classificacoes).length;
  if (total < 150) throw new Error(`Só ${total} códigos lidos; tabela incompleta, nada foi gravado.`);
  fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
  fs.writeFileSync(DESTINO, JSON.stringify(tabela, null, 2) + '\n');
  console.log(`${total} códigos gravados (publicação ${tabela.publicacao}).`);
}

try {
  main();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
