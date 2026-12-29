# Devolução e nota complementar: plano de implementação

> **Para agentes:** OBRIGATÓRIO usar superpowers:subagent-driven-development (se houver subagentes) ou superpowers:executing-plans. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** emitir NF-e de devolução (`finNFe` 4) e complementar (`finNFe` 2) com a chave da nota de origem, conforme as regras atuais da SEFAZ.

**Arquitetura:** uma função nova valida os dados de cada finalidade antes de reservar o número. O `SefazXmlBuilderService` inclui a nota de origem, o IPI devolvido e o pagamento correto. O cálculo de IBS/CBS passa a ler o ano da origem na própria chave. Não há mudança no banco; a API só ganha campos opcionais.

**Tecnologias:** NestJS 10, TypeScript, Jest. Nenhuma dependência nova.

**Ponto de partida:** branch `feat/ibs-cbs-cclasstrib` (commit `9cb84f0`), ainda fora da `main`.

---

## Problema encontrado: a assinatura está incorreta

Ao validar este plano, a assinatura digital gerada pelo emissor não conferiu em duas ferramentas independentes (xmllint e Nokogiri). O problema vem da primeira versão do sistema e afeta **todas** as notas e eventos. São três defeitos:

| Defeito | Efeito |
|---|---|
| O hash é calculado sem o namespace herdado, que a canonicalização C14N exige | Rejeição 297, "Assinatura difere do calculado" |
| Os espaços entre as tags são removidos no envio, depois da assinatura | O conteúdo enviado não é o que foi assinado |
| O assinador usa o último certificado do arquivo PFX | Pode enviar o certificado intermediário no lugar do certificado do emitente |

A Tarefa 1 corrige os três e precisa vir antes de qualquer teste em homologação.

## Regras da SEFAZ em 29/12/2026

| Tema | Regra | Fonte |
|---|---|---|
| Origem na devolução | Chave no cabeçalho **ou** nos itens, nunca nos dois (rejeições 321 e 1010). CFOP 5.921 e 6.921 dispensam | NT 2025.002 v1.62, VC01-20 e VC01-50 |
| Mais de uma origem | O cabeçalho aceita uma só chave (rejeição 255). Para várias, usar os itens | B25-40 |
| Origem na complementar | Uma chave, no cabeçalho, do mesmo emitente e da mesma UF (254, 255, 269, 678) | B25-30 a B25-60 |
| Pagamento | Devolução e ajuste: `tPag` 90 e valor zero (871, 904) | MOC 7.0 Anexo I, YA02-04 e YA03-30 |
| CFOP | Devolução só aceita CFOP de devolução (327). O CFOP precisa combinar com entrada ou saída (518, 519) | I08-140, I08-10, I08-20 |
| Grupo IBS/CBS | Só é dispensado se a origem é **anterior a 2027** (1115). Hoje a rejeição existe só em homologação | UB12-10 |
| Alíquota de IBS/CBS | Devolução e complementar não precisam seguir a alíquota do dia | UB18-10, UB37-10, UB56-20 |
| Totais | Frete, seguro, desconto e outras despesas: total igual à soma dos itens (535, 536, 537, 604) | W08-10, W09-10, W10-10, W15-10 |

Sites que dizem que a chave na devolução só pode ir no item descrevem as versões 1.40 a 1.52. A 1.53 voltou a aceitar o cabeçalho.

Documentos: <https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos>.

## Campos novos da API

| Campo | Onde | Uso |
|---|---|---|
| `chaveNotaReferenciada` | nota | Origem única (complementar e devolução). Opcional nas outras finalidades |
| `chaveNotaReferenciada` | item | Origem do item, só em devolução |
| `numeroItemReferenciado` | item | Número do item na origem, opcional |
| `percentualDevolvido`, `ipiDevolvidoValor` | item | IPI devolvido |
| `informacoesAdicionais` | item | `infAdProd`; na devolução, o motivo |

`quantidadeComercial` passa a aceitar zero, mas só em nota complementar.

## Decisões

| Decisão | Motivo |
|---|---|
| Os campos da API espelham as duas formas da SEFAZ | Atende devolução de uma ou de várias notas sem regra escondida |
| cClassTrib obrigatório se a origem é de 2027 em diante | Mantém a decisão de 28/12/2026 de bloquear nota sem cClassTrib, com a exceção prevista na regra |
| Alíquota padrão pelo ano da nota de origem | O ERP não precisa guardar nem enviar alíquotas. Se enviar, vale a dele |
| Pagamento enviado em devolução gera erro 400, exceto 90 | A SEFAZ recusaria a nota depois de consumir o número |
| O emissor divide frete e desconto pelo valor dos itens | Corrige as notas sem mudar a API |
| O emissor não confere os valores com a nota de origem | A nota do fornecedor não está no sistema. A SEFAZ já confere o total e o ICMS (545, 546) |

## Fora deste plano

- **ICMS com CST 10, 30, 51, 60, 70 ou 90:** o XML sai inválido hoje, também em notas normais. Afeta quem vende ou devolve mercadoria com substituição tributária.
- **Venda pela internet ou telefone (`presencaComprador` 2, 3, 4 ou 9):** falta o campo `indIntermed`, e a SEFAZ recusa (434).
- **CNPJ alfanumérico em destinatário e emitente:** as letras são removidas. Este plano só trata a chave de origem.
- **Recusa na entrega:** usa nota de crédito ou débito (`finNFe` 5 e 6), com regras próprias.
- **Nota de origem em papel, de produtor ou de cupom fiscal ECF.**
- **Simples Nacional em devolução e complementar:** não testado.
- **IBS/CBS em nota de ajuste:** o grupo passará a ser recusado (1307), em homologação a partir de 29/03/2027.

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/modules/sefaz/service/sefaz-signer.service.ts` | Assinar o XML |
| `src/common/utils/chave-acesso.util.ts` | Validar e ler a chave de acesso |
| `src/common/utils/ratear.util.ts` | Dividir um valor sem perder centavos |
| `src/modules/nota-fiscal/validacao/validar-finalidade.ts` | Regras de cada finalidade |
| `src/modules/nota-fiscal/dto/emitir-nfe.dto.ts` | Campos novos |
| `src/modules/nota-fiscal/nota-fiscal.service.ts` | Validar antes de reservar o número |
| `src/modules/sefaz/service/sefaz-xml-builder.service.ts` | Montar os grupos no XML |
| `src/modules/tributacao/ibs-cbs.service.ts` e `ibs-cbs.calculator.ts` | Obrigatoriedade e alíquota pela origem |

Os blocos `diff` podem ser aplicados com `git apply`. Todos foram testados nesta ordem em uma cópia limpa do projeto.

---

## Chunk 1: Assinatura e validação

### Tarefa 1: Corrigir a assinatura digital

Sem isto a SEFAZ recusa qualquer nota (rejeição 297). A tarefa não depende das outras: pode ir para a `main` e para produção antes.

- [ ] **Passo 1: Criar a branch**

```bash
git checkout feat/ibs-cbs-cclasstrib
git checkout -b feat/devolucao-complementar
```

- [ ] **Passo 2: Escrever os testes**

**Criar `src/modules/sefaz/service/sefaz-signer.service.spec.ts`:**

```ts
import * as crypto from 'crypto';
import * as forge from 'node-forge';
import { SefazSignerService } from './sefaz-signer.service';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const outra = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const certificado = (nome: string, chavePublica: string) => {
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(chavePublica);
  cert.serialNumber = '01';
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  cert.setSubject([{ name: 'commonName', value: nome }]);
  cert.setIssuer([{ name: 'commonName', value: nome }]);
  cert.sign(forge.pki.privateKeyFromPem(privateKey), forge.md.sha256.create());
  return cert;
};
// Como nos certificados A1 reais: o do emitente vem junto com o intermediário
const pfx = Buffer.from(
  forge.asn1
    .toDer(
      forge.pkcs12.toPkcs12Asn1(
        forge.pki.privateKeyFromPem(privateKey),
        [certificado('EMITENTE', publicKey), certificado('AC INTERMEDIARIA', outra.publicKey)],
        '123',
      ),
    )
    .getBytes(),
  'binary',
);
const sha1 = (texto: string) => crypto.createHash('sha1').update(texto, 'utf8').digest('base64');

