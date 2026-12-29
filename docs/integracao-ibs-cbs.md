# Integração: IBS/CBS e cClassTrib na NF-e

Guia para desenvolvedores de sistemas (ERPs, lojas, sistemas de gestão) que emitem NF-e pela API do emissor.

Atualizado em 29/12/2026.

Se o cliente vende com substituição tributária, pela internet ou a consumidores de outro estado, leia também o [guia de ST e venda pela internet](integracao-icms-st-e-internet.md).

## O que muda para o seu sistema

A Reforma Tributária criou dois tributos, IBS e CBS, que precisam constar em cada item da NF-e. Para informá-los, a nota usa o **cClassTrib**, um código de 6 dígitos que define como o item é tributado.

Se o emitente é do **Regime Normal** (`regimeTributario: "3"`), seu sistema precisa enviar em cada item:

1. o cClassTrib;
2. a base de cálculo de IBS/CBS, quando o item é tributado.

**Uma nota normal com algum item sem cClassTrib é recusada com erro 400**, em homologação e em produção.

O emissor calcula alíquotas e valores e monta o XML. Você não precisa implementar esse cálculo.

| Emitente | O que fazer |
|---|---|
| Regime Normal (`"3"`) | Implementar este guia |
| Simples Nacional (`"1"` ou `"2"`) | Nada por enquanto. Se os campos forem enviados, serão ignorados |

## Campos novos no item

Endpoints: `POST /api/v1/nfe/emitir` e `POST /api/v1/nfe/preview-danfe`. A autenticação não muda (header `x-api-key`).

| Campo em `itens[]` | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `ibsCbsClassificacaoTributaria` | string | Sim | cClassTrib, 6 dígitos. Ex.: `"000001"` |
| `ibsCbsBaseCalculo` | number | Se o CST for 000, 200 ou 830 | Base de cálculo do item, em reais |
| `ibsCbsCst` | string | Não | CST, 3 dígitos. Se enviado, precisa ser igual aos 3 primeiros dígitos do cClassTrib |

Envie os códigos como **texto**, para não perder os zeros à esquerda, e a base como **número**.

A API também aceita `ibsUfAliquota`, `ibsUfValor`, `ibsMunAliquota`, `ibsMunValor`, `cbsAliquota` e `cbsValor`. **Recomendamos não enviá-los.** Se forem enviados, a API os compara com o próprio cálculo e recusa a nota se houver diferença (nos valores, a tolerância é de R$ 0,01).

## Exemplo

Dois produtos: um com tributação integral e um da cesta básica, com redução de 100%.

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "PEDIDO-1001",
  "naturezaOperacao": "VENDA DE MERCADORIA",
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
      "descricao": "Teclado USB",
      "ncm": "84716052",
      "cfop": "5102",
      "unidadeComercial": "UN",
      "quantidadeComercial": 2,
      "valorUnitario": 50,
      "icmsCst": "00",
      "icmsBaseCalculo": 100,
      "icmsAliquota": 18,
      "icmsValorTotal": 18,
      "pisCst": "01",
      "pisBaseCalculo": 82,
      "pisAliquota": 1.65,
      "pisValor": 1.35,
      "cofinsCst": "01",
      "cofinsBaseCalculo": 82,
      "cofinsAliquota": 7.6,
      "cofinsValor": 6.23,
      "ibsCbsClassificacaoTributaria": "000001",
      "ibsCbsBaseCalculo": 74.42
    },
    {
      "codigo": "PROD-002",
      "descricao": "Arroz branco 5 kg",
      "ncm": "10063021",
      "cfop": "5102",
      "unidadeComercial": "UN",
      "quantidadeComercial": 2,
      "valorUnitario": 25,
      "icmsCst": "40",
      "pisCst": "06",
      "cofinsCst": "06",
      "ibsCbsClassificacaoTributaria": "200003",
      "ibsCbsBaseCalculo": 50
    }
  ],
  "pagamentos": [{ "formaPagamento": "01", "valorPagamento": 150 }]
}
```

Os valores de ICMS, PIS e COFINS são ilustrativos. Use a tributação real do emitente.

## Como calcular a base

A base parte do valor da operação do item (LC 214/2025, art. 12):

```text
  valor bruto do item
