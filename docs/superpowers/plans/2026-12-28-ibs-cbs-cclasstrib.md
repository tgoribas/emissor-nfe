# IBS/CBS com cClassTrib na NF-e: plano de implementação

> **Para agentes:** OBRIGATÓRIO usar superpowers:subagent-driven-development (se houver subagentes) ou superpowers:executing-plans. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** enviar o cClassTrib e o cálculo de IBS/CBS no XML da NF-e modelo 55, validados pela tabela oficial antes de consumir numeração.

**Arquitetura:** um módulo novo, `tributacao`, valida o cClassTrib em uma cópia local da tabela da SVRS, calcula os valores e monta os grupos `IBSCBS` (item) e `IBSCBSTot` (total). O `SefazXmlBuilderService` insere os grupos no XML. O `NotaFiscalService` valida antes de reservar o número. Não há mudança no banco nem nos campos da API.

**Tecnologias:** NestJS 10, TypeScript, Jest (novo no projeto).

---

## Situação das regras em 28/12/2026

| Tema | Regra | Fonte |
|---|---|---|
| Início da cobrança | Adiado para **01/03/2027**. Até 28/02/2027, IBS/CBS são só para teste: não compõem o valor a pagar nem podem ser cobrados do cliente | NT 2025.002 v1.62 |
| Alíquotas de 2026 | IBS UF 0,1% / IBS Município 0% / CBS 0,9% | IT 2025.002 v1.80 |
| Alíquotas de 2027 | IBS UF 0,05% / IBS Município 0,05% / CBS 10,4%. Produção aceita também as de 2026 até 28/02/2027 | NT 2025.002 v1.62; IT 2026.002 v2.00 |
| Falta do grupo (CRT 3) | Homologação: rejeição 1115 para notas desde 01/07/2026. Produção: não rejeita, mas o preenchimento é obrigatório por lei | NT 2025.002 v1.62, regra UB12-10 |
| Código inválido | Rejeições 1023 (não existe), 1024 (não combina com o CST), 1025 (não permitido no modelo) | Regras UB14-10, 20 e 25 |
| Simples e MEI | Leiaute próprio (`gTribSN`, `tpRegimeIBSCBS`, `cAtivSN`), em produção desde 14/12/2026. MEI não informa o grupo | NT 2026.005 v1.01 |

Documentos e schemas (pacote 010i v1.02): <https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos>. Tabela de códigos: <https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria>.

## Escopo

**Entra:** emitentes do Regime Normal (CRT 3) e 64 dos 114 cClassTrib vigentes para NF-e: tributação integral, alíquota reduzida, imunidade/não incidência, doação e exclusão da base.

**Não entra (a API recusa com erro claro):** os 50 códigos que exigem grupos próprios, como diferimento (510, 515), suspensão (550), monofásica (620), transferência de crédito (800), ajustes (810, 811) e estorno de crédito. Como o cClassTrib é obrigatório, essas operações não poderão ser emitidas por este sistema até terem suporte.

**Fica para outros planos, nesta ordem:**

1. **Simples Nacional** (NT 2026.005). Até lá, o cClassTrib enviado por emitente do Simples é ignorado, com aviso no log. Uma fonte secundária cita 01/03/2027 como início da obrigação (Ato Conjunto RFB/CGIBS 7/2026); confirmar no texto oficial.
2. **`vItem` e `vNFTot`**: exigidos em homologação em 29/03/2027 e em produção em 26/04/2027. Antes, definir como o preço passa a incluir IBS/CBS a partir de 01/03/2027, porque a NT 2026.008 descreve o `vProd` de duas formas diferentes.
3. **Cadastro fiscal de produtos** por emitente, com sugestão e aprovação do cClassTrib.
4. **Devolução e nota complementar**: a API ainda não recebe a nota de origem (`NFref`).

## Decisões

| Decisão | Motivo |
|---|---|
| O ERP envia o cClassTrib e a base; o emissor calcula os valores | A base depende da operação. O emissor não deve deduzi-la |
| Alíquota ou valor enviado que divirja do cálculo gera erro 400 | Evita nota rejeitada ou autorizada com valor errado. Tolerância de R$ 0,01 nos valores, igual à da SEFAZ |
| Alíquotas de 2027 valem a partir de 01/01/2027 | São as da legislação para o ano, e a produção já as aceita |
| Nota normal de CRT 3 sem cClassTrib é bloqueada, em homologação e em produção | Decisão de 28/12/2026: o preenchimento é obrigatório por lei. Complementar, ajuste e devolução seguem sem o grupo, com aviso no log |
| Tabela oficial em arquivo JSON versionado | A emissão não depende de site externo, e cada atualização passa por revisão |
| Corrigir `dhEmi` neste plano | Hoje o horário UTC sai com o sufixo `-03:00`, 3 horas adiantado. Isso pode causar rejeição e, na virada do ano, escolher a alíquota errada |

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/common/utils/data-fiscal.util.ts` | Ler e formatar datas fiscais |
| `scripts/atualizar-cclasstrib.js` | Baixar e converter a tabela oficial |
| `src/modules/tributacao/data/cclasstrib.json` | Tabela oficial (gerado) |
| `src/modules/tributacao/classificacao-tributaria.ts` | Validar CST e cClassTrib |
| `src/modules/tributacao/aliquotas-ibs-cbs.ts` | Alíquotas por ano |
| `src/modules/tributacao/ibs-cbs.calculator.ts` | Calcular o item |
| `src/modules/tributacao/ibs-cbs.xml.ts` | Montar os grupos do XML |
| `src/modules/tributacao/ibs-cbs.service.ts` | Aplicar as regras à nota e reunir os erros |
| `sefaz-xml-builder.service.ts` | Inserir os grupos no XML |
| `nota-fiscal.service.ts` | Validar antes de reservar o número |

---

## Chunk 1: Base

### Tarefa 1: Configurar testes e build

**Arquivos:** criar `tsconfig.build.json`; modificar `package.json`, `tsconfig.json`, `Dockerfile`

- [ ] **Passo 1: Criar a branch e instalar o Jest**

```bash
git checkout -b feat/ibs-cbs-cclasstrib
npm i -D jest@^29 ts-jest@^29 @types/jest@^29
```

- [ ] **Passo 2: Ajustar a configuração**

Em `package.json`, as três dependências já foram incluídas pelo passo 1; acrescentar os scripts e o bloco `jest`.

```diff
diff --git a/Dockerfile b/Dockerfile
index bcd3fd4..bced050 100644
--- a/Dockerfile
+++ b/Dockerfile
@@ -4,5 +4,5 @@ WORKDIR /app
 COPY package*.json ./
 RUN npm ci