describe('SefazSignerService', () => {
  const ns = 'http://www.portalfiscal.inf.br/nfe';
  const assinado = new SefazSignerService().signXml(
    `<?xml version="1.0" encoding="UTF-8"?>
<NFe xmlns="${ns}">
  <infNFe Id="NFe1" versao="4.00">
    <xNome>D&apos;Ávila &amp; Cia &quot;A&quot;</xNome>
  </infNFe>
</NFe>`,
    pfx,
    '123',
  );

  it('calcula o hash sobre a forma canônica (C14N), com o namespace herdado', () => {
    const canonico = `<infNFe xmlns="${ns}" Id="NFe1" versao="4.00"><xNome>D'Ávila &amp; Cia "A"</xNome></infNFe>`;
    expect(assinado).toContain(`<DigestValue>${sha1(canonico)}</DigestValue>`);
  });
  it('não deixa espaços entre as tags, que seriam removidos no envio', () => {
    expect(assinado).not.toMatch(/>\s+</);
  });
  it('usa o certificado do emitente, não o intermediário', () => {
    const der = assinado.match(/<X509Certificate>(.*?)<\/X509Certificate>/)[1];
    expect(new crypto.X509Certificate(Buffer.from(der, 'base64')).subject).toBe('CN=EMITENTE');
  });
  it('gera uma assinatura que confere com a chave pública', () => {
    const signedInfo = assinado.match(/<SignedInfo[\s\S]*<\/SignedInfo>/)[0];
    const valor = assinado.match(/<SignatureValue>(.*?)<\/SignatureValue>/)[1];
    expect(crypto.createVerify('RSA-SHA1').update(signedInfo, 'utf8').verify(publicKey, valor, 'base64')).toBe(true);
  });
});
```

- [ ] **Passo 3: Ver os testes falharem**

```bash
npx jest signer
```

Esperado: 3 testes falham: hash (C14N), espaços entre as tags e certificado do emitente

- [ ] **Passo 4: Implementar**

**Alterar `src/modules/sefaz/service/sefaz-signer.service.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-signer.service.ts b/src/modules/sefaz/service/sefaz-signer.service.ts
index 54c2ab6..a3e5cce 100644
--- a/src/modules/sefaz/service/sefaz-signer.service.ts
+++ b/src/modules/sefaz/service/sefaz-signer.service.ts
@@ -7,31 +7,36 @@ export class SefazSignerService {
   /**
    * Assina digitalmente um XML de NF-e ou Evento no padrão XMLDSig / RSA-SHA1 exigido pela SEFAZ
    */
-  signXml(xml: string, pfxBuffer: Buffer, passphrase: string): string {
+  signXml(xmlOriginal: string, pfxBuffer: Buffer, passphrase: string): string {
     try {
+      // O envio remove os espaços entre as tags; removê-los depois de assinar invalidaria o hash
+      const xml = xmlOriginal.replace(/\r/g, '').replace(/>\s+</g, '><').trim();
+
       // 1. Decodifica o arquivo PKCS#12 (PFX)
       const pfxAsn1 = forge.asn1.fromDer(pfxBuffer.toString('binary'));
       const pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn1, passphrase);
 
       // 2. Extrai a Chave Privada e o Certificado X.509
-      let privateKeyPem: string | null = null;
-      let certBase64: string | null = null;
+      let privateKey: forge.pki.rsa.PrivateKey | null = null;
+      const certificados: forge.pki.Certificate[] = [];
 
       for (const safeContent of pfx.safeContents) {
         for (const safeBag of safeContent.safeBags) {
-          if (safeBag.key) {
-            privateKeyPem = forge.pki.privateKeyToPem(safeBag.key);
-          }
-          if (safeBag.cert) {
-            const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(safeBag.cert)).getBytes();
-            certBase64 = Buffer.from(certDer, 'binary').toString('base64');
-          }
+          if (safeBag.key) privateKey = safeBag.key as forge.pki.rsa.PrivateKey;
+          if (safeBag.cert) certificados.push(safeBag.cert);
         }
       }
 
-      if (!privateKeyPem || !certBase64) {
+      // O PFX traz também os intermediários: vale o certificado que forma par com a chave privada
+      const certificado = certificados.find(
+        (c) => privateKey && (c.publicKey as forge.pki.rsa.PublicKey).n.equals(privateKey.n),
+      );
+      if (!privateKey || !certificado) {
         throw new Error('Não foi possível extrair a chave privada ou o certificado X.509 do PFX.');
       }
+      const privateKeyPem = forge.pki.privateKeyToPem(privateKey);
+      const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(certificado)).getBytes();
+      const certBase64 = Buffer.from(certDer, 'binary').toString('base64');
 
       // 3. Localiza a tag que será assinada (<infNFe> ou <infEvento>)
       const tagMatch = xml.match(/<(infNFe|infEvento)\s+Id="([^"]+)"[^>]*>[\s\S]*?<\/\1>/);
@@ -39,11 +44,15 @@ export class SefazSignerService {
         throw new Error('Tag infNFe ou infEvento com atributo Id não encontrada no XML');
       }
 
-      const tagConteudo = tagMatch[0];
-      const uriId = tagMatch[2];
+      const [tagConteudo, nomeTag, uriId] = tagMatch;
 
-      // Canonicalização básica C14N da tag
-      const c14nTag = tagConteudo.replace(/\r/g, '');
+      // Canonicalização C14N: a tag leva o namespace herdado do pai, e aspas em texto ficam literais
+      const namespace = xml.match(/<(?:NFe|evento)\s[^>]*xmlns="([^"]+)"/)?.[1];
+      if (!namespace) throw new Error('Namespace da NF-e não encontrado no XML');
+      const c14nTag = tagConteudo
+        .replace(`<${nomeTag} `, `<${nomeTag} xmlns="${namespace}" `)
+        .replace(/&quot;/g, '"')
+        .replace(/&apos;/g, "'");
 
       // 4. DigestValue (SHA-1 em Base64)
       const hash = crypto.createHash('sha1');
```

- [ ] **Passo 5: Ver os testes passarem**

```bash
npx jest signer
```

Esperado: 4 testes passando

- [ ] **Passo 6: Commit**

```bash
git add src/modules/sefaz/service/sefaz-signer.service.spec.ts src/modules/sefaz/service/sefaz-signer.service.ts
git commit -m "fix: assinatura com C14N, sem espaços e com o certificado do emitente"
```

### Tarefa 2: Ler e validar a chave de acesso

A chave traz UF, mês de emissão, emitente e modelo. O cálculo do dígito sai do `NotaFiscalService` para ser usado nos dois lugares e passa a aceitar CNPJ alfanumérico.

- [ ] **Passo 1: Escrever os testes**

**Criar `src/common/utils/chave-acesso.util.spec.ts`:**

```ts
import { calcularDvChave, lerChaveAcesso } from './chave-acesso.util';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;

describe('lerChaveAcesso', () => {
  it('lê os dados de uma chave numérica', () => {
    expect(calcularDvChave('5206043300991100250655012000000780026730161')).toBe(5);
    expect(lerChaveAcesso(comDv('3526121122233300018155001000000001112345678'))).toEqual({
      uf: '35', anoMes: '2026-12', emitente: '11222333000181', modelo: '55',
    });
  });
  it('aceita CNPJ alfanumérico', () => {
    const chave = comDv('35261212ABC34501DE3555001000000001112345678');
    expect(lerChaveAcesso(chave).emitente).toBe('12ABC34501DE35');
  });
  it('extrai o CPF nas séries 920 a 969', () => {
    const chave = comDv('3526120001234567890955920000000001112345678');
    expect(lerChaveAcesso(chave).emitente).toBe('12345678909');
  });
  it.each([
    ['123', '44 caracteres'],
    ['35261211222333000181550010000000011123456789', 'dígito verificador'],
    [comDv('3526121122233300018157001000000001112345678'), 'modelo 57'],
  ])('recusa %s', (chave, motivo) => {
    expect(() => lerChaveAcesso(chave)).toThrow(motivo);
  });
});
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest chave-acesso
```

Esperado: falha: `Cannot find module './chave-acesso.util'`

- [ ] **Passo 3: Implementar**

**Criar `src/common/utils/chave-acesso.util.ts`:**

```ts
export interface ChaveAcesso {
  uf: string;
  /** Mês de emissão (AAAA-MM). */
  anoMes: string;
  /** CNPJ (14 posições) ou CPF (11). */
  emitente: string;
  modelo: string;
}

/** Módulo 11. O CNPJ alfanumérico usa o código ASCII menos 48; nos dígitos o valor não muda. */
export function calcularDvChave(chave43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += (chave43.charCodeAt(i) - 48) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Valida e interpreta a chave de uma nota referenciada (NF-e, NFC-e ou CF-e SAT). */
export function lerChaveAcesso(chave: string): ChaveAcesso {
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(chave)) {
    throw new Error(`chave de acesso ${chave} inválida: envie 44 caracteres, sem espaços ou pontuação`);
  }
  if (calcularDvChave(chave.slice(0, 43)) !== Number(chave[43])) {
    throw new Error(`chave de acesso ${chave} com dígito verificador inválido`);
  }
  const modelo = chave.slice(20, 22);
  if (!['55', '65', '59'].includes(modelo)) {
    throw new Error(`chave de acesso ${chave} é do modelo ${modelo}; use NF-e (55), NFC-e (65) ou CF-e (59)`);
  }
  const serie = Number(chave.slice(22, 25));
  const emitidaPorCpf = modelo === '55' && serie >= 920 && serie <= 969;
  return {
    uf: chave.slice(0, 2),
    anoMes: `20${chave.slice(2, 4)}-${chave.slice(4, 6)}`,
    emitente: chave.slice(emitidaPorCpf ? 9 : 6, 20),
    modelo,
  };
}
```

**Alterar `src/modules/nota-fiscal/nota-fiscal.service.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/nota-fiscal.service.ts b/src/modules/nota-fiscal/nota-fiscal.service.ts
index 10340ed..a84ec92 100644
--- a/src/modules/nota-fiscal/nota-fiscal.service.ts
+++ b/src/modules/nota-fiscal/nota-fiscal.service.ts
@@ -21,6 +21,7 @@ import { WebhookEventoEnum } from '../webhook/enum/webhook-evento.enum';
 import { TenantService } from '../tenant/tenant.service';
 import { EventoFiscalEntity } from '../evento-fiscal/entity/evento-fiscal.entity';
 import { TipoEventoFiscalEnum } from '../evento-fiscal/enum/tipo-evento-fiscal.enum';
+import { calcularDvChave } from '../../common/utils/chave-acesso.util';
 import { parseDataFiscal } from '../../common/utils/data-fiscal.util';
 
 @Injectable()
@@ -42,20 +43,6 @@ export class NotaFiscalService {
     private readonly dataSource: DataSource,
   ) {}
 
-  /**
-   * Gera o dígito verificador da Chave de Acesso (Módulo 11 SEFAZ)
-   */
-  private calcularDigitoVerificadorChave(chave43: string): number {
-    let soma = 0;
-    let peso = 2;
-    for (let i = chave43.length - 1; i >= 0; i--) {
-      soma += parseInt(chave43[i], 10) * peso;
-      peso = peso === 9 ? 2 : peso + 1;
-    }
-    const resto = soma % 11;
-    return resto === 0 || resto === 1 ? 0 : 11 - resto;
-  }
-
   /**
    * Monta a chave de acesso de 44 dígitos padrão SEFAZ
    */
@@ -79,7 +66,7 @@ export class NotaFiscalService {
     const cNF = codigoNumerico.padStart(8, '0');
 
     const chave43 = `${codigoUf}${aa}${mm}${cnpjLimpo}${mod}${ser}${num}${tpEmis}${cNF}`;
-    const cDV = this.calcularDigitoVerificadorChave(chave43);
+    const cDV = calcularDvChave(chave43);
     return `${chave43}${cDV}`;
   }
 
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest chave-acesso
```

Esperado: 6 testes passando

- [ ] **Passo 5: Commit**

```bash
git add src/common/utils/chave-acesso.util.spec.ts src/common/utils/chave-acesso.util.ts src/modules/nota-fiscal/nota-fiscal.service.ts
git commit -m "feat: leitura e validação de chave de acesso"
```

### Tarefa 3: Validar os dados por finalidade

Todos os problemas voltam de uma vez, com erro 400, antes de reservar o número.

- [ ] **Passo 1: Escrever os testes**

**Alterar `src/modules/nota-fiscal/nota-fiscal.service.spec.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/nota-fiscal.service.spec.ts b/src/modules/nota-fiscal/nota-fiscal.service.spec.ts
index 3c3d464..af3f193 100644
--- a/src/modules/nota-fiscal/nota-fiscal.service.spec.ts
+++ b/src/modules/nota-fiscal/nota-fiscal.service.spec.ts
@@ -1,7 +1,10 @@
 import { BadRequestException } from '@nestjs/common';
 import { NotaFiscalService } from './nota-fiscal.service';
 