+ frete, seguro, juros e outros valores cobrados do cliente (parte do item)
- desconto incondicional (parte do item)
- ICMS, ISS, PIS e COFINS da operação
= ibsCbsBaseCalculo
```

- IPI, IBS e CBS também não entram na base. Se algum deles estiver embutido no valor do item, retire-o.
- A exclusão de ICMS, ISS, PIS e COFINS vale de 2026 a 2032.
- No exemplo: 100,00 − 18,00 (ICMS) − 1,35 (PIS) − 6,23 (COFINS) = **74,42**.

O emissor usa a base recebida e **não confere como ela foi composta**. Há casos especiais na lei; valide a regra com a contabilidade de cada empresa.

## De onde vem o cClassTrib

O código depende do produto **e da operação**: o mesmo produto pode ter códigos diferentes em uma venda, uma exportação ou uma doação. O NCM ajuda, mas nem sempre basta.

Sugestão para o seu sistema:

1. crie um campo de cClassTrib padrão no cadastro do produto;
2. permita trocar o código conforme a operação (CFOP ou natureza da operação);
3. deixe a contabilidade de cada empresa definir e aprovar os códigos.

**Não use `000001` como padrão automático.** A nota pode ser autorizada com a tributação errada.

Alguns códigos comuns:

| cClassTrib | Uso | Base |
|---|---|---|
| `000001` | Tributação integral | Sim |
| `200003` | Cesta básica (Anexo I da LC 214), redução de 100% | Sim |
| `200034` | Alimentos do Anexo VII, redução de 60% | Sim |
| `410004` | Exportação | Não |
| `410999` | Operação não onerosa sem previsão de tributação | Não |

A lista completa está na [tabela oficial](https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria). Ela é atualizada várias vezes por ano, então mantenha os códigos em cadastro, não fixos no programa.

### Códigos ainda não aceitos

Estes códigos existem na tabela oficial, mas o emissor ainda os recusa:

| CST | Operação |
|---|---|
| 510, 515 | Diferimento |
| 550 | Suspensão |
| 620 | Combustíveis (tributação monofásica) |
| 800, 810, 811 | Transferência de crédito e ajustes |
| 200 | Somente `200022`, `200024` e `200054` |
| 410 | Somente `410026` e `410030` |

Se a sua empresa cliente faz alguma dessas operações, fale com o suporte do emissor antes de integrar. Não troque o código por outro só para a nota passar.

## Alíquotas e cobrança

O emissor escolhe a alíquota pela data de emissão:

| Emissão | IBS estadual | IBS municipal | CBS |
|---|---|---|---|
| 2026 | 0,1% | 0% | 0,9% |
| 2027 | 0,05% | 0,05% | 10,4% |

**Até 28/02/2027, IBS e CBS são só para teste.** Eles aparecem no XML, mas:

- não some IBS e CBS ao total da nota, ao pagamento ou às parcelas;
- não cobre esses valores do cliente.

A cobrança começa em **01/03/2027**. A forma de compor preço e total a partir dessa data ainda será definida em uma nova versão deste guia. Por isso, não fixe no seu código a regra "IBS e CBS nunca entram no total".

## Respostas e erros

### Erro 400: dados de IBS/CBS inválidos

A nota não é criada e **nenhum número é consumido**. Corrija e envie de novo. A API lista os problemas de IBS/CBS de todos os itens de uma vez:

```json
{
  "message": [
    "Item 1: ibsCbsClassificacaoTributaria (cClassTrib) é obrigatório",
    "Item 2: ibsCbsBaseCalculo é obrigatório para o cClassTrib 200003"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

| Mensagem | O que fazer |
|---|---|
| `ibsCbsClassificacaoTributaria (cClassTrib) é obrigatório` | Preencher o código no cadastro do produto |
| `ibsCbsBaseCalculo é obrigatório para o cClassTrib …` | Enviar a base |
| `cClassTrib … não existe na tabela oficial` | Conferir o código e os zeros à esquerda |
| `cClassTrib … exige CST …, mas foi informado …` | Corrigir o CST ou deixar de enviá-lo |
| `cClassTrib … não é permitido em NF-e modelo 55` | Escolher outro código com a contabilidade |
| `cClassTrib … está fora de vigência em …` | Atualizar o código no cadastro |
| `cClassTrib … exige um grupo do XML ainda não suportado pelo emissor` | Ver "Códigos ainda não aceitos" |
| `… informado (…) difere do esperado (…)` | Deixar de enviar alíquotas e valores de IBS/CBS |

Mostre a mensagem ao usuário e trate `message` como **lista ou texto**: outros erros da API chegam como texto simples.

### Resposta 201: confira o `status`

O código 201 indica que a nota foi enviada à SEFAZ, **não que foi autorizada**:

| `status` | Significado |
|---|---|
| `AUTORIZADA` | Nota válida |
| `REJEITADA` | A SEFAZ recusou. Veja `cStat` e `xMotivo`. O número já foi usado |

Os valores calculados de IBS e CBS não vêm em campos separados no JSON. Para guardá-los, leia o XML em `GET /api/v1/nfe/:id/xml`, nos grupos `IBSCBS` (por item) e `IBSCBSTot` (total).

## Devolução e nota complementar

Vale para emitentes do Regime Normal. Para o Simples Nacional, fale com o suporte do emissor antes de implementar.

### Campos

| Campo | Onde | Uso |
|---|---|---|
| `finalidadeEmissao` | nota | `"2"` complementar, `"4"` devolução |
| `chaveNotaReferenciada` | nota | Chave da nota de origem, 44 caracteres sem pontuação |
| `chaveNotaReferenciada` | item | Só em devolução, quando os itens vêm de notas diferentes |
| `numeroItemReferenciado` | item | Número do item na nota de origem. Opcional, mas recomendado |
| `percentualDevolvido` e `ipiDevolvidoValor` | item | Só em devolução: IPI cobrado na origem, se quem devolve não é contribuinte do IPI |
| `informacoesAdicionais` | item | Texto livre. Informe o motivo da devolução se houver IPI devolvido |

Envie a chave como texto: ela pode ter letras, por causa do CNPJ alfanumérico.

### Devolução

- Envie a chave **na nota ou nos itens, nunca nos dois**. Se for nos itens, todos precisam ter chave.
- Não envie `pagamentos`. O emissor informa "90 - Sem pagamento".
- Use CFOP de devolução. O `tipoDocumento` acompanha o CFOP:

| Situação | `tipoDocumento` | CFOP | Destinatário |
|---|---|---|---|
| Devolver uma compra ao fornecedor | `"1"` (saída) | 5.xxx ou 6.xxx, ex.: 5202 | Fornecedor |
| Receber de volta uma venda sua | `"0"` (entrada) | 1.xxx ou 2.xxx, ex.: 1202 | Cliente |

- Na devolução ao fornecedor, envie `consumidorFinal: "0"`, `indicadorIeDest` e `inscricaoEstadual`. O padrão da API é consumidor final.
- Se a venda foi entregue em endereço diferente do endereço do comprador, envie também [`retirada`](integracao-icms-st-e-internet.md#devolução-dessas-vendas).
- Frete, desconto e outros valores da nota devem ser só da parte devolvida. O emissor os divide entre os itens.

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "DEVOLUCAO-2001",
  "naturezaOperacao": "DEVOLUCAO DE COMPRA",
  "finalidadeEmissao": "4",
  "tipoDocumento": "1",
  "consumidorFinal": "0",
  "chaveNotaReferenciada": "35261244555666000181550010000000011123456788",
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
```

### Nota complementar

- Envie `chaveNotaReferenciada` **na nota**. Só uma origem por nota, do mesmo emitente e da mesma UF. A origem não pode ser cancelada nem outra complementar.
- Envie **somente a diferença**, não os valores cheios.
- **Diferença de imposto:** use `quantidadeComercial: 0`, `valorUnitario: 0` e preencha só o imposto que falta. O total fica zerado e o emissor informa "Sem pagamento".
- **Diferença de preço ou quantidade:** envie a diferença nos campos do item e em `pagamentos`.

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "COMPLEMENTAR-3001",
  "naturezaOperacao": "COMPLEMENTO DE ICMS",
  "finalidadeEmissao": "2",
  "chaveNotaReferenciada": "35261211222333000181550010000000011123456788",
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
```

### IBS/CBS nessas notas (Regime Normal)

- **Origem de 2027 em diante:** o cClassTrib é obrigatório, como em uma nota normal.
- **Origem até 2026:** o cClassTrib é opcional.
- O emissor usa as alíquotas do ano da **nota de origem**, lido na chave. Não é preciso enviá-las.

### Ajuste (`finalidadeEmissao: "3"`)

Não envie cClassTrib nem `pagamentos`. O grupo de IBS/CBS deixará de ser aceito nessas notas.

## Checklist

- [ ] Cadastro de produto com cClassTrib, guardado como texto
- [ ] Troca do código conforme a operação
- [ ] Cálculo da base por item, validado pela contabilidade
- [ ] Envio de `ibsCbsClassificacaoTributaria` e `ibsCbsBaseCalculo`
- [ ] IBS e CBS fora do total e da cobrança até 28/02/2027
- [ ] Mensagens de erro 400 exibidas ao usuário
- [ ] Verificação do `status` nas respostas 201
- [ ] Chave da nota de origem gravada e enviada em devoluções e complementares
- [ ] Produtos existentes classificados antes da entrada em produção

### Testes em homologação

| Teste | Resultado esperado |
|---|---|
| Item com `000001` e base | 201, `AUTORIZADA` |
| Item com `200003` e base | 201, `AUTORIZADA`, IBS e CBS zerados no XML |
| Item com `410999`, sem base | 201, `AUTORIZADA` |
| Item sem cClassTrib | 400 |
| `000001` com `ibsCbsCst: "200"` | 400 |
| Nota com itens de códigos diferentes | 201, `AUTORIZADA` |
| Devolução com `chaveNotaReferenciada` | 201, `AUTORIZADA` |
| Devolução sem `chaveNotaReferenciada` | 400 |
| Complementar de ICMS com quantidade zero | 201, `AUTORIZADA` |

## Referências

- [Tabela oficial de cClassTrib](https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria)
- [Notas técnicas e schemas da NF-e](https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos): NT 2025.002 v1.62 (leiaute e prazos) e IT 2026.002 v2.00 (alíquota da CBS)
- [Lei Complementar 214/2025](https://www.planalto.gov.br/ccivil_03/leis/lcp/Lcp214.htm), art. 12 (base de cálculo)