-COPY tsconfig.json nest-cli.json ./
+COPY tsconfig.json tsconfig.build.json nest-cli.json ./
 COPY src ./src
 RUN npm run build
diff --git a/package.json b/package.json
index f291a9e..2b9238f 100644
--- a/package.json
+++ b/package.json
@@ -9,4 +9,6 @@
     "build": "nest build",
     "format": "prettier --write \"src/**/*.ts\"",
+    "test": "jest",
+    "cclasstrib:atualizar": "node scripts/atualizar-cclasstrib.js",
     "start": "nest start",
     "start:dev": "nest start --watch",
@@ -42,12 +44,22 @@
     "uuid": "^9.0.1"
   },
+  "jest": {
+    "rootDir": "src",
+    "testRegex": ".*\\.spec\\.ts$",
+    "moduleFileExtensions": ["js", "json", "ts"],
+    "transform": { "^.+\\.ts$": "ts-jest" },
+    "testEnvironment": "node"
+  },
   "devDependencies": {
     "@nestjs/cli": "^10.3.2",
     "@nestjs/schematics": "^10.1.1",
     "@types/express": "^4.17.21",
+    "@types/jest": "^29.5.14",
     "@types/node": "^20.12.7",
     "@types/pg": "^8.11.5",
     "@types/uuid": "^9.0.8",
+    "jest": "^29.7.0",
     "source-map-support": "^0.5.21",
+    "ts-jest": "^29.4.16",
     "ts-loader": "^9.5.1",
     "ts-node": "^10.9.2",
diff --git a/tsconfig.json b/tsconfig.json
index 38739b7..e5ca220 100644
--- a/tsconfig.json
+++ b/tsconfig.json
@@ -11,4 +11,5 @@
     "outDir": "./dist",
     "baseUrl": "./",
+    "resolveJsonModule": true,
     "incremental": true,
     "skipLibCheck": true,
```

**Criar `tsconfig.build.json`:**

```json
{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "dist", "**/*.spec.ts"]
}
```

- [ ] **Passo 3: Verificar o build**

```bash
npm run build && ls dist/main.js
```

Esperado: `dist/main.js` listado, sem erros

- [ ] **Passo 4: Commit**

```bash
git add package.json package-lock.json tsconfig.json tsconfig.build.json Dockerfile
git commit -m "chore: configura jest e build sem specs"
```

### Tarefa 2: Datas fiscais

**Arquivos:** `src/common/utils/data-fiscal.util.ts` e seu teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/common/utils/data-fiscal.util.spec.ts`:**

```ts
import { formatarDataFiscal, parseDataFiscal } from './data-fiscal.util';

describe('data fiscal', () => {
  it('preserva o instante ao formatar em -03:00', () => {
    expect(formatarDataFiscal(new Date('2026-12-31T23:30:00-03:00'))).toBe('2026-12-31T23:30:00-03:00');
  });
  it('trata data sem hora como meia-noite de Brasília', () => {
    expect(formatarDataFiscal(parseDataFiscal('2027-01-01'))).toBe('2027-01-01T00:00:00-03:00');
  });
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest data-fiscal
```

Esperado: FAIL, módulo não encontrado

- [ ] **Passo 3: Implementar**

**Criar `src/common/utils/data-fiscal.util.ts`:**

```ts
const TRES_HORAS_MS = 3 * 60 * 60 * 1000;

/** Interpreta a data recebida; "AAAA-MM-DD" vale meia-noite no horário de Brasília. */
export function parseDataFiscal(valor?: string): Date {
  if (!valor) return new Date();
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(valor) ? `${valor}T00:00:00-03:00` : valor);
}

/** Formata no padrão da SEFAZ (AAAA-MM-DDThh:mm:ss-03:00), preservando o instante. */
export function formatarDataFiscal(data: Date): string {
  return new Date(data.getTime() - TRES_HORAS_MS).toISOString().replace(/\.\d{3}Z$/, '-03:00');
}
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest data-fiscal
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/common/utils
git commit -m "feat: utilitário de datas fiscais"
```

## Chunk 2: Módulo de tributação

### Tarefa 3: Tabela oficial e validação do código

**Arquivos:** `scripts/atualizar-cclasstrib.js`, `src/modules/tributacao/data/cclasstrib.json`, `src/modules/tributacao/classificacao-tributaria.ts` e seu teste

- [ ] **Passo 1: Criar o script de atualização**

**Criar `scripts/atualizar-cclasstrib.js`:**

```js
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
```

- [ ] **Passo 2: Gerar a tabela**

```bash
npm run cclasstrib:atualizar
```

Esperado: `182 códigos gravados (publicação 2026-12-01).` ou números maiores, se a tabela tiver sido atualizada

- [ ] **Passo 3: Escrever o teste**

**Criar `src/modules/tributacao/classificacao-tributaria.spec.ts`:**

```ts
import { obterClassificacao } from './classificacao-tributaria';

describe('obterClassificacao', () => {
  it.each([
    ['999999', undefined, 'não existe'],
    ['000001', '200', 'exige CST 000'],
    ['000002', undefined, 'não é permitido em NF-e'],
    ['510001', undefined, 'ainda não suportado'],
    ['550001', undefined, 'ainda não suportado'],
  ])('recusa %s (CST %s)', (codigo, cst, motivo) => {
    expect(() => obterClassificacao(codigo, cst, '2026-12-28')).toThrow(motivo);
  });
});
```