-it('não reserva numeração quando a classificação é inválida', async () => {
+it.each([
+  ['a classificação é inválida', { itens: [] }, 'cClassTrib inválido'],
+  ['a devolução não tem nota de origem', { finalidadeEmissao: '4', itens: [{ cfop: '5202', quantidadeComercial: 1 }] }, 'chaveNotaReferenciada'],
+])('não reserva numeração quando %s', async (_motivo, dto, mensagem) => {
   const createQueryRunner = jest.fn();
   const xmlBuilder = {
     calcularIbsCbs: () => {
@@ -15,6 +18,8 @@ it('não reserva numeração quando a classificação é inválida', async () =>
     null, null, null, emitenteService as any, xmlBuilder as any, null, null, null,
     { findById: async () => ({}) } as any, { createQueryRunner } as any,
   );
-  await expect(service.emitir('t', { itens: [] } as any)).rejects.toThrow('cClassTrib inválido');
+  const erro = await service.emitir('t', dto as any).catch((e) => e);
+  expect(erro).toBeInstanceOf(BadRequestException);
+  expect(JSON.stringify(erro.getResponse())).toContain(mensagem);
   expect(createQueryRunner).not.toHaveBeenCalled();
 });
```

**Criar `src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts`:**

```ts
import { BadRequestException } from '@nestjs/common';
import { calcularDvChave } from '../../../common/utils/chave-acesso.util';
import { validarFinalidade } from './validar-finalidade';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;
const propria = comDv('3526121122233300018155001000000001112345678');
const fornecedor = comDv('3526124455566600018155001000000001112345678');
const emitente = { cnpj: '11.222.333/0001-81', codigoMunicipioIbge: '3550308' };
const item = (extra = {}) => ({ cfop: '5202', quantidadeComercial: 1, ...extra });
const nota = (finalidadeEmissao: string, extra = {}, itens: any[] = [item()]) =>
  ({ finalidadeEmissao, itens, ...extra }) as any;

const erros = (dto: any): string[] => {
  try {
    validarFinalidade(dto, emitente);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return e.getResponse().message;
  }
};

describe('validarFinalidade', () => {
  it.each([
    ['devolução com chave na nota', nota('4', { chaveNotaReferenciada: fornecedor })],
    ['devolução com chave no item', nota('4', {}, [item({ chaveNotaReferenciada: fornecedor, numeroItemReferenciado: 2 })])],
    ['devolução de vasilhame sem chave', nota('4', {}, [item({ cfop: '5.921' })])],
    ['devolução com pagamento 90', nota('4', { chaveNotaReferenciada: fornecedor, pagamentos: [{ formaPagamento: '90', valorPagamento: 0 }] })],
    ['devolução de venda própria', nota('4', { tipoDocumento: '0', chaveNotaReferenciada: propria }, [item({ cfop: '1202' })])],
    ['complementar de imposto', nota('2', { chaveNotaReferenciada: propria }, [item({ quantidadeComercial: 0 })])],
    ['nota normal', nota('1')],
    ['nota normal com referência', nota('1', { chaveNotaReferenciada: propria })],
  ])('aceita %s', (_nome, dto) => {
    expect(erros(dto)).toEqual([]);
  });

  it.each([
    ['devolução sem chave', nota('4'), 'Item 1: informe chaveNotaReferenciada'],
    ['chave na nota e no item', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ chaveNotaReferenciada: fornecedor })]), 'não nos dois'],
    ['chave inválida', nota('4', { chaveNotaReferenciada: '123' }), '44 caracteres'],
    ['número do item sem chave no item', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ numeroItemReferenciado: 1 })]), 'numeroItemReferenciado exige'],
    ['CFOP de entrada em nota de saída', nota('4', { chaveNotaReferenciada: propria }, [item({ cfop: '1202' })]), 'tipoDocumento "0"'],
    ['pagamento em devolução', nota('4', { chaveNotaReferenciada: fornecedor, pagamentos: [{ formaPagamento: '01', valorPagamento: 9 }] }), 'não envie pagamentos'],
    ['complementar sem chave', nota('2'), 'exige chaveNotaReferenciada'],
    ['complementar com chave no item', nota('2', {}, [item({ chaveNotaReferenciada: propria })]), 'só é aceita em devolução'],
    ['complementar de nota de outro emitente', nota('2', { chaveNotaReferenciada: fornecedor }), 'mesmo emitente'],
    ['quantidade zero em nota normal', nota('1', {}, [item({ quantidadeComercial: 0 })]), 'quantidadeComercial'],
  ])('recusa %s', (_nome, dto, motivo) => {
    expect(erros(dto).join(' | ')).toContain(motivo);
  });

  it('lista os erros de todos os itens', () => {
    expect(erros(nota('4', {}, [item(), item()]))).toHaveLength(2);
  });
});
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest nota-fiscal
```

Esperado: falha: `Cannot find module './validar-finalidade'` e 1 erro no `nota-fiscal.service.spec.ts`

- [ ] **Passo 3: Implementar**

**Alterar `src/modules/nota-fiscal/dto/emitir-nfe.dto.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts b/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
index 0b22256..f874e2e 100644
--- a/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
+++ b/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
@@ -8,6 +8,7 @@ import {
   IsOptional,
   IsString,
   IsUUID,
+  Max,
   Min,
   ValidateNested,
 } from 'class-validator';