- [ ] **Passo 4: Confirmar que falha**

```bash
npx jest classificacao-tributaria
```

Esperado: FAIL, módulo não encontrado

- [ ] **Passo 5: Implementar**

**Criar `src/modules/tributacao/classificacao-tributaria.ts`:**

```ts
import * as tabela from './data/cclasstrib.json';

export interface ClassificacaoTributaria {
  codigo: string;
  cst: string;
  exigeTributacao: boolean;
  reducaoAliquota: boolean;
  reducaoIbs: number;
  reducaoCbs: number;
  exigeIndDoacao: boolean;
}

/** Valida CST/cClassTrib na tabela oficial. Lança Error com o motivo da recusa. */
export function obterClassificacao(
  codigo: string,
  cstInformado: string | undefined,
  dataEmissao: string,
): ClassificacaoTributaria {
  const c = tabela.classificacoes[codigo];
  if (!c) throw new Error(`cClassTrib ${codigo} não existe na tabela oficial`);
  if (cstInformado && cstInformado !== c.cst) {
    throw new Error(`cClassTrib ${codigo} exige CST ${c.cst}, mas foi informado ${cstInformado}`);
  }
  if (!c.permiteNfe) throw new Error(`cClassTrib ${codigo} não é permitido em NF-e modelo 55`);
  if (dataEmissao < c.inicioVigencia || (c.fimVigencia && dataEmissao > c.fimVigencia)) {
    throw new Error(`cClassTrib ${codigo} está fora de vigência em ${dataEmissao}`);
  }
  const cst = tabela.csts[c.cst];
  if (cst.grupoEspecial || c.grupoEspecial) {
    throw new Error(`cClassTrib ${codigo} exige um grupo do XML ainda não suportado pelo emissor`);
  }
  return {
    codigo,
    cst: c.cst,
    exigeTributacao: cst.exigeTributacao,
    reducaoAliquota: cst.reducaoAliquota,
    reducaoIbs: c.reducaoIbs,
    reducaoCbs: c.reducaoCbs,
    exigeIndDoacao: c.exigeIndDoacao,
  };
}
```

- [ ] **Passo 6: Confirmar que passa**

```bash
npx jest classificacao-tributaria
```

Esperado: PASS, 5 testes

- [ ] **Passo 7: Commit**

```bash
git add scripts/atualizar-cclasstrib.js src/modules/tributacao
git commit -m "feat: tabela oficial de cClassTrib"
```

### Tarefa 4: Cálculo do item

**Arquivos:** `src/modules/tributacao/aliquotas-ibs-cbs.ts`, `src/modules/tributacao/ibs-cbs.calculator.ts` e teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/modules/tributacao/ibs-cbs.calculator.spec.ts`:**

```ts
import { calcularIbsCbsItem } from './ibs-cbs.calculator';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('calcularIbsCbsItem', () => {
  it('usa as alíquotas de 2026', () => {
    const { tributacao: t } = calcularIbsCbsItem(item(), '2026-12-31', '1');
    expect([t.ibsUf.valor, t.ibsMun.valor, t.valorIbs, t.cbs.valor]).toEqual([0.1, 0, 0.1, 0.9]);
  });
  it('usa as alíquotas de 2027', () => {
    const { tributacao: t } = calcularIbsCbsItem(item(), '2027-01-01', '1');
    expect([t.ibsUf.valor, t.ibsMun.valor, t.valorIbs, t.cbs.valor]).toEqual([0.05, 0.05, 0.1, 10.4]);
  });
  it('aplica a redução da tabela (200003, cesta básica: 100%)', () => {
    const { tributacao: t } = calcularIbsCbsItem(
      item({ ibsCbsClassificacaoTributaria: '200003' }), '2026-12-28', '1');
    expect(t.cbs).toEqual({ aliquota: 0.9, reducao: 100, aliquotaEfetiva: 0, valor: 0 });
  });
  it('dispensa base quando o CST não tem tributação', () => {
    const r = calcularIbsCbsItem(
      { ibsCbsClassificacaoTributaria: '410999' } as any, '2026-12-28', '1');
    expect(r.tributacao).toBeUndefined();
  });
  it.each([
    [{ ibsCbsBaseCalculo: undefined }, 'ibsCbsBaseCalculo é obrigatório'],
    [{ cbsAliquota: 0.8 }, 'cbsAliquota informado'],
    [{ cbsValor: 5 }, 'cbsValor informado'],
  ])('recusa %j', (extra, motivo) => {
    expect(() => calcularIbsCbsItem(item(extra), '2026-12-28', '1')).toThrow(motivo);
  });
  it('na devolução mantém a alíquota da nota de origem', () => {
    const { tributacao: t } = calcularIbsCbsItem(item({ cbsAliquota: 0.9 }), '2027-03-10', '4');
    expect(t.cbs.valor).toBe(0.9);
  });
  it('falha se o ano não tem alíquota cadastrada', () => {
    expect(() => calcularIbsCbsItem(item(), '2028-01-01', '1')).toThrow('não cadastradas para 2028');
  });
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest ibs-cbs.calculator
```

Esperado: FAIL, módulo não encontrado

- [ ] **Passo 3: Implementar**

**Criar `src/modules/tributacao/aliquotas-ibs-cbs.ts`:**

```ts
export interface AliquotasIbsCbs {
  ibsUf: number;
  ibsMun: number;
  cbs: number;
}

/**
 * Alíquotas padrão por ano de emissão.
 * 2026: LC 214/2025, arts. 343 e 346. 2027: art. 344 e Informe Técnico 2026.002 v2.00.
 */
const ALIQUOTAS: Record<string, AliquotasIbsCbs> = {
  '2026': { ibsUf: 0.1, ibsMun: 0, cbs: 0.9 },
  '2027': { ibsUf: 0.05, ibsMun: 0.05, cbs: 10.4 },
};

export function obterAliquotas(dataEmissao: string): AliquotasIbsCbs {
  const ano = dataEmissao.slice(0, 4);
  const aliquotas = ALIQUOTAS[ano];
  if (!aliquotas) throw new Error(`Alíquotas de IBS/CBS não cadastradas para ${ano}`);
  return aliquotas;
}
```

**Criar `src/modules/tributacao/ibs-cbs.calculator.ts`:**

```ts
import { ItemNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import { ClassificacaoTributaria, obterClassificacao } from './classificacao-tributaria';
import { obterAliquotas } from './aliquotas-ibs-cbs';

export interface TributoCalculado {
  aliquota: number;
  reducao?: number;
  aliquotaEfetiva: number;
  valor: number;
}

export interface IbsCbsItem {
  classificacao: ClassificacaoTributaria;
  /** Ausente quando o CST não admite o grupo gIBSCBS (ex.: 410). */
  tributacao?: {
    baseCalculo: number;
    ibsUf: TributoCalculado;
    ibsMun: TributoCalculado;
    cbs: TributoCalculado;
    valorIbs: number;
  };
}

export function arredondar(valor: number, casas: number): number {
  const fator = 10 ** casas;
  return Math.round(Number((valor * fator).toFixed(6))) / fator;
}

function calcularTributo(
  base: number,
  aliquota: number,
  classificacao: ClassificacaoTributaria,
  percentualReducao: number,
): TributoCalculado {
  const reducao = classificacao.reducaoAliquota ? percentualReducao : undefined;
  const aliquotaEfetiva = arredondar(aliquota * (1 - (reducao ?? 0) / 100), 4);
  return { aliquota, reducao, aliquotaEfetiva, valor: arredondar((base * aliquotaEfetiva) / 100, 2) };
}

function conferir(nome: string, informado: number | undefined, esperado: number, tolerancia: number) {
  if (informado !== undefined && Math.abs(informado - esperado) > tolerancia + 1e-9) {
    throw new Error(`${nome} informado (${informado}) difere do esperado (${esperado})`);
  }
}

/** Calcula IBS/CBS do item. `dataEmissao` é o dia fiscal (AAAA-MM-DD) usado em dhEmi. */
export function calcularIbsCbsItem(
  item: ItemNfeDto,
  dataEmissao: string,
  finalidade: string,
): IbsCbsItem {
  const classificacao = obterClassificacao(
    item.ibsCbsClassificacaoTributaria,
    item.ibsCbsCst,
    dataEmissao,
  );
  if (!classificacao.exigeTributacao) return { classificacao };

  const base = item.ibsCbsBaseCalculo;
  if (base === undefined || base < 0) {
    throw new Error(`ibsCbsBaseCalculo é obrigatório para o cClassTrib ${classificacao.codigo}`);
  }

  const padrao = obterAliquotas(dataEmissao);
  // Complementar e devolução seguem a nota de origem; nas demais a alíquota é a da tabela.
  const segueOrigem = finalidade === '2' || finalidade === '4';
  const aliquota = (nome: string, informada: number | undefined, tabela: number) => {
    if (segueOrigem) return informada ?? tabela;
    conferir(nome, informada, tabela, 0);
    return tabela;
  };

  const pUf = aliquota('ibsUfAliquota', item.ibsUfAliquota, padrao.ibsUf);
  const pMun = aliquota('ibsMunAliquota', item.ibsMunAliquota, padrao.ibsMun);
  const pCbs = aliquota('cbsAliquota', item.cbsAliquota, padrao.cbs);

  const ibsUf = calcularTributo(base, pUf, classificacao, classificacao.reducaoIbs);
  const ibsMun = calcularTributo(base, pMun, classificacao, classificacao.reducaoIbs);
  const cbs = calcularTributo(base, pCbs, classificacao, classificacao.reducaoCbs);
  conferir('ibsUfValor', item.ibsUfValor, ibsUf.valor, 0.01);
  conferir('ibsMunValor', item.ibsMunValor, ibsMun.valor, 0.01);
  conferir('cbsValor', item.cbsValor, cbs.valor, 0.01);

  return {
    classificacao,
    tributacao: { baseCalculo: base, ibsUf, ibsMun, cbs, valorIbs: arredondar(ibsUf.valor + ibsMun.valor, 2) },
  };
}
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest ibs-cbs.calculator
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/modules/tributacao
git commit -m "feat: cálculo de IBS e CBS por item"
```

### Tarefa 5: Grupos do XML

**Arquivos:** `src/modules/tributacao/ibs-cbs.xml.ts` e seu teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/modules/tributacao/ibs-cbs.xml.spec.ts`:**

```ts
import { calcularIbsCbsItem } from './ibs-cbs.calculator';
import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from './ibs-cbs.xml';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('XML', () => {
  it('monta o item na ordem do leiaute', () => {
    const xml = buildIbsCbsItemXml(calcularIbsCbsItem(item(), '2026-12-28', '1'));
    expect(xml).toBe(
      '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>100.00</vBC>' +
        '<gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.10</vIBSUF></gIBSUF>' +
        '<gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS>' +
        '<gCBS><pCBS>0.9000</pCBS><vCBS>0.90</vCBS></gCBS></gIBSCBS></IBSCBS>',
    );
  });
  it('informa indDoacao quando a tabela exige', () => {
    const r = calcularIbsCbsItem(
      { ibsCbsClassificacaoTributaria: '410003' } as any, '2026-12-28', '1');
    expect(buildIbsCbsItemXml(r)).toContain('<cClassTrib>410003</cClassTrib><indDoacao>1</indDoacao>');
  });
  it('soma os valores já arredondados dos itens', () => {
    const itens = [33.33, 33.33, 33.34].map((b) =>
      calcularIbsCbsItem(item({ ibsCbsBaseCalculo: b }), '2026-12-28', '1'));
    const xml = buildIbsCbsTotalXml([...itens, undefined]);
    expect(xml).toContain('<vBCIBSCBS>100.00</vBCIBSCBS>');
    expect(xml).toContain('<vCBS>0.90</vCBS>');
    expect(xml).toContain('<vIBS>0.09</vIBS>');
  });
  it('omite o total quando nenhum item tem IBSCBS', () => {
    expect(buildIbsCbsTotalXml([undefined])).toBe('');
  });
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest ibs-cbs.xml
```

Esperado: FAIL, módulo não encontrado

- [ ] **Passo 3: Implementar**

**Criar `src/modules/tributacao/ibs-cbs.xml.ts`:**

```ts
import { arredondar, IbsCbsItem, TributoCalculado } from './ibs-cbs.calculator';

const v = (n: number) => n.toFixed(2);
const p = (n: number) => n.toFixed(4);

function gRed(t: TributoCalculado): string {
  return t.reducao === undefined
    ? ''
    : `<gRed><pRedAliq>${p(t.reducao)}</pRedAliq><pAliqEfet>${p(t.aliquotaEfetiva)}</pAliqEfet></gRed>`;
}

/** Grupo det/imposto/IBSCBS (UB12). */
export function buildIbsCbsItemXml(item?: IbsCbsItem): string {
  if (!item) return '';
  const { classificacao: c, tributacao: t } = item;
  const doacao = c.exigeIndDoacao ? '<indDoacao>1</indDoacao>' : '';
  const grupo = t
    ? `<gIBSCBS><vBC>${v(t.baseCalculo)}</vBC>` +
      `<gIBSUF><pIBSUF>${p(t.ibsUf.aliquota)}</pIBSUF>${gRed(t.ibsUf)}<vIBSUF>${v(t.ibsUf.valor)}</vIBSUF></gIBSUF>` +
      `<gIBSMun><pIBSMun>${p(t.ibsMun.aliquota)}</pIBSMun>${gRed(t.ibsMun)}<vIBSMun>${v(t.ibsMun.valor)}</vIBSMun></gIBSMun>` +
      `<vIBS>${v(t.valorIbs)}</vIBS>` +
      `<gCBS><pCBS>${p(t.cbs.aliquota)}</pCBS>${gRed(t.cbs)}<vCBS>${v(t.cbs.valor)}</vCBS></gCBS></gIBSCBS>`
    : '';
  return `<IBSCBS><CST>${c.cst}</CST><cClassTrib>${c.codigo}</cClassTrib>${doacao}${grupo}</IBSCBS>`;
}

/** Grupo total/IBSCBSTot (W34): obrigatório se algum item tiver IBSCBS. */
export function buildIbsCbsTotalXml(itens: (IbsCbsItem | undefined)[]): string {
  if (!itens.some(Boolean)) return '';
  const tributados = itens.flatMap((i) => (i?.tributacao ? [i.tributacao] : []));
  const soma = (campo: (t: (typeof tributados)[number]) => number) =>
    v(arredondar(tributados.reduce((total, t) => total + campo(t), 0), 2));

  return (
    `<IBSCBSTot><vBCIBSCBS>${soma((t) => t.baseCalculo)}</vBCIBSCBS>` +
    `<gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>${soma((t) => t.ibsUf.valor)}</vIBSUF></gIBSUF>` +
    `<gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>${soma((t) => t.ibsMun.valor)}</vIBSMun></gIBSMun>` +
    `<vIBS>${soma((t) => t.valorIbs)}</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>` +
    `<gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>${soma((t) => t.cbs.valor)}</vCBS>` +
    `<vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot>`
  );
}
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest ibs-cbs.xml
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/modules/tributacao
git commit -m "feat: grupos IBSCBS e IBSCBSTot"
```

### Tarefa 6: Regras da nota

**Arquivos:** `src/modules/tributacao/ibs-cbs.service.ts`, `src/modules/tributacao/tributacao.module.ts` e teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/modules/tributacao/ibs-cbs.service.spec.ts`:**

```ts
import { BadRequestException } from '@nestjs/common';
import { IbsCbsService } from './ibs-cbs.service';

const item = (extra = {}) =>
  ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;

describe('IbsCbsService', () => {
  const service = new IbsCbsService();
  const ctx = { regimeTributario: '3', dataEmissao: '2026-12-28' };
  const semCodigo = { itens: [{}] } as any;

  it('bloqueia nota normal sem cClassTrib', () => {
    expect(() => service.calcularNota(semCodigo, ctx)).toThrow(BadRequestException);
  });
  it.each(['2', '3', '4'])('dispensa o cClassTrib na finalidade %s', (finalidadeEmissao) => {
    expect(service.calcularNota({ ...semCodigo, finalidadeEmissao }, ctx)).toEqual([undefined]);
  });
  it('devolve os erros de todos os itens de uma vez', () => {
    const dto = { itens: [item({ ibsCbsCst: '200' }), item({ ibsCbsBaseCalculo: undefined })] } as any;
    try {
      service.calcularNota(dto, ctx);
      throw new Error('deveria falhar');
    } catch (e) {
      expect(e.getResponse().message).toHaveLength(2);
    }
  });
  it('não gera o grupo para o Simples Nacional', () => {
    expect(service.calcularNota({ itens: [item()] } as any, { ...ctx, regimeTributario: '1' })).toEqual([undefined]);
  });
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest ibs-cbs.service
```

Esperado: FAIL, módulo não encontrado

- [ ] **Passo 3: Implementar**

**Criar `src/modules/tributacao/ibs-cbs.service.ts`:**

```ts
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { EmitirNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
import { calcularIbsCbsItem, IbsCbsItem } from './ibs-cbs.calculator';

export interface ContextoIbsCbs {
  regimeTributario: string;
  /** Dia fiscal de dhEmi (AAAA-MM-DD). */
  dataEmissao: string;
}

@Injectable()
export class IbsCbsService {
  private readonly logger = new Logger(IbsCbsService.name);

  /** Uma posição por item da nota; `undefined` quando o item sai sem o grupo IBSCBS. */
  calcularNota(dto: EmitirNfeDto, ctx: ContextoIbsCbs): (IbsCbsItem | undefined)[] {
    const finalidade = dto.finalidadeEmissao || '1';

    if (ctx.regimeTributario !== '3') {
      if (dto.itens.some((i) => i.ibsCbsClassificacaoTributaria)) {
        this.logger.warn('IBS/CBS ignorado: Simples Nacional ainda não suportado (NT 2026.005)');
      }
      return dto.itens.map(() => undefined);
    }

    // Obrigatório por lei no Regime Normal. Complementar, ajuste e devolução podem sair sem o grupo.
    const obrigatorio = finalidade === '1';
    const erros: string[] = [];

    const itens = dto.itens.map((item, indice) => {
      const nItem = item.numeroItem || indice + 1;
      if (!item.ibsCbsClassificacaoTributaria) {
        if (obrigatorio) erros.push(`Item ${nItem}: ibsCbsClassificacaoTributaria (cClassTrib) é obrigatório`);
        else this.logger.warn(`Item ${nItem} sem cClassTrib: nota seguirá sem o grupo IBSCBS`);
        return undefined;
      }
      try {
        return calcularIbsCbsItem(item, ctx.dataEmissao, finalidade);
      } catch (e) {
        erros.push(`Item ${nItem}: ${e.message}`);
        return undefined;
      }
    });

    if (erros.length) throw new BadRequestException(erros);
    return itens;
  }
}
```

**Criar `src/modules/tributacao/tributacao.module.ts`:**

```ts
import { Module } from '@nestjs/common';
import { IbsCbsService } from './ibs-cbs.service';

@Module({ providers: [IbsCbsService], exports: [IbsCbsService] })
export class TributacaoModule {}
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest ibs-cbs.service
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/modules/tributacao
git commit -m "feat: validação de IBS/CBS da nota"
```

## Chunk 3: Integração

### Tarefa 7: Inserir no XML da NF-e

**Arquivos:** `src/modules/sefaz/sefaz.module.ts`, `src/modules/sefaz/service/sefaz-xml-builder.service.ts` e teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/modules/sefaz/service/sefaz-xml-builder.service.spec.ts`:**

```ts
import { SefazXmlBuilderService } from './sefaz-xml-builder.service';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';

const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '3', ambienteSefaz: '2',
} as any;
const dto = {
  naturezaOperacao: 'VENDA',
  dataEmissao: '2026-12-31T23:30:00-03:00',
  destinatario: {
    cpfCnpj: '12345678909', nome: 'X', logradouro: 'Rua Um', numero: '1', bairro: 'Centro',
    codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100',
  },
  itens: [{
    codigo: 'P1', descricao: 'Produto', ncm: '84713012', cfop: '5102', unidadeComercial: 'UN',
    quantidadeComercial: 2, valorUnitario: 50,
    ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100,
  }],
} as any;
const chave = '35261211222333000181550010000000011123456780';

describe('SefazXmlBuilderService: IBS/CBS', () => {
  const xml = new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(chave, 1, 1, emitente, dto);

  it('coloca IBSCBS no fim de imposto e IBSCBSTot depois de ICMSTot', () => {
    expect(xml).toMatch(/<\/COFINS><IBSCBS>.*<\/IBSCBS><\/imposto>/);
    expect(xml).toMatch(/<\/ICMSTot>\s*<IBSCBSTot>.*<\/IBSCBSTot>\s*<\/total>/);
  });
  it('mantém o instante de emissão e usa a alíquota do mesmo dia', () => {
    expect(xml).toContain('<dhEmi>2026-12-31T23:30:00-03:00</dhEmi>');
    expect(xml).toContain('<pCBS>0.9000</pCBS>');
  });
  it('não soma IBS/CBS em vNF', () => {
    expect(xml).toContain('<vNF>100.00</vNF>');
  });
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest sefaz-xml-builder
```

Esperado: FAIL, o construtor ainda não recebe `IbsCbsService`

- [ ] **Passo 3: Implementar**

```diff
diff --git a/src/modules/sefaz/sefaz.module.ts b/src/modules/sefaz/sefaz.module.ts
index 3f248d4..bc4d924 100644
--- a/src/modules/sefaz/sefaz.module.ts
+++ b/src/modules/sefaz/sefaz.module.ts
@@ -8,7 +8,8 @@ import { CertificadoModule } from '../certificado/certificado.module';
 import { EmitenteModule } from '../emitente/emitente.module';
 import { TenantModule } from '../tenant/tenant.module';
+import { TributacaoModule } from '../tributacao/tributacao.module';
 
 @Module({
-  imports: [CertificadoModule, EmitenteModule, TenantModule],
+  imports: [CertificadoModule, EmitenteModule, TenantModule, TributacaoModule],
   controllers: [SefazController],
   providers: [
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.service.ts b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
index a67b051..673fe63 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.service.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
@@ -3,7 +3,21 @@ import { EmitirNfeDto, ItemNfeDto } from '../../nota-fiscal/dto/emitir-nfe.dto';
 import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
 import { AmbienteSefazEnum } from '../../emitente/enum/ambiente-sefaz.enum';
+import { formatarDataFiscal, parseDataFiscal } from '../../../common/utils/data-fiscal.util';
+import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
+import { IbsCbsItem } from '../../tributacao/ibs-cbs.calculator';
+import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from '../../tributacao/ibs-cbs.xml';
 
 @Injectable()
 export class SefazXmlBuilderService {
+  constructor(private readonly ibsCbsService: IbsCbsService) {}
+
+  /** Valida e calcula IBS/CBS. Lança BadRequestException se algum item for inválido. */
+  calcularIbsCbs(emitente: EmitenteEntity, dto: EmitirNfeDto): (IbsCbsItem | undefined)[] {
+    return this.ibsCbsService.calcularNota(dto, {
+      regimeTributario: emitente.regimeTributario || '3',
+      dataEmissao: formatarDataFiscal(parseDataFiscal(dto.dataEmissao)).slice(0, 10),
+    });
+  }
+
   /**
    * Constrói o XML da NF-e no padrão SEFAZ Layout 4.00
@@ -23,14 +37,14 @@ export class SefazXmlBuilderService {
         AmbienteSefazEnum.HOMOLOGACAO;
 
+    const ibsCbs = this.calcularIbsCbs(emitente, dto);
+
     const cUF = emitente.codigoMunicipioIbge.substring(0, 2);
     const cNF = chaveAcesso.substring(35, 43);
     const cDV = chaveAcesso.substring(43, 44);
 
-    const dataEmissao = dto.dataEmissao
-      ? new Date(dto.dataEmissao).toISOString().replace(/\.\d{3}Z$/, '-03:00')
-      : new Date().toISOString().replace(/\.\d{3}Z$/, '-03:00');
+    const dataEmissao = formatarDataFiscal(parseDataFiscal(dto.dataEmissao));
 
     const dataSaidaEntrada = dto.dataSaidaEntrada
-      ? new Date(dto.dataSaidaEntrada).toISOString().replace(/\.\d{3}Z$/, '-03:00')
+      ? formatarDataFiscal(parseDataFiscal(dto.dataSaidaEntrada))
       : dataEmissao;
 
@@ -76,5 +90,9 @@ export class SefazXmlBuilderService {
 
         // Impostos do Item
-        const impostoXml = this.buildImpostoItemXml(item, emitente.regimeTributario);
+        const impostoXml = this.buildImpostoItemXml(
+          item,
+          emitente.regimeTributario,
+          buildIbsCbsItemXml(ibsCbs[index]),
+        );
 
         if (item.icmsBaseCalculo) totVBC += Number(item.icmsBaseCalculo);
@@ -259,4 +277,5 @@ export class SefazXmlBuilderService {
         <vNF>${vNF.toFixed(2)}</vNF>
       </ICMSTot>
+      ${buildIbsCbsTotalXml(ibsCbs)}
     </total>
     ${transporteXml}
@@ -268,5 +287,9 @@ export class SefazXmlBuilderService {
   }
 
-  private buildImpostoItemXml(item: ItemNfeDto, regimeTributario?: string): string {
+  private buildImpostoItemXml(
+    item: ItemNfeDto,
+    regimeTributario?: string,
+    ibsCbsXml = '',
+  ): string {
     const orig = item.origem || '0';
     let icmsXml = '';
@@ -335,5 +358,5 @@ export class SefazXmlBuilderService {
     }
 
-    return `<imposto>${icmsXml}${ipiXml}${pisXml}${cofinsXml}${difalXml}</imposto>`;
+    return `<imposto>${icmsXml}${ipiXml}${pisXml}${cofinsXml}${difalXml}${ibsCbsXml}</imposto>`;
   }
 
@@ -500,5 +523,5 @@ export class SefazXmlBuilderService {
     detalheEventoXml: string,
   ): string {
-    const dataHora = new Date().toISOString().replace(/\.\d{3}Z$/, '-03:00');
+    const dataHora = formatarDataFiscal(new Date());
     const idEvento = `ID${tipoEvento}${chaveAcesso}${String(sequenciaEvento).padStart(2, '0')}`;
 
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest sefaz-xml-builder
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/modules/sefaz
git commit -m "feat: inclui IBS/CBS no XML e corrige horário de dhEmi"
```

### Tarefa 8: Validar antes de reservar o número

**Arquivos:** `src/modules/nota-fiscal/nota-fiscal.service.ts` e teste

- [ ] **Passo 1: Escrever o teste**

**Criar `src/modules/nota-fiscal/nota-fiscal.service.spec.ts`:**

```ts
import { BadRequestException } from '@nestjs/common';
import { NotaFiscalService } from './nota-fiscal.service';

it('não reserva numeração quando a classificação é inválida', async () => {
  const createQueryRunner = jest.fn();
  const xmlBuilder = {
    calcularIbsCbs: () => {
      throw new BadRequestException('cClassTrib inválido');
    },
  };
  const emitenteService = {
    findByIdAndTenant: async () => ({ codigoMunicipioIbge: '3550308', cnpj: '1' }),
  };
  const service = new NotaFiscalService(
    null, null, null, emitenteService as any, xmlBuilder as any, null, null, null,
    { findById: async () => ({}) } as any, { createQueryRunner } as any,
  );
  await expect(service.emitir('t', { itens: [] } as any)).rejects.toThrow('cClassTrib inválido');
  expect(createQueryRunner).not.toHaveBeenCalled();
});
```

- [ ] **Passo 2: Confirmar que falha**

```bash
npx jest nota-fiscal.service
```

Esperado: FAIL, a emissão tenta reservar o número antes de validar

- [ ] **Passo 3: Implementar**

```diff
diff --git a/src/modules/nota-fiscal/nota-fiscal.service.ts b/src/modules/nota-fiscal/nota-fiscal.service.ts
index 4f4ff5e..10340ed 100644
--- a/src/modules/nota-fiscal/nota-fiscal.service.ts
+++ b/src/modules/nota-fiscal/nota-fiscal.service.ts
@@ -22,4 +22,5 @@ import { TenantService } from '../tenant/tenant.service';
 import { EventoFiscalEntity } from '../evento-fiscal/entity/evento-fiscal.entity';
 import { TipoEventoFiscalEnum } from '../evento-fiscal/enum/tipo-evento-fiscal.enum';
+import { parseDataFiscal } from '../../common/utils/data-fiscal.util';
 
 @Injectable()
@@ -93,7 +94,10 @@ export class NotaFiscalService {
     const tipoEmissao = dto.tipoEmissao || TipoEmissaoNfeEnum.NORMAL;
     const codigoUf = emitente.codigoMunicipioIbge.substring(0, 2);
-    const dataEmissao = dto.dataEmissao ? new Date(dto.dataEmissao) : new Date();
+    const dataEmissao = parseDataFiscal(dto.dataEmissao);
     const codigoNumerico = Math.floor(10000000 + Math.random() * 90000000).toString();
 
+    // Recusa classificação inválida antes de consumir numeração
+    this.xmlBuilder.calcularIbsCbs(emitente, dto);
+
     // 1. Reserva atômica do número da nota
     const queryRunner = this.dataSource.createQueryRunner();
```

- [ ] **Passo 4: Confirmar que passa**

```bash
npx jest nota-fiscal.service
```

Esperado: PASS

- [ ] **Passo 5: Commit**

```bash
git add src/modules/nota-fiscal
git commit -m "feat: recusa cClassTrib inválido sem consumir numeração"
```

### Tarefa 9: Exemplos e documentação

**Arquivos:** `bruno/NFe/*.bru`, `README.md`

- [ ] **Passo 1: Corrigir os exemplos do Bruno**

Hoje eles usam `pagamento`, que a API recusa com erro 400, e `impostos`, que ela ignora.

```diff
diff --git a/bruno/NFe/Emitir NFe.bru b/bruno/NFe/Emitir NFe.bru
index 07aff2c..e9d332a 100644
--- a/bruno/NFe/Emitir NFe.bru	
+++ b/bruno/NFe/Emitir NFe.bru	
@@ -43,22 +43,16 @@ body:json {
         "valorUnitario": 50,
         "valorTotalBruto": 100,
-        "impostos": {
-          "icms": {
-            "origem": "0",
-            "cst": "102"
-          },
-          "pis": {
-            "cst": "07"
-          },
-          "cofins": {
-            "cst": "07"
-          }
-        }
+        "origem": "0",
+        "icmsCst": "102",
+        "pisCst": "07",
+        "cofinsCst": "07",
+        "ibsCbsCst": "000",
+        "ibsCbsClassificacaoTributaria": "000001",
+        "ibsCbsBaseCalculo": 100
       }
     ],
-    "pagamento": {
-      "formaPagamento": "01",
-      "valor": 100
-    },
+    "pagamentos": [
+      { "formaPagamento": "01", "valorPagamento": 100 }
+    ],
     "informacoesComplementares": "NF-e emitida em ambiente de homologacao via colecao Bruno"
   }
diff --git a/bruno/NFe/Preview DANFE.bru b/bruno/NFe/Preview DANFE.bru
index e3b1b0a..0372045 100644
--- a/bruno/NFe/Preview DANFE.bru	
+++ b/bruno/NFe/Preview DANFE.bru	
@@ -43,22 +43,16 @@ body:json {
         "valorUnitario": 50,
         "valorTotalBruto": 100,
-        "impostos": {
-          "icms": {
-            "origem": "0",
-            "cst": "102"
-          },
-          "pis": {
-            "cst": "07"
-          },
-          "cofins": {
-            "cst": "07"
-          }
-        }
+        "origem": "0",
+        "icmsCst": "102",
+        "pisCst": "07",
+        "cofinsCst": "07",
+        "ibsCbsCst": "000",
+        "ibsCbsClassificacaoTributaria": "000001",
+        "ibsCbsBaseCalculo": 100
       }
     ],
-    "pagamento": {
-      "formaPagamento": "01",
-      "valor": 100
-    },
+    "pagamentos": [
+      { "formaPagamento": "01", "valorPagamento": 100 }
+    ],
     "informacoesComplementares": "Preview de DANFE via colecao Bruno"
   }
```

- [ ] **Passo 2: Documentar os campos no `README.md`, após a lista de endpoints**

```markdown
### IBS/CBS (Reforma Tributária)

Para emitentes do Regime Normal, envie em cada item:

| Campo | Obrigatório | Descrição |
|---|---|---|
| `ibsCbsClassificacaoTributaria` | Sim | cClassTrib, 6 dígitos |
| `ibsCbsBaseCalculo` | Quando o CST é tributado | Base de cálculo de IBS/CBS |
| `ibsCbsCst` | Não | Se enviado, é conferido com o cClassTrib |

O emissor calcula alíquotas e valores. Se forem enviados e divergirem, a API responde 400.
Atualize a tabela oficial com `npm run cclasstrib:atualizar` e revise o diff antes do commit.
```

- [ ] **Passo 3: Commit**

```bash
git add bruno README.md
git commit -m "docs: IBS/CBS nos exemplos e no README"
```

### Tarefa 10: Verificação final

- [ ] **Passo 1: Rodar testes e build**

```bash
npm test && npm run build && ls dist/modules/tributacao/data/cclasstrib.json
```

Esperado: 30 testes passando e o JSON presente em `dist`

- [ ] **Passo 2: Emitir em homologação**

Com um emitente CRT 3, certificado válido e ICMS preenchido (`icmsCst: "00"`, base, alíquota e valor), emitir:

| Caso | Esperado |
|---|---|
| `000001`, base 100 | cStat 100 |
| `200003`, base 100 | cStat 100, com `gRed` de 100% |
| `410999`, sem base | cStat 100, sem `gIBSCBS` |
| `000001` com CST `200` | Erro 400, sem consumir número |
| Item sem cClassTrib | Erro 400, sem consumir número |

- [ ] **Passo 3: Conferir com o contador**

Validar os três XMLs autorizados e a composição da base de cálculo.

## Manutenção

- **Tabela de códigos:** rodar o script a cada novo Informe Técnico 2025.002. Foram seis versões em 2026.
- **Alíquotas:** incluir 2028 em `aliquotas-ibs-cbs.ts` assim que publicadas. Sem isso, a emissão com IBS/CBS falha em 01/01/2028, de propósito.