@@ -99,8 +100,8 @@ export class ItemNfeDto {
   unidadeComercial: string;
 
   @IsNumber()
-  @Min(0.0001)
-  quantidadeComercial: number;
+  @Min(0)
+  quantidadeComercial: number; // zero só é aceito em nota complementar
 
   @IsNumber()
   @Min(0)
@@ -282,6 +283,17 @@ export class ItemNfeDto {
   @IsOptional()
   numeroItemPedidoCompra?: string;
 
+  // Devolução: nota de origem do item (alternativa a chaveNotaReferenciada na nota)
+  @IsString()
+  @IsOptional()
+  chaveNotaReferenciada?: string;
+
+  @IsInt()
+  @Min(1)
+  @Max(990)
+  @IsOptional()
+  numeroItemReferenciado?: number; // nItem na nota de origem
+
   @IsObject()
   @IsOptional()
   impostos?: Record<string, any>;
@@ -484,6 +496,10 @@ export class EmitirNfeDto {
   @IsOptional()
   finalidadeEmissao?: string; // 1 = Normal, 2 = Complementar, 3 = Ajuste, 4 = Devolução
 
+  @IsString()
+  @IsOptional()
+  chaveNotaReferenciada?: string; // Chave da nota de origem (complementar e devolução)
+
   @IsString()
   @IsOptional()
   presencaComprador?: string; // 0, 1, 2, 3, 4, 9
```

**Alterar `src/modules/nota-fiscal/nota-fiscal.service.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/nota-fiscal.service.ts b/src/modules/nota-fiscal/nota-fiscal.service.ts
index a84ec92..c4b6e99 100644
--- a/src/modules/nota-fiscal/nota-fiscal.service.ts
+++ b/src/modules/nota-fiscal/nota-fiscal.service.ts
@@ -8,6 +8,7 @@ import { InjectRepository } from '@nestjs/typeorm';
 import { DataSource, Repository } from 'typeorm';
 import { NotaFiscalEntity } from './entity/nota-fiscal.entity';
 import { EmitirNfeDto } from './dto/emitir-nfe.dto';
+import { validarFinalidade } from './validacao/validar-finalidade';
 import { StatusNfeEnum } from './enum/status-nfe.enum';
 import { TipoEmissaoNfeEnum } from './enum/tipo-emissao-nfe.enum';
 import { SerieNumeracaoService } from '../serie-numeracao/serie-numeracao.service';
@@ -83,7 +84,8 @@ export class NotaFiscalService {
     const dataEmissao = parseDataFiscal(dto.dataEmissao);
     const codigoNumerico = Math.floor(10000000 + Math.random() * 90000000).toString();
 
-    // Recusa classificação inválida antes de consumir numeração
+    // Recusa dados inválidos antes de consumir numeração
+    validarFinalidade(dto, emitente);
     this.xmlBuilder.calcularIbsCbs(emitente, dto);
 
     // 1. Reserva atômica do número da nota
```

**Criar `src/modules/nota-fiscal/validacao/validar-finalidade.ts`:**

```ts
import { BadRequestException } from '@nestjs/common';
import { ChaveAcesso, lerChaveAcesso } from '../../../common/utils/chave-acesso.util';
import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
import { EmitirNfeDto } from '../dto/emitir-nfe.dto';

/** Devolução de vasilhame: a SEFAZ dispensa a nota de origem (regra VC01-50). */
const CFOP_SEM_ORIGEM = ['5921', '6921'];

/**
 * Confere os dados que dependem da finalidade: nota de origem, pagamento, CFOP e quantidade.
 * Lança BadRequestException com todos os problemas, antes de consumir numeração.
 */
export function validarFinalidade(
  dto: EmitirNfeDto,
  emitente: Pick<EmitenteEntity, 'cnpj' | 'codigoMunicipioIbge'>,
): void {
  const finalidade = dto.finalidadeEmissao || '1';
  const complementar = finalidade === '2';
  const devolucao = finalidade === '4';
  const erros: string[] = [];

  const ler = (chave: string, prefixo = ''): ChaveAcesso | undefined => {
    try {
      return lerChaveAcesso(chave);
    } catch (e) {
      erros.push(`${prefixo}${e.message}`);
      return undefined;
    }
  };

  const origem = dto.chaveNotaReferenciada ? ler(dto.chaveNotaReferenciada) : undefined;

  if (complementar && !dto.chaveNotaReferenciada) {
    erros.push('Nota complementar exige chaveNotaReferenciada (chave da nota de origem)');
  }
  if (complementar && origem) {
    const cnpj = emitente.cnpj.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    if (origem.emitente !== cnpj || origem.uf !== emitente.codigoMunicipioIbge.slice(0, 2)) {
      erros.push('Nota complementar deve referenciar uma nota do mesmo emitente e da mesma UF');
    }
  }
  if (['3', '4'].includes(finalidade) && dto.pagamentos?.some((p) => p.formaPagamento !== '90')) {
    erros.push('Em ajuste e devolução, não envie pagamentos: a nota sai como "90 - Sem pagamento"');
  }

  dto.itens.forEach((item, indice) => {
    const prefixo = `Item ${item.numeroItem || indice + 1}: `;
    const cfop = item.cfop.replace(/\D/g, '');

    if (!complementar && !(item.quantidadeComercial > 0)) {
      erros.push(`${prefixo}quantidadeComercial deve ser maior que zero`);
    }
    if (item.numeroItemReferenciado && !item.chaveNotaReferenciada) {
      erros.push(`${prefixo}numeroItemReferenciado exige chaveNotaReferenciada no mesmo item`);
    }
    if (item.chaveNotaReferenciada) {
      if (!devolucao) {
        erros.push(`${prefixo}chaveNotaReferenciada no item só é aceita em devolução; envie na nota`);
      } else if (dto.chaveNotaReferenciada) {
        erros.push(`${prefixo}envie chaveNotaReferenciada na nota ou no item, não nos dois`);
      } else {
        ler(item.chaveNotaReferenciada, prefixo);
      }
    } else if (devolucao && !dto.chaveNotaReferenciada && !CFOP_SEM_ORIGEM.includes(cfop)) {
      erros.push(`${prefixo}informe chaveNotaReferenciada (chave da nota devolvida)`);
    }
    if (devolucao) {
      const tipoEsperado = /^[123]/.test(cfop) ? '0' : '1';
      if ((dto.tipoDocumento || '1') !== tipoEsperado) {
        erros.push(`${prefixo}CFOP ${cfop} exige tipoDocumento "${tipoEsperado}"`);
      }
    }
  });

  if (erros.length) throw new BadRequestException(erros);
}
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest nota-fiscal
```

Esperado: 21 testes passando

- [ ] **Passo 5: Commit**

```bash
git add src/modules/nota-fiscal/dto/emitir-nfe.dto.ts src/modules/nota-fiscal/nota-fiscal.service.spec.ts src/modules/nota-fiscal/nota-fiscal.service.ts src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts src/modules/nota-fiscal/validacao/validar-finalidade.ts
git commit -m "feat: valida nota de origem em devolução e complementar"
```

## Chunk 2: XML

### Tarefa 4: Incluir a nota de origem no XML

`NFref` fica no fim de `ide`; `DFeReferenciado`, no fim de `det`. Devolução e ajuste saem com pagamento 90.

- [ ] **Passo 1: Escrever os testes**

**Criar `src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts`:**

```ts
import { calcularDvChave } from '../../../common/utils/chave-acesso.util';
import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
import { SefazXmlBuilderService } from './sefaz-xml-builder.service';

const comDv = (chave43: string) => `${chave43}${calcularDvChave(chave43)}`;
const propria = comDv('3526121122233300018155001000000001112345678');
const fornecedor = comDv('3526124455566600018155001000000001112345678');
const emitente = {
  codigoMunicipioIbge: '3550308', cnpj: '11222333000181', razaoSocial: 'TESTE LTDA', uf: 'SP',
  inscricaoEstadual: '111111111111', regimeTributario: '3', ambienteSefaz: '2',
} as any;
const item = (extra = {}) => ({
  codigo: 'P1', descricao: 'Produto', ncm: '84713012', cfop: '5202', unidadeComercial: 'UN',
  quantidadeComercial: 2, valorUnitario: 50, ...extra,
});
const gerar = (extra = {}, itens: any[] = [item()]) =>
  new SefazXmlBuilderService(new IbsCbsService()).buildNfeXml(
    comDv('3526121122233300018155001000000002112345678'), 2, 1, emitente,
    {
      naturezaOperacao: 'DEVOLUCAO', dataEmissao: '2026-12-29T10:00:00-03:00', finalidadeEmissao: '4',
      destinatario: {
        cpfCnpj: '44555666000181', nome: 'Fornecedor', logradouro: 'Rua Um', numero: '1', bairro: 'Centro',
        codigoMunicipioIbge: '3550308', uf: 'SP', cep: '01310100',
      },
      itens, ...extra,
    } as any,
  );

describe('SefazXmlBuilderService: nota de origem', () => {
  it('põe a chave da nota no fim de ide', () => {
    expect(gerar({ chaveNotaReferenciada: fornecedor })).toMatch(
      new RegExp(`</verProc>\\s*<NFref><refNFe>${fornecedor}</refNFe></NFref>\\s*</ide>`),
    );
  });
  it('põe a chave do item no fim de det', () => {
    const xml = gerar({}, [item({ chaveNotaReferenciada: fornecedor, numeroItemReferenciado: 3 })]);
    expect(xml).toMatch(
      new RegExp(`<DFeReferenciado><chaveAcesso>${fornecedor}</chaveAcesso><nItem>3</nItem></DFeReferenciado>\\s*</det>`),
    );
    expect(xml).not.toContain('<NFref>');
  });
  it('valida a finalidade também na prévia', () => {
    expect(() => gerar()).toThrow();
  });
  it('devolução sai sem pagamento', () => {
    expect(gerar({ chaveNotaReferenciada: fornecedor })).toMatch(
      /<pag>\s*<detPag>\s*<tPag>90<\/tPag>\s*<vPag>0.00<\/vPag>\s*<\/detPag>\s*<\/pag>/,
    );
  });
  it('complementar só de imposto sai sem pagamento e com indPres 0', () => {
    const xml = gerar(
      { finalidadeEmissao: '2', chaveNotaReferenciada: propria },
      [item({ cfop: '5102', quantidadeComercial: 0, valorUnitario: 0, icmsValorTotal: 18 })],
    );
    expect(xml).toContain('<tPag>90</tPag>');
    expect(xml).toContain('<indPres>0</indPres>');
    expect(xml).toContain('<vNF>0.00</vNF>');
    expect(xml).toContain('<vICMS>18.00</vICMS>');
  });
  it('complementar de preço mantém o pagamento informado', () => {
    const xml = gerar(
      { finalidadeEmissao: '2', chaveNotaReferenciada: propria, pagamentos: [{ formaPagamento: '15', valorPagamento: 100 }] },
      [item({ cfop: '5102' })],
    );
    expect(xml).toContain('<tPag>15</tPag>');
  });
});
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest sefaz-xml-builder
```

Esperado: 5 testes novos falham

- [ ] **Passo 3: Implementar**

**Alterar `src/modules/sefaz/service/sefaz-xml-builder.service.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.service.ts b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
index 673fe63..7748753 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.service.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
@@ -3,6 +3,7 @@ import { EmitirNfeDto, ItemNfeDto } from '../../nota-fiscal/dto/emitir-nfe.dto';
 import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
 import { AmbienteSefazEnum } from '../../emitente/enum/ambiente-sefaz.enum';
 import { formatarDataFiscal, parseDataFiscal } from '../../../common/utils/data-fiscal.util';
+import { validarFinalidade } from '../../nota-fiscal/validacao/validar-finalidade';
 import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
 import { IbsCbsItem } from '../../tributacao/ibs-cbs.calculator';
 import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from '../../tributacao/ibs-cbs.xml';
@@ -36,6 +37,7 @@ export class SefazXmlBuilderService {
         (process.env.SEFAZ_DEFAULT_AMBIENTE as AmbienteSefazEnum) ||
         AmbienteSefazEnum.HOMOLOGACAO;
 
+    validarFinalidade(dto, emitente);
     const ibsCbs = this.calcularIbsCbs(emitente, dto);
 
     const cUF = emitente.codigoMunicipioIbge.substring(0, 2);
@@ -50,7 +52,8 @@ export class SefazXmlBuilderService {
 
     const tpNF = dto.tipoDocumento || '1';
     const finNFe = dto.finalidadeEmissao || '1';
-    const indPres = dto.presencaComprador || '1';
+    // Complementar e ajuste não têm comprador presente (0 = não se aplica)
+    const indPres = dto.presencaComprador || (['2', '3'].includes(finNFe) ? '0' : '1');
     const indFinal = dto.consumidorFinal || '1';
 
     // Regra Destino: 1 = Interna (mesma UF), 2 = Interestadual, 3 = Exterior
@@ -137,6 +140,7 @@ export class SefazXmlBuilderService {
           ${pedidoTag}
         </prod>
         ${impostoXml}
+        ${this.buildReferenciaItemXml(item)}
       </det>`;
       })
       .join('');
@@ -177,7 +181,10 @@ export class SefazXmlBuilderService {
     const cobrancaXml = this.buildCobrancaXml(dto.cobranca, vNF, vDesc);
 
     // Pagamento
-    const pagamentoXml = this.buildPagamentoXml(dto.pagamentos, vNF);
+    const semPagamento = ['3', '4'].includes(finNFe) || (finNFe === '2' && vNF === 0);
+    const pagamentoXml = semPagamento
+      ? '<pag><detPag><tPag>90</tPag><vPag>0.00</vPag></detPag></pag>'
+      : this.buildPagamentoXml(dto.pagamentos, vNF);
 
     const infCpl = dto.informacoesComplementares
       ? `<infCpl>${this.escapeXml(dto.informacoesComplementares)}</infCpl>`
@@ -212,6 +219,7 @@ export class SefazXmlBuilderService {
       <indPres>${indPres}</indPres>
       <procEmi>0</procEmi>
       <verProc>1.0.0</verProc>
+      ${dto.chaveNotaReferenciada ? `<NFref><refNFe>${dto.chaveNotaReferenciada}</refNFe></NFref>` : ''}
     </ide>
     <emit>
       <CNPJ>${emitente.cnpj.replace(/\D/g, '')}</CNPJ>
@@ -360,6 +368,13 @@ export class SefazXmlBuilderService {
     return `<imposto>${icmsXml}${ipiXml}${pisXml}${cofinsXml}${difalXml}${ibsCbsXml}</imposto>`;
   }
 
+  /** Grupo det/DFeReferenciado (VC01): nota de origem do item devolvido. */
+  private buildReferenciaItemXml(item: ItemNfeDto): string {
+    if (!item.chaveNotaReferenciada) return '';
+    const nItem = item.numeroItemReferenciado ? `<nItem>${item.numeroItemReferenciado}</nItem>` : '';
+    return `<DFeReferenciado><chaveAcesso>${item.chaveNotaReferenciada}</chaveAcesso>${nItem}</DFeReferenciado>`;
+  }
+
   private buildTransporteXml(transporte?: any): string {
     if (!transporte) {
       return `<transp><modFrete>9</modFrete></transp>`;
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest sefaz-xml-builder
```

Esperado: todos passando

- [ ] **Passo 5: Commit**

```bash
git add src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts src/modules/sefaz/service/sefaz-xml-builder.service.ts
git commit -m "feat: inclui nota de origem no XML e ajusta pagamento por finalidade"
```

### Tarefa 5: Incluir o IPI devolvido

Para quem devolve sem ser contribuinte do IPI. O valor entra no total da nota (regra W16-10).

- [ ] **Passo 1: Escrever os testes**

**Alterar `src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts b/src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts
index 9830753..384535b 100644
--- a/src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts
+++ b/src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts
@@ -44,6 +44,8 @@ describe('validarFinalidade', () => {
     ['complementar sem chave', nota('2'), 'exige chaveNotaReferenciada'],
     ['complementar com chave no item', nota('2', {}, [item({ chaveNotaReferenciada: propria })]), 'só é aceita em devolução'],
     ['complementar de nota de outro emitente', nota('2', { chaveNotaReferenciada: fornecedor }), 'mesmo emitente'],
+    ['IPI devolvido fora de devolução', nota('1', {}, [item({ percentualDevolvido: 100, ipiDevolvidoValor: 5 })]), 'só são aceitos em devolução'],
+    ['IPI devolvido sem percentual', nota('4', { chaveNotaReferenciada: fornecedor }, [item({ ipiDevolvidoValor: 5 })]), 'envie percentualDevolvido e ipiDevolvidoValor juntos'],
     ['quantidade zero em nota normal', nota('1', {}, [item({ quantidadeComercial: 0 })]), 'quantidadeComercial'],
   ])('recusa %s', (_nome, dto, motivo) => {
     expect(erros(dto).join(' | ')).toContain(motivo);
```

**Alterar `src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts b/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
index c0a3d9e..13bbb6d 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
@@ -65,3 +65,18 @@ describe('SefazXmlBuilderService: nota de origem', () => {
     expect(xml).toContain('<tPag>15</tPag>');
   });
 });
+
+describe('SefazXmlBuilderService: IPI devolvido', () => {
+  const xml = gerar({ chaveNotaReferenciada: fornecedor }, [
+    item({ percentualDevolvido: 50, ipiDevolvidoValor: 10, informacoesAdicionais: 'Produto com defeito' }),
+  ]);
+  it('põe impostoDevol e o motivo depois de imposto', () => {
+    expect(xml).toMatch(
+      /<\/imposto>\s*<impostoDevol><pDevol>50.00<\/pDevol><IPI><vIPIDevol>10.00<\/vIPIDevol><\/IPI><\/impostoDevol><infAdProd>Produto com defeito<\/infAdProd>/,
+    );
+  });
+  it('soma o IPI devolvido ao total da nota', () => {
+    expect(xml).toContain('<vIPIDevol>10.00</vIPIDevol>\n        <vPIS>');
+    expect(xml).toContain('<vNF>110.00</vNF>');
+  });
+});
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest validar-finalidade sefaz-xml-builder
```

Esperado: 4 testes novos falham

- [ ] **Passo 3: Implementar**

**Alterar `src/modules/nota-fiscal/dto/emitir-nfe.dto.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts b/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
index f874e2e..d15f6da 100644
--- a/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
+++ b/src/modules/nota-fiscal/dto/emitir-nfe.dto.ts
@@ -9,6 +9,7 @@ import {
   IsString,
   IsUUID,
   Max,
+  MaxLength,
   Min,
   ValidateNested,
 } from 'class-validator';
@@ -294,6 +295,23 @@ export class ItemNfeDto {
   @IsOptional()
   numeroItemReferenciado?: number; // nItem na nota de origem
 
+  // Devolução: IPI da nota de origem, quando quem devolve não é contribuinte do IPI
+  @IsNumber()
+  @Min(0.01)
+  @Max(100)
+  @IsOptional()
+  percentualDevolvido?: number; // % da mercadoria devolvida
+
+  @IsNumber()
+  @Min(0)
+  @IsOptional()
+  ipiDevolvidoValor?: number;
+
+  @IsString()
+  @MaxLength(500)
+  @IsOptional()
+  informacoesAdicionais?: string; // infAdProd; na devolução, o motivo
+
   @IsObject()
   @IsOptional()
   impostos?: Record<string, any>;
```

**Alterar `src/modules/nota-fiscal/validacao/validar-finalidade.ts`:**

```diff
diff --git a/src/modules/nota-fiscal/validacao/validar-finalidade.ts b/src/modules/nota-fiscal/validacao/validar-finalidade.ts
index e9cacf0..f16f256 100644
--- a/src/modules/nota-fiscal/validacao/validar-finalidade.ts
+++ b/src/modules/nota-fiscal/validacao/validar-finalidade.ts
@@ -64,6 +64,13 @@ export function validarFinalidade(
     } else if (devolucao && !dto.chaveNotaReferenciada && !CFOP_SEM_ORIGEM.includes(cfop)) {
       erros.push(`${prefixo}informe chaveNotaReferenciada (chave da nota devolvida)`);
     }
+    const temPercentual = item.percentualDevolvido !== undefined;
+    const temIpiDevolvido = item.ipiDevolvidoValor !== undefined;
+    if ((temPercentual || temIpiDevolvido) && !devolucao) {
+      erros.push(`${prefixo}percentualDevolvido e ipiDevolvidoValor só são aceitos em devolução`);
+    } else if (temPercentual !== temIpiDevolvido) {
+      erros.push(`${prefixo}envie percentualDevolvido e ipiDevolvidoValor juntos`);
+    }
     if (devolucao) {
       const tipoEsperado = /^[123]/.test(cfop) ? '0' : '1';
       if ((dto.tipoDocumento || '1') !== tipoEsperado) {
```

**Alterar `src/modules/sefaz/service/sefaz-xml-builder.service.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.service.ts b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
index 7748753..b0765d0 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.service.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
@@ -77,6 +77,7 @@ export class SefazXmlBuilderService {
     let totVPIS = 0;
     let totVCOFINS = 0;
     let totVIPI = 0;
+    let totVIPIDevol = 0;
     let totVFCPUFDest = 0;
     let totVICMSUFDest = 0;
     let totVICMSUFRemet = 0;
@@ -103,6 +104,7 @@ export class SefazXmlBuilderService {
         if (item.pisValor) totVPIS += Number(item.pisValor);
         if (item.cofinsValor) totVCOFINS += Number(item.cofinsValor);
         if (item.ipiValor) totVIPI += Number(item.ipiValor);
+        if (item.ipiDevolvidoValor) totVIPIDevol += Number(item.ipiDevolvidoValor);
         if (item.fcpValorUfDestino) totVFCPUFDest += Number(item.fcpValorUfDestino);
         if (item.icmsValorUfDestino) totVICMSUFDest += Number(item.icmsValorUfDestino);
         if (item.icmsValorUfRemetente) totVICMSUFRemet += Number(item.icmsValorUfRemetente);
@@ -140,6 +142,7 @@ export class SefazXmlBuilderService {
           ${pedidoTag}
         </prod>
         ${impostoXml}
+        ${this.buildImpostoDevolvidoXml(item)}${item.informacoesAdicionais ? `<infAdProd>${this.escapeXml(item.informacoesAdicionais)}</infAdProd>` : ''}
         ${this.buildReferenciaItemXml(item)}
       </det>`;
       })
@@ -171,7 +174,7 @@ export class SefazXmlBuilderService {
     const vSeg = dto.valorSeguro ? Number(dto.valorSeguro) : 0;
     const vDesc = dto.valorDesconto ? Number(dto.valorDesconto) : 0;
     const vOutro = dto.valorOutrasDespesas ? Number(dto.valorOutrasDespesas) : 0;
-    const vNFCalculado = totVProd + vFrete + vSeg + totVIPI + vOutro - vDesc;
+    const vNFCalculado = totVProd + vFrete + vSeg + totVIPI + totVIPIDevol + vOutro - vDesc;
     const vNF = dto.valorTotalNfe !== undefined ? Number(dto.valorTotalNfe) : vNFCalculado;
 
     // Transporte
@@ -278,7 +281,7 @@ export class SefazXmlBuilderService {
         <vDesc>${vDesc.toFixed(2)}</vDesc>
         <vII>0.00</vII>
         <vIPI>${totVIPI.toFixed(2)}</vIPI>
-        <vIPIDevol>0.00</vIPIDevol>
+        <vIPIDevol>${totVIPIDevol.toFixed(2)}</vIPIDevol>
         <vPIS>${totVPIS.toFixed(2)}</vPIS>
         <vCOFINS>${totVCOFINS.toFixed(2)}</vCOFINS>
         <vOutro>${vOutro.toFixed(2)}</vOutro>
@@ -368,6 +371,12 @@ export class SefazXmlBuilderService {
     return `<imposto>${icmsXml}${ipiXml}${pisXml}${cofinsXml}${difalXml}${ibsCbsXml}</imposto>`;
   }
 
+  /** Grupo det/impostoDevol (UA01): IPI destacado na nota de origem. */
+  private buildImpostoDevolvidoXml(item: ItemNfeDto): string {
+    if (item.ipiDevolvidoValor === undefined) return '';
+    return `<impostoDevol><pDevol>${Number(item.percentualDevolvido).toFixed(2)}</pDevol><IPI><vIPIDevol>${Number(item.ipiDevolvidoValor).toFixed(2)}</vIPIDevol></IPI></impostoDevol>`;
+  }
+
   /** Grupo det/DFeReferenciado (VC01): nota de origem do item devolvido. */
   private buildReferenciaItemXml(item: ItemNfeDto): string {
     if (!item.chaveNotaReferenciada) return '';
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest validar-finalidade sefaz-xml-builder
```

Esperado: todos passando

- [ ] **Passo 5: Commit**

```bash
git add src/modules/nota-fiscal/dto/emitir-nfe.dto.ts src/modules/nota-fiscal/validacao/validar-finalidade.spec.ts src/modules/nota-fiscal/validacao/validar-finalidade.ts src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts src/modules/sefaz/service/sefaz-xml-builder.service.ts
git commit -m "feat: IPI devolvido e informações adicionais do item"
```

### Tarefa 6: Dividir frete, seguro, desconto e outras despesas entre os itens

Hoje esses valores só aparecem no total, e a SEFAZ compara o total com a soma dos itens. **O problema também afeta notas normais.**

- [ ] **Passo 1: Escrever os testes**

**Criar `src/common/utils/ratear.util.spec.ts`:**

```ts
import { ratear } from './ratear.util';

describe('ratear', () => {
  it.each([
    [10, [100, 50, 50], [5, 2.5, 2.5]],
    [10, [1, 1, 1], [3.33, 3.34, 3.33]],
    [0, [10, 20], [0, 0]],
    [5, [0, 0], [5, 0]],
  ])('divide %d por %j', (total, pesos, partes) => {
    expect(ratear(total, pesos)).toEqual(partes);
  });
});
```

**Alterar `src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts b/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
index 13bbb6d..9f40f8d 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts
@@ -80,3 +80,26 @@ describe('SefazXmlBuilderService: IPI devolvido', () => {
     expect(xml).toContain('<vNF>110.00</vNF>');
   });
 });
+
+describe('SefazXmlBuilderService: totais iguais à soma dos itens', () => {
+  const valores = (xml: string, tag: string) =>
+    [...xml.matchAll(new RegExp(`<${tag}>([\\d.]+)</${tag}>`, 'g'))].map((m) => Number(m[1]));
+
+  it('divide frete, seguro, desconto e outras despesas entre os itens', () => {
+    const xml = gerar(
+      { chaveNotaReferenciada: fornecedor, valorFrete: 10, valorSeguro: 1, valorDesconto: 5, valorOutrasDespesas: 0.01 },
+      [item(), item({ valorUnitario: 25 }), item({ valorUnitario: 25 })],
+    );
+    // O último valor de cada tag é o total da nota
+    expect(valores(xml, 'vFrete')).toEqual([5, 2.5, 2.5, 10]);
+    expect(valores(xml, 'vDesc')).toEqual([2.5, 1.25, 1.25, 5]);
+    expect(valores(xml, 'vSeg')).toEqual([0.5, 0.25, 0.25, 1]);
+    expect(valores(xml, 'vOutro')).toEqual([0.01, 0.01]);
+    expect(xml).toContain('<vNF>206.01</vNF>');
+  });
+  it('arredonda o valor do item antes de somar', () => {
+    const quebrado = item({ quantidadeComercial: 1, valorUnitario: 0.335 });
+    const soma = valores(gerar({ chaveNotaReferenciada: fornecedor }, [quebrado, quebrado]), 'vProd');
+    expect(soma[2]).toBeCloseTo(soma[0] + soma[1], 2);
+  });
+});
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest ratear sefaz-xml-builder
```

Esperado: falha: `Cannot find module './ratear.util'` e 2 testes novos

- [ ] **Passo 3: Implementar**

**Criar `src/common/utils/ratear.util.ts`:**

```ts
const centavos = (valor: number) => Math.round(Number((valor * 100).toFixed(6)));

/**
 * Divide um valor na proporção dos pesos, com 2 casas. A soma das partes é exatamente o total.
 * Se todos os pesos são zero, o valor fica na primeira posição.
 */
export function ratear(total: number, pesos: number[]): number[] {
  const somaPesos = pesos.reduce((soma, peso) => soma + peso, 0);
  let pesoAcumulado = 0;
  let distribuido = 0;
  return pesos.map((peso) => {
    pesoAcumulado += peso;
    const acumulado = centavos(somaPesos ? (total * pesoAcumulado) / somaPesos : total);
    const parte = acumulado - distribuido;
    distribuido = acumulado;
    return parte / 100;
  });
}
```

**Alterar `src/modules/sefaz/service/sefaz-xml-builder.service.ts`:**

```diff
diff --git a/src/modules/sefaz/service/sefaz-xml-builder.service.ts b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
index b0765d0..5931e40 100644
--- a/src/modules/sefaz/service/sefaz-xml-builder.service.ts
+++ b/src/modules/sefaz/service/sefaz-xml-builder.service.ts
@@ -3,9 +3,10 @@ import { EmitirNfeDto, ItemNfeDto } from '../../nota-fiscal/dto/emitir-nfe.dto';
 import { EmitenteEntity } from '../../emitente/entity/emitente.entity';
 import { AmbienteSefazEnum } from '../../emitente/enum/ambiente-sefaz.enum';
 import { formatarDataFiscal, parseDataFiscal } from '../../../common/utils/data-fiscal.util';
+import { ratear } from '../../../common/utils/ratear.util';
 import { validarFinalidade } from '../../nota-fiscal/validacao/validar-finalidade';
 import { IbsCbsService } from '../../tributacao/ibs-cbs.service';
-import { IbsCbsItem } from '../../tributacao/ibs-cbs.calculator';
+import { arredondar, IbsCbsItem } from '../../tributacao/ibs-cbs.calculator';
 import { buildIbsCbsItemXml, buildIbsCbsTotalXml } from '../../tributacao/ibs-cbs.xml';
 
 @Injectable()
@@ -82,14 +83,31 @@ export class SefazXmlBuilderService {
     let totVICMSUFDest = 0;
     let totVICMSUFRemet = 0;
 
+    const vProdItens = dto.itens.map((item) =>
+      arredondar(
+        item.valorTotalBruto !== undefined
+          ? Number(item.valorTotalBruto)
+          : Number(item.quantidadeComercial) * Number(item.valorUnitario),
+        2,
+      ),
+    );
+
+    // A SEFAZ exige que estes totais sejam a soma dos itens (rejeições 535, 536, 537 e 604)
+    const vFrete = Number(dto.valorFrete || 0);
+    const vSeg = Number(dto.valorSeguro || 0);
+    const vDesc = Number(dto.valorDesconto || 0);
+    const vOutro = Number(dto.valorOutrasDespesas || 0);
+    const freteItens = ratear(vFrete, vProdItens);
+    const seguroItens = ratear(vSeg, vProdItens);
+    const descontoItens = ratear(vDesc, vProdItens);
+    const outrosItens = ratear(vOutro, vProdItens);
+    const opcional = (tag: string, valor: number) =>
+      valor > 0 ? `<${tag}>${valor.toFixed(2)}</${tag}>` : '';
+
     const itensXml = dto.itens
       .map((item, index) => {
         const nItem = item.numeroItem || index + 1;
-        const vProd =
-          item.valorTotalBruto !== undefined
-            ? Number(item.valorTotalBruto)
-            : Number(item.quantidadeComercial) * Number(item.valorUnitario);
-
+        const vProd = vProdItens[index];
         totVProd += vProd;
 
         // Impostos do Item
@@ -138,6 +156,7 @@ export class SefazXmlBuilderService {
           <uTrib>${this.escapeXml(item.unidadeComercial)}</uTrib>
           <qTrib>${Number(item.quantidadeComercial).toFixed(4)}</qTrib>
           <vUnTrib>${Number(item.valorUnitario).toFixed(4)}</vUnTrib>
+          ${opcional('vFrete', freteItens[index])}${opcional('vSeg', seguroItens[index])}${opcional('vDesc', descontoItens[index])}${opcional('vOutro', outrosItens[index])}
           <indTot>1</indTot>
           ${pedidoTag}
         </prod>
@@ -170,10 +189,6 @@ export class SefazXmlBuilderService {
       : '';
 
     // Totais
-    const vFrete = dto.valorFrete ? Number(dto.valorFrete) : 0;
-    const vSeg = dto.valorSeguro ? Number(dto.valorSeguro) : 0;
-    const vDesc = dto.valorDesconto ? Number(dto.valorDesconto) : 0;
-    const vOutro = dto.valorOutrasDespesas ? Number(dto.valorOutrasDespesas) : 0;
     const vNFCalculado = totVProd + vFrete + vSeg + totVIPI + totVIPIDevol + vOutro - vDesc;
     const vNF = dto.valorTotalNfe !== undefined ? Number(dto.valorTotalNfe) : vNFCalculado;
 
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest ratear sefaz-xml-builder
```

Esperado: todos passando

- [ ] **Passo 5: Commit**

```bash
git add src/common/utils/ratear.util.spec.ts src/common/utils/ratear.util.ts src/modules/sefaz/service/sefaz-xml-builder.finalidade.spec.ts src/modules/sefaz/service/sefaz-xml-builder.service.ts
git commit -m "fix: divide frete, seguro, desconto e outras despesas entre os itens"
```

## Chunk 3: IBS/CBS, documentação e homologação

### Tarefa 7: Calcular IBS/CBS pela nota de origem

Aplica a regra UB12-10: a dispensa do cClassTrib só vale para origem anterior a 2027. A alíquota vem do ano da origem.

- [ ] **Passo 1: Escrever os testes**

**Alterar `src/modules/tributacao/ibs-cbs.service.spec.ts`:**

```diff
diff --git a/src/modules/tributacao/ibs-cbs.service.spec.ts b/src/modules/tributacao/ibs-cbs.service.spec.ts
index 7e9d52a..6eff008 100644
--- a/src/modules/tributacao/ibs-cbs.service.spec.ts
+++ b/src/modules/tributacao/ibs-cbs.service.spec.ts
@@ -1,6 +1,11 @@
 import { BadRequestException } from '@nestjs/common';
+import { calcularDvChave } from '../../common/utils/chave-acesso.util';
 import { IbsCbsService } from './ibs-cbs.service';
 
+const chaveDe = (anoMes: string) => {
+  const chave43 = `35${anoMes}1122233300018155001000000001112345678`;
+  return `${chave43}${calcularDvChave(chave43)}`;
+};
 const item = (extra = {}) =>
   ({ ibsCbsClassificacaoTributaria: '000001', ibsCbsBaseCalculo: 100, ...extra }) as any;
 
@@ -12,8 +17,22 @@ describe('IbsCbsService', () => {
   it('bloqueia nota normal sem cClassTrib', () => {
     expect(() => service.calcularNota(semCodigo, ctx)).toThrow(BadRequestException);
   });
-  it.each(['2', '3', '4'])('dispensa o cClassTrib na finalidade %s', (finalidadeEmissao) => {
-    expect(service.calcularNota({ ...semCodigo, finalidadeEmissao }, ctx)).toEqual([undefined]);
+  it('dispensa o cClassTrib no ajuste', () => {
+    expect(service.calcularNota({ ...semCodigo, finalidadeEmissao: '3' }, ctx)).toEqual([undefined]);
+  });
+  it.each(['2', '4'])('na finalidade %s, dispensa o cClassTrib só se a origem é anterior a 2027', (finalidadeEmissao) => {
+    const nota = (anoMes: string) => ({ ...semCodigo, finalidadeEmissao, chaveNotaReferenciada: chaveDe(anoMes) });
+    const em2027 = { ...ctx, dataEmissao: '2027-06-10' };
+    expect(service.calcularNota(nota('2612'), em2027)).toEqual([undefined]);
+    expect(() => service.calcularNota(nota('2701'), em2027)).toThrow(BadRequestException);
+  });
+  it('na devolução usa as alíquotas do ano da nota de origem de cada item', () => {
+    const dto = {
+      finalidadeEmissao: '4',
+      itens: [item({ chaveNotaReferenciada: chaveDe('2612') }), item({ chaveNotaReferenciada: chaveDe('2701') })],
+    } as any;
+    const itens = service.calcularNota(dto, { ...ctx, dataEmissao: '2027-06-10' });
+    expect(itens.map((i) => i.tributacao.cbs.aliquota)).toEqual([0.9, 10.4]);
   });
   it('devolve os erros de todos os itens de uma vez', () => {
     const dto = { itens: [item({ ibsCbsCst: '200' }), item({ ibsCbsBaseCalculo: undefined })] } as any;
```

- [ ] **Passo 2: Ver os testes falharem**

```bash
npx jest tributacao
```

Esperado: 3 testes falham no `ibs-cbs.service.spec.ts`

- [ ] **Passo 3: Implementar**

**Alterar `src/modules/tributacao/ibs-cbs.calculator.ts`:**

```diff
diff --git a/src/modules/tributacao/ibs-cbs.calculator.ts b/src/modules/tributacao/ibs-cbs.calculator.ts
index 780c042..d02170c 100644
--- a/src/modules/tributacao/ibs-cbs.calculator.ts
+++ b/src/modules/tributacao/ibs-cbs.calculator.ts
@@ -43,11 +43,15 @@ function conferir(nome: string, informado: number | undefined, esperado: number,
   }
 }
 
-/** Calcula IBS/CBS do item. `dataEmissao` é o dia fiscal (AAAA-MM-DD) usado em dhEmi. */
+/**
+ * Calcula IBS/CBS do item. `dataEmissao` é o dia fiscal (AAAA-MM-DD) usado em dhEmi.
+ * `anoMesOrigem` (AAAA-MM) é o da nota referenciada em complementar e devolução.
+ */
 export function calcularIbsCbsItem(
   item: ItemNfeDto,
   dataEmissao: string,
   finalidade: string,
+  anoMesOrigem?: string,
 ): IbsCbsItem {
   const classificacao = obterClassificacao(
     item.ibsCbsClassificacaoTributaria,
@@ -61,9 +65,10 @@ export function calcularIbsCbsItem(
     throw new Error(`ibsCbsBaseCalculo é obrigatório para o cClassTrib ${classificacao.codigo}`);
   }
 
-  const padrao = obterAliquotas(dataEmissao);
   // Complementar e devolução seguem a nota de origem; nas demais a alíquota é a da tabela.
   const segueOrigem = finalidade === '2' || finalidade === '4';
+  // Antes de 2026 não havia IBS/CBS: vale a data de emissão.
+  const padrao = obterAliquotas(anoMesOrigem >= '2026' ? anoMesOrigem : dataEmissao);
   const aliquota = (nome: string, informada: number | undefined, tabela: number) => {
     if (segueOrigem) return informada ?? tabela;
     conferir(nome, informada, tabela, 0);
```

**Alterar `src/modules/tributacao/ibs-cbs.service.ts`:**

```diff
diff --git a/src/modules/tributacao/ibs-cbs.service.ts b/src/modules/tributacao/ibs-cbs.service.ts
index 0dfb291..f3860f9 100644
--- a/src/modules/tributacao/ibs-cbs.service.ts
+++ b/src/modules/tributacao/ibs-cbs.service.ts
@@ -1,4 +1,5 @@
 import { BadRequestException, Injectable, Logger } from '@nestjs/common';
+import { lerChaveAcesso } from '../../common/utils/chave-acesso.util';
 import { EmitirNfeDto } from '../nota-fiscal/dto/emitir-nfe.dto';
 import { calcularIbsCbsItem, IbsCbsItem } from './ibs-cbs.calculator';
 
@@ -23,19 +24,22 @@ export class IbsCbsService {
       return dto.itens.map(() => undefined);
     }
 
-    // Obrigatório por lei no Regime Normal. Complementar, ajuste e devolução podem sair sem o grupo.
-    const obrigatorio = finalidade === '1';
+    const segueOrigem = finalidade === '2' || finalidade === '4';
     const erros: string[] = [];
 
     const itens = dto.itens.map((item, indice) => {
       const nItem = item.numeroItem || indice + 1;
+      const chaveOrigem = segueOrigem && (item.chaveNotaReferenciada || dto.chaveNotaReferenciada);
+      const anoMesOrigem = chaveOrigem ? lerChaveAcesso(chaveOrigem).anoMes : undefined;
+      // Regra UB12-10: complementar e devolução só dispensam o grupo se a origem é anterior a 2027
+      const obrigatorio = finalidade !== '3' && !(anoMesOrigem < '2027');
       if (!item.ibsCbsClassificacaoTributaria) {
         if (obrigatorio) erros.push(`Item ${nItem}: ibsCbsClassificacaoTributaria (cClassTrib) é obrigatório`);
         else this.logger.warn(`Item ${nItem} sem cClassTrib: nota seguirá sem o grupo IBSCBS`);
         return undefined;
       }
       try {
-        return calcularIbsCbsItem(item, ctx.dataEmissao, finalidade);
+        return calcularIbsCbsItem(item, ctx.dataEmissao, finalidade, anoMesOrigem);
       } catch (e) {
         erros.push(`Item ${nItem}: ${e.message}`);
         return undefined;
```

- [ ] **Passo 4: Ver os testes passarem**

```bash
npx jest tributacao
```

Esperado: todos passando

- [ ] **Passo 5: Commit**

```bash
git add src/modules/tributacao/ibs-cbs.calculator.ts src/modules/tributacao/ibs-cbs.service.spec.ts src/modules/tributacao/ibs-cbs.service.ts
git commit -m "feat: IBS/CBS de complementar e devolução segue a nota de origem"
```

### Tarefa 8: Documentação e exemplos

Os exemplos do guia foram validados na API e no schema oficial.

- [ ] **Passo 1: Atualizar o guia, o README e a coleção Bruno**

**Alterar `README.md`:**

```diff
diff --git a/README.md b/README.md
index 9080fb9..b518fbf 100644
--- a/README.md
+++ b/README.md
@@ -251,6 +251,11 @@ Para emitentes do Regime Normal, envie em cada item:
 O emissor calcula alíquotas e valores. Se forem enviados e divergirem, a API responde 400.
 Atualize a tabela oficial com `npm run cclasstrib:atualizar` e revise o diff antes do commit.
 
+### Devolução e nota complementar
+
+Envie `finalidadeEmissao` (`"2"` complementar, `"4"` devolução) e a chave da nota de origem em `chaveNotaReferenciada`.
+Em devolução de várias notas, envie a chave em cada item. Regras e exemplos: [guia de integração](docs/integracao-ibs-cbs.md#devolução-e-nota-complementar).
+
 ### ⚡ Eventos Fiscais
 
 | Método | Rota | Autenticação | Descrição |
```

**Criar `bruno/NFe/Emitir Complementar.bru`:**

```text
meta {
  name: Emitir Complementar
  type: http
  seq: 11
}

post {
  url: {{baseUrl}}/nfe/emitir
  body: json
  auth: none
}

headers {
  x-api-key: {{apiKey}}
}

body:json {
  {
    "emitenteId": "{{emitenteId}}",
    "referenciaExterna": "COMPLEMENTAR-3001",
    "naturezaOperacao": "COMPLEMENTO DE ICMS",
    "finalidadeEmissao": "2",
    "chaveNotaReferenciada": "{{chaveAcesso}}",
    "destinatario": {
      "cpfCnpj": "12345678909",
      "nome": "Cliente Exemplo",
      "logradouro": "Avenida Paulista",
      "numero": "1000",
      "bairro": "Bela Vista",
      "codigoMunicipioIbge": "3550308",
      "uf": "SP",
      "cep": "01310100"
    },
    "itens": [
      {
        "codigo": "PROD-001",
        "descricao": "Complemento de ICMS",
        "ncm": "84716052",
        "cfop": "5102",
        "unidadeComercial": "UN",
        "quantidadeComercial": 0,
        "valorUnitario": 0,
        "icmsCst": "00",
        "icmsValorTotal": 18
      }
    ]
  }
}

docs {
  Complemento de ICMS da ultima nota emitida. chaveAcesso e preenchida
  pela requisicao "Emitir NFe"; a nota precisa estar autorizada.
}

tests {
  test("deve criar a nota (201)", function () {
    expect(res.getStatus()).to.equal(201);
  });
}
```

**Criar `bruno/NFe/Emitir Devolucao.bru`:**

```text
meta {
  name: Emitir Devolucao
  type: http
  seq: 10
}

post {
  url: {{baseUrl}}/nfe/emitir
  body: json
  auth: none
}

headers {
  x-api-key: {{apiKey}}
}

body:json {
  {
    "emitenteId": "{{emitenteId}}",
    "referenciaExterna": "DEVOLUCAO-2001",
    "naturezaOperacao": "DEVOLUCAO DE COMPRA",
    "finalidadeEmissao": "4",
    "tipoDocumento": "1",
    "consumidorFinal": "0",
    "chaveNotaReferenciada": "{{chaveFornecedor}}",
    "destinatario": {
      "cpfCnpj": "44555666000181",
      "nome": "Fornecedor Exemplo Ltda",
      "indicadorIeDest": "1",
      "inscricaoEstadual": "110042490114",
      "logradouro": "Rua do Comercio",
      "numero": "500",
      "bairro": "Centro",
      "codigoMunicipioIbge": "3550308",
      "uf": "SP",
      "cep": "01310100"
    },
    "itens": [
      {
        "codigo": "PROD-001",
        "descricao": "Teclado USB",
        "ncm": "84716052",
        "cfop": "5202",
        "unidadeComercial": "UN",
        "quantidadeComercial": 1,
        "valorUnitario": 50,
        "icmsCst": "00",
        "icmsBaseCalculo": 50,
        "icmsAliquota": 18,
        "icmsValorTotal": 9,
        "pisCst": "49",
        "cofinsCst": "49",
        "ibsCbsClassificacaoTributaria": "000001",
        "ibsCbsBaseCalculo": 37.21
      }
    ]
  }
}

docs {
  Preencha chaveFornecedor no ambiente com a chave de uma nota recebida
  do fornecedor informado em destinatario.
}

tests {
  test("deve criar a nota (201)", function () {
    expect(res.getStatus()).to.equal(201);
  });
}
```

**Alterar `docs/integracao-ibs-cbs.md`:**

````diff
diff --git a/docs/integracao-ibs-cbs.md b/docs/integracao-ibs-cbs.md
index 96dfc66..5313167 100644
--- a/docs/integracao-ibs-cbs.md
+++ b/docs/integracao-ibs-cbs.md
@@ -2,7 +2,7 @@
 
 Guia para desenvolvedores de sistemas (ERPs, lojas, sistemas de gestão) que emitem NF-e pela API do emissor.
 
-Atualizado em 28/12/2026.
+Atualizado em 29/12/2026.
 
 ## O que muda para o seu sistema
 
@@ -214,11 +214,129 @@ O código 201 indica que a nota foi enviada à SEFAZ, **não que foi autorizada*
 
 Os valores calculados de IBS e CBS não vêm em campos separados no JSON. Para guardá-los, leia o XML em `GET /api/v1/nfe/:id/xml`, nos grupos `IBSCBS` (por item) e `IBSCBSTot` (total).
 
-## Devolução, complementar e ajuste
+## Devolução e nota complementar
 
-Nessas finalidades (`finalidadeEmissao` 2, 3 e 4), o cClassTrib não é obrigatório. Em devolução e complementar com cClassTrib, envie também as alíquotas da **nota de origem** (`ibsUfAliquota`, `ibsMunAliquota` e `cbsAliquota`); sem elas, o emissor usa as da data atual.
+Vale para emitentes do Regime Normal. Para o Simples Nacional, fale com o suporte do emissor antes de implementar.
 
-A API ainda não recebe a chave da nota de origem, que a SEFAZ exige em devoluções e complementares. Fale com o suporte do emissor antes de implementar essas notas.
+### Campos
+
+| Campo | Onde | Uso |
+|---|---|---|
+| `finalidadeEmissao` | nota | `"2"` complementar, `"4"` devolução |
+| `chaveNotaReferenciada` | nota | Chave da nota de origem, 44 caracteres sem pontuação |
+| `chaveNotaReferenciada` | item | Só em devolução, quando os itens vêm de notas diferentes |
+| `numeroItemReferenciado` | item | Número do item na nota de origem. Opcional, mas recomendado |
+| `percentualDevolvido` e `ipiDevolvidoValor` | item | Só em devolução: IPI cobrado na origem, se quem devolve não é contribuinte do IPI |
+| `informacoesAdicionais` | item | Texto livre. Informe o motivo da devolução se houver IPI devolvido |
+
+Envie a chave como texto: ela pode ter letras, por causa do CNPJ alfanumérico.
+
+### Devolução
+
+- Envie a chave **na nota ou nos itens, nunca nos dois**. Se for nos itens, todos precisam ter chave.
+- Não envie `pagamentos`. O emissor informa "90 - Sem pagamento".
+- Use CFOP de devolução. O `tipoDocumento` acompanha o CFOP:
+
+| Situação | `tipoDocumento` | CFOP | Destinatário |
+|---|---|---|---|
+| Devolver uma compra ao fornecedor | `"1"` (saída) | 5.xxx ou 6.xxx, ex.: 5202 | Fornecedor |
+| Receber de volta uma venda sua | `"0"` (entrada) | 1.xxx ou 2.xxx, ex.: 1202 | Cliente |
+
+- Na devolução ao fornecedor, envie `consumidorFinal: "0"`, `indicadorIeDest` e `inscricaoEstadual`. O padrão da API é consumidor final.
+- Frete, desconto e outros valores da nota devem ser só da parte devolvida. O emissor os divide entre os itens.
+
+```json
+{
+  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
+  "referenciaExterna": "DEVOLUCAO-2001",
+  "naturezaOperacao": "DEVOLUCAO DE COMPRA",
+  "finalidadeEmissao": "4",
+  "tipoDocumento": "1",
+  "consumidorFinal": "0",
+  "chaveNotaReferenciada": "35261244555666000181550010000000011123456788",
+  "destinatario": {
+    "cpfCnpj": "44555666000181",
+    "nome": "Fornecedor Exemplo Ltda",
+    "indicadorIeDest": "1",
+    "inscricaoEstadual": "110042490114",
+    "logradouro": "Rua do Comercio",
+    "numero": "500",
+    "bairro": "Centro",
+    "codigoMunicipioIbge": "3550308",
+    "uf": "SP",
+    "cep": "01310100"
+  },
+  "itens": [
+    {
+      "codigo": "PROD-001",
+      "descricao": "Teclado USB",
+      "ncm": "84716052",
+      "cfop": "5202",
+      "unidadeComercial": "UN",
+      "quantidadeComercial": 1,
+      "valorUnitario": 50,
+      "icmsCst": "00",
+      "icmsBaseCalculo": 50,
+      "icmsAliquota": 18,
+      "icmsValorTotal": 9,
+      "pisCst": "49",
+      "cofinsCst": "49",
+      "ibsCbsClassificacaoTributaria": "000001",
+      "ibsCbsBaseCalculo": 37.21
+    }
+  ]
+}
+```
+
+### Nota complementar
+
+- Envie `chaveNotaReferenciada` **na nota**. Só uma origem por nota, do mesmo emitente e da mesma UF. A origem não pode ser cancelada nem outra complementar.
+- Envie **somente a diferença**, não os valores cheios.
+- **Diferença de imposto:** use `quantidadeComercial: 0`, `valorUnitario: 0` e preencha só o imposto que falta. O total fica zerado e o emissor informa "Sem pagamento".
+- **Diferença de preço ou quantidade:** envie a diferença nos campos do item e em `pagamentos`.
+
+```json
+{
+  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
+  "referenciaExterna": "COMPLEMENTAR-3001",
+  "naturezaOperacao": "COMPLEMENTO DE ICMS",
+  "finalidadeEmissao": "2",
+  "chaveNotaReferenciada": "35261211222333000181550010000000011123456788",
+  "destinatario": {
+    "cpfCnpj": "12345678909",
+    "nome": "Cliente Exemplo",
+    "logradouro": "Avenida Paulista",
+    "numero": "1000",
+    "bairro": "Bela Vista",
+    "codigoMunicipioIbge": "3550308",
+    "uf": "SP",
+    "cep": "01310100"
+  },
+  "itens": [
+    {
+      "codigo": "PROD-001",
+      "descricao": "Complemento de ICMS",
+      "ncm": "84716052",
+      "cfop": "5102",
+      "unidadeComercial": "UN",
+      "quantidadeComercial": 0,
+      "valorUnitario": 0,
+      "icmsCst": "00",
+      "icmsValorTotal": 18
+    }
+  ]
+}
+```
+
+### IBS/CBS nessas notas (Regime Normal)
+
+- **Origem de 2027 em diante:** o cClassTrib é obrigatório, como em uma nota normal.
+- **Origem até 2026:** o cClassTrib é opcional.
+- O emissor usa as alíquotas do ano da **nota de origem**, lido na chave. Não é preciso enviá-las.
+
+### Ajuste (`finalidadeEmissao: "3"`)
+
+Não envie cClassTrib nem `pagamentos`. O grupo de IBS/CBS deixará de ser aceito nessas notas.
 
 ## Checklist
 
@@ -229,6 +347,7 @@ A API ainda não recebe a chave da nota de origem, que a SEFAZ exige em devoluç
 - [ ] IBS e CBS fora do total e da cobrança até 28/02/2027
 - [ ] Mensagens de erro 400 exibidas ao usuário
 - [ ] Verificação do `status` nas respostas 201
+- [ ] Chave da nota de origem gravada e enviada em devoluções e complementares
 - [ ] Produtos existentes classificados antes da entrada em produção
 
 ### Testes em homologação
@@ -241,6 +360,9 @@ A API ainda não recebe a chave da nota de origem, que a SEFAZ exige em devoluç
 | Item sem cClassTrib | 400 |
 | `000001` com `ibsCbsCst: "200"` | 400 |
 | Nota com itens de códigos diferentes | 201, `AUTORIZADA` |
+| Devolução com `chaveNotaReferenciada` | 201, `AUTORIZADA` |
+| Devolução sem `chaveNotaReferenciada` | 400 |
+| Complementar de ICMS com quantidade zero | 201, `AUTORIZADA` |
 
 ## Referências
 
````

- [ ] **Passo 2: Criar a variável `chaveFornecedor` no ambiente do Bruno**

Ela guarda a chave de uma nota recebida do fornecedor usado no exemplo.

- [ ] **Passo 3: Commit**

```bash
git add README.md docs/integracao-ibs-cbs.md bruno
git commit -m "docs: devolução e nota complementar"
```

### Tarefa 9: Verificação final

- [ ] **Passo 1: Rodar testes e build**

```bash
npm test && npm run build
```

Esperado: 77 testes passando e build sem erros

- [ ] **Passo 2: Emitir em homologação**

Exige um emitente do Regime Normal com certificado A1 válido e `SEFAZ_FORCE_HOMOLOGACAO=true`. Siga a ordem: as notas 2 a 4 usam a chave da nota 1.

| # | Caso | Esperado |
|---|---|---|
| 1 | Venda normal com frete e desconto, dois itens | cStat 100 (confirma a assinatura e a divisão) |
| 2 | Complementar de ICMS da nota 1, quantidade zero | cStat 100 |
| 3 | Devolução parcial da nota 1 pelo cliente: `tipoDocumento: "0"`, CFOP 1.202 | cStat 100 |
| 4 | Complementar de preço da nota 1 | cStat 100 |
| 5 | Devolução ao fornecedor com a chave no item, CFOP 5.202 | cStat 100 |
| 6 | Devolução com IPI devolvido | cStat 100, com o IPI somado em `vNF` |
| 7 | Devolução sem chave | Erro 400, sem consumir número |

Se a nota 1 voltar com a rejeição 297, pare: a assinatura ainda tem problema.

- [ ] **Passo 3: Conferir com o contador**

Validar os XMLs autorizados, os CFOP e o tratamento do IPI na devolução.
