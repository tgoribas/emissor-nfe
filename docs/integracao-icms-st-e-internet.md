# Integração: substituição tributária e venda pela internet

Guia para desenvolvedores de sistemas que emitem NF-e pela API do emissor. Complementa o [guia de IBS/CBS](integracao-ibs-cbs.md), que continua valendo para todas as notas.

Atualizado em 29/12/2026. Vale para emitentes do **Regime Normal** (`regimeTributario: "3"`). Para o Simples Nacional, fale com o suporte do emissor antes de implementar.

## O que implementar

| Se o cliente… | Leia |
|---|---|
| vende produto com substituição tributária (ST) | [Substituição tributária](#substituição-tributária) |
| vende pela internet, telefone ou marketplace | [Venda a distância](#venda-a-distância) |
| entrega em endereço diferente do endereço do comprador | [Entrega em outro endereço](#entrega-em-outro-endereço) |
| vende a consumidor final de outro estado, por qualquer canal | [DIFAL](#difal) |

O emissor **não calcula ICMS, ICMS-ST, FCP nem DIFAL**: seu sistema envia as bases, as alíquotas e os valores. O emissor confere se os dados estão completos, soma os totais e monta o XML.

Percentuais vão como número: `18` significa 18%.

## Substituição tributária

### Qual CST usar

| `icmsCst` | Situação | Grupos de campos |
|---|---|---|
| `"10"` | Tributada, e você cobra a ST do cliente | ICMS próprio + ST |
| `"30"` | Isenta, e você cobra a ST do cliente | ST |
| `"60"` | A ST já foi paga antes (caso comum no varejo) | ST retida, se a UF exigir |
| `"70"` | Base reduzida, e você cobra a ST do cliente | ICMS próprio + `icmsReducaoBaseCalculo` + ST |
| `"90"` | Outras | ICMS próprio e ST, conforme o caso |

Também são aceitos `"00"`, `"20"`, `"40"`, `"41"` e `"50"`. Outros CST são recusados com erro 400.

### Campos do item

| Campo em `itens[]` | Obrigatório | Descrição |
|---|---|---|
| `cest` | CST 10, 30, 60 e 70; CST 90 com ST | Código CEST, 7 dígitos sem pontos, como texto |
| `icmsStBaseCalculo` | Ao cobrar ST | Base da ST |
| `icmsStAliquota` | Ao cobrar ST | Alíquota interna da UF de destino, sem o FCP |
| `icmsStValor` | Ao cobrar ST | Valor da ST, já descontado o ICMS próprio |
| `icmsStMva` | Se a base usa MVA | Margem de valor agregado, em % |
| `icmsStModBc` | Se a base **não** usa MVA | `"0"` preço tabelado, `"1"` lista negativa, `"2"` lista positiva, `"3"` lista neutra, `"5"` pauta, `"6"` valor da operação |
| `icmsStReducaoBaseCalculo` | Não | Redução da base da ST, em % |
| `fcpStBaseCalculo`, `fcpStPercentual`, `fcpStValor` | Se houver FCP da ST | Envie os três juntos |

FCP da operação própria (CST 00, 10, 20, 70 e 90): `fcpBaseCalculo`, `fcpPercentual` e `fcpValor`. No CST 00, a base não é usada.

### Total da nota

O ICMS-ST e o FCP da ST são **somados ao total da nota**. Inclua os dois em `pagamentos` e nas parcelas. Não envie `valorTotalNfe`: o emissor calcula.

### Exemplo: indústria vende a uma loja e cobra a ST

```text
ICMS próprio  100,00 × 18%                     = 18,00
Base da ST    100,00 + 40% (MVA)               = 140,00
ICMS-ST       140,00 × 18% − 18,00             = 7,20
Total da nota 100,00 + 7,20                    = 107,20
```

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "PEDIDO-ST-4001",
  "naturezaOperacao": "VENDA COM SUBSTITUICAO TRIBUTARIA",
  "consumidorFinal": "0",
  "destinatario": {
    "cpfCnpj": "44555666000181",
    "nome": "Loja Exemplo Ltda",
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
      "codigo": "PROD-010",
      "descricao": "Produto com ST",
      "ncm": "84716052",
      "cest": "2106300",
      "cfop": "5401",
      "unidadeComercial": "UN",
      "quantidadeComercial": 2,
      "valorUnitario": 50,
      "icmsCst": "10",
      "icmsBaseCalculo": 100,
      "icmsAliquota": 18,
      "icmsValorTotal": 18,
      "icmsStMva": 40,
      "icmsStBaseCalculo": 140,
      "icmsStAliquota": 18,
      "icmsStValor": 7.2,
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
    }
  ],
  "pagamentos": [{ "formaPagamento": "15", "indicadorPagamento": "1", "valorPagamento": 107.2 }]
}
```

Os códigos e valores dos exemplos são ilustrativos. O CEST, a MVA e as alíquotas dependem do produto e da UF.

### CST 60: ST já paga

Envie `icmsCst: "60"` e `cest`. **Algumas UFs exigem mais dados**, e a SEFAZ rejeita a nota sem eles. O emissor não confere essa exigência; confirme com a contabilidade.

| Venda | Campos que a UF pode exigir | Rejeição |
|---|---|---|
| Para revenda (`consumidorFinal: "0"`) | `icmsStRetidoBaseCalculo`, `icmsStRetidoAliquota`, `icmsStRetidoValor` | 938 |
| Para consumidor final (`consumidorFinal: "1"`) | `icmsEfetivoBaseCalculo`, `icmsEfetivoAliquota`, `icmsEfetivoValor` e, se houver, `icmsEfetivoReducaoBaseCalculo` | 906 |

Os valores retidos vêm da **nota de compra** do produto: grave-os na entrada da mercadoria. `icmsStRetidoAliquota` é a alíquota final ao consumidor, com o FCP somado.

Opcionais: `icmsSubstitutoValor` (ICMS próprio do fornecedor) e o FCP retido em `fcpStRetidoBaseCalculo`, `fcpStRetidoPercentual` e `fcpStRetidoValor`.

Valores retidos e efetivos são informativos: não entram no total da nota.

## Venda a distância

### Como o cliente comprou

Envie `presencaComprador` na nota. Se não for enviado, a API assume `"1"`, venda presencial.

| `presencaComprador` | Situação | `indicadorIntermediador` |
|---|---|---|
| `"1"` | Presencial | Opcional |
| `"2"` | Internet | **Obrigatório** |
| `"3"` | Telefone | **Obrigatório** |
| `"9"` | Outros, a distância | **Obrigatório** |
| `"5"` | Presencial, fora do estabelecimento | Não enviar |
| `"0"` | Não se aplica | Não enviar |

O indicador é obrigatório em vendas. Em devolução, complementar e ajuste, é opcional.

### Site próprio ou marketplace

| `indicadorIntermediador` | Situação | `intermediador` |
|---|---|---|
| `"0"` | Site próprio ou sem intermediador | Não enviar |
| `"1"` | Marketplace ou plataforma de terceiros | Obrigatório |

```json
{
  "presencaComprador": "2",
  "indicadorIntermediador": "1",
  "intermediador": {
    "cnpj": "11222333000181",
    "identificador": "loja-exemplo"
  }
}
```

- `cnpj`: CNPJ do marketplace, não o da empresa que processa o pagamento.
- `identificador`: usuário ou perfil do vendedor no marketplace, de 2 a 60 caracteres.

### Pagamento

| Forma | `formaPagamento` |
|---|---|
| Cartão de crédito / débito | `"03"` / `"04"` |
| Boleto | `"15"` |
| PIX dinâmico | `"17"` |
| Outros | `"99"`, com `descricaoPagamento` (2 a 60 caracteres) |

`descricaoPagamento` só é aceito com `"99"`.

Em cartão (`"03"` e `"04"`) e PIX dinâmico (`"17"`), a SEFAZ exige os dados da transação. O emissor preenche o mínimo sozinho: se você não enviar nada, a nota sai como pagamento **não integrado**. Para informar a transação, use estes campos em cada item de `pagamentos`:

| Campo | Descrição |
|---|---|
| `tipoIntegracao` | `"1"`: integrado ao sistema de venda (TEF, e-commerce, POS integrado). `"2"`: não integrado (padrão) |
| `cnpjInstituicaoPagamento` | CNPJ da credenciadora do cartão ou da instituição do PIX. Obrigatório com `tipoIntegracao: "1"` |
| `codigoAutorizacao` | Autorização do cartão ou identificador da transação PIX, até 128 caracteres. Obrigatório com `tipoIntegracao: "1"` |
| `bandeira` | Só para cartão, 2 dígitos conforme a tabela da NF-e. Ex.: `"01"` Visa, `"02"` Mastercard |

```json
{
  "pagamentos": [{
    "formaPagamento": "17",
    "valorPagamento": 100,
    "tipoIntegracao": "1",
    "cnpjInstituicaoPagamento": "11222333000181",
    "codigoAutorizacao": "E1122233320261229100000000000001"
  }]
}
```

Esses campos não são aceitos nas outras formas de pagamento.

## Entrega em outro endereço

Use o objeto `entrega` quando a mercadoria vai para um endereço diferente do endereço do comprador: presente, entrega no trabalho ou retirada na loja. O `destinatario` continua sendo **quem comprou**.

| Campo em `entrega` | Obrigatório | Descrição |
|---|---|---|
| `logradouro`, `numero`, `bairro` | Sim | Endereço |
| `codigoMunicipioIbge`, `municipio`, `uf`, `cep` | Sim | O código do município precisa ser da UF informada |
| `complemento`, `telefone` | Não | |
| `nome` e `cpfCnpj` | Não | Quem recebe, se não for o comprador. Ao enviar `nome`, envie também `cpfCnpj` |

```json
{
  "entrega": {
    "nome": "Beatriz Exemplo",
    "cpfCnpj": "11144477735",
    "logradouro": "Avenida Afonso Pena",
    "numero": "1000",
    "bairro": "Centro",
    "codigoMunicipioIbge": "3106200",
    "municipio": "Belo Horizonte",
    "uf": "MG",
    "cep": "30130002"
  }
}
```

- **Não tem o CPF de quem recebe?** Envie só o endereço. A nota usa o documento do comprador.
- Envie `entrega` somente se o endereço for diferente, e só em nota de saída.
- O DANFE mostra o local de entrega nas informações complementares.

### A UF de entrega define o imposto

É a UF onde a mercadoria é **entregue**, não a do comprador, que define o CFOP, a alíquota de ICMS e o estado que recebe o DIFAL. Exemplos para um emitente de SP que vende a consumidor final:

| Comprador | Entrega | CFOP | DIFAL |
|---|---|---|---|
| SP | SP | 5.xxx | Não |
| SP | MG | 6.xxx | Para MG |
| MG | SP, inclusive retirada na loja | 5.xxx | Não |
| MG | BA | 6.xxx, alíquota de 7% | Para a BA |

Calcule os impostos **depois** de conhecer o endereço de entrega.

Quando o comprador e a entrega estão em UFs diferentes, algumas SEFAZ podem rejeitar a nota (rejeições 521 e 523, opcionais por UF). Teste esses casos em homologação. Se o comprador for contribuinte do ICMS, confirme antes com a contabilidade se a entrega em outra UF é permitida.

### Devolução dessas vendas

Quando o cliente devolve uma venda que teve `entrega`, emita a nota de devolução (entrada) com o objeto `retirada`: o endereço **de onde a mercadoria volta**. Os campos e as regras são os mesmos de `entrega`.

| | Venda | Devolução |
|---|---|---|
| `tipoDocumento` | `"1"` | `"0"` |
| Local | `entrega` | `retirada`, em geral com o mesmo endereço |
| `destinatario` | Quem comprou | Quem comprou |
| CFOP, entrega na UF do emitente | 5.xxx | 1.xxx, ex.: 1202 |
| CFOP, entrega em outra UF | 6.xxx | 2.xxx, ex.: 2202 |

- **Guarde o local de entrega da venda.** O emissor não o busca na nota de origem. Se a UF de entrega era diferente da UF do comprador e você não enviar `retirada`, a nota pode ser autorizada com a UF e a alíquota de DIFAL erradas.
- A devolução anula os impostos da venda: use a mesma alíquota de ICMS e, se a venda teve DIFAL, envie também os campos de DIFAL.
- Em devolução parcial, envie só os valores da parte devolvida. A SEFAZ rejeita totais maiores que os da nota de origem.
- As demais regras de devolução estão no [guia de IBS/CBS](integracao-ibs-cbs.md#devolução-e-nota-complementar).

Exemplo: devolução de um presente comprado por cliente de SP e entregue em MG.

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "DEVOLUCAO-7001",
  "naturezaOperacao": "DEVOLUCAO DE VENDA",
  "finalidadeEmissao": "4",
  "tipoDocumento": "0",
  "consumidorFinal": "1",
  "chaveNotaReferenciada": "35261211222333000181550010000000011123456788",
  "destinatario": {
    "cpfCnpj": "12345678909",
    "nome": "Cliente Exemplo",
    "indicadorIeDest": "9",
    "logradouro": "Avenida Paulista",
    "numero": "1000",
    "bairro": "Bela Vista",
    "codigoMunicipioIbge": "3550308",
    "municipio": "Sao Paulo",
    "uf": "SP",
    "cep": "01310100"
  },
  "retirada": {
    "nome": "Beatriz Exemplo",
    "cpfCnpj": "11144477735",
    "logradouro": "Avenida Afonso Pena",
    "numero": "1000",
    "bairro": "Centro",
    "codigoMunicipioIbge": "3106200",
    "municipio": "Belo Horizonte",
    "uf": "MG",
    "cep": "30130002"
  },
  "itens": [
    {
      "codigo": "PROD-001",
      "descricao": "Teclado USB",
      "ncm": "84716052",
      "cfop": "2202",
      "unidadeComercial": "UN",
      "quantidadeComercial": 2,
      "valorUnitario": 50,
      "origem": "0",
      "icmsCst": "00",
      "icmsBaseCalculo": 100,
      "icmsAliquota": 12,
      "icmsValorTotal": 12,
      "icmsBaseCalculoUfDestino": 100,
      "icmsAliquotaInternaUfDestino": 18,
      "icmsValorUfDestino": 6,
      "pisCst": "98",
      "cofinsCst": "98",
      "ibsCbsClassificacaoTributaria": "000001",
      "ibsCbsBaseCalculo": 74.42
    }
  ]
}
```

## DIFAL

Quem vende a consumidor final não contribuinte de outro estado deve a esse estado a diferença entre as alíquotas de ICMS. O DIFAL é **obrigatório** quando todas as condições são verdadeiras:

- mercadoria entregue em outra UF (a de `entrega`, se enviada; senão, a do destinatário);
- `consumidorFinal: "1"` (padrão da API);
- `indicadorIeDest: "9"` (padrão da API quando não há inscrição estadual);
- item tributado (CST diferente de 40 e 41).

Fora dessas condições, não envie os campos: a nota é recusada.

| Campo em `itens[]` | Obrigatório | Descrição |
|---|---|---|
| `icmsBaseCalculoUfDestino` | Sim | Base do ICMS na UF de destino |
| `icmsAliquotaInternaUfDestino` | Sim | Alíquota interna da UF de destino, sem o FCP |
| `icmsValorUfDestino` | Sim | Valor do DIFAL, sem o FCP |
| `fcpBaseCalculoUfDestino`, `fcpPercentualUfDestino`, `fcpValorUfDestino` | Se a UF cobra FCP | Envie os três juntos |

O emissor preenche a alíquota interestadual. Em `icmsAliquota`, use a mesma:

| Alíquota | Quando |
|---|---|
| 4% | Produto importado: `origem` 1, 2, 3 ou 8 |
| 7% | Do Sul ou Sudeste (exceto ES) para Norte, Nordeste, Centro-Oeste ou ES |
| 12% | Demais casos |

O DIFAL **não é somado** ao total da nota nem cobrado à parte do cliente. Ele é recolhido pela empresa, por guia própria ou apuração, conforme a UF.

### Exemplo: site próprio em SP vende a consumidor de MG

```text
ICMS de SP    100,00 × 12%                     = 12,00
DIFAL de MG   100,00 × (18% − 12%)             = 6,00
Total da nota                                  = 100,00
```

```json
{
  "emitenteId": "3f2b8c1e-5d4a-4b6f-8a9c-1d2e3f4a5b6c",
  "referenciaExterna": "SITE-5001",
  "naturezaOperacao": "VENDA DE MERCADORIA",
  "presencaComprador": "2",
  "indicadorIntermediador": "0",
  "consumidorFinal": "1",
  "destinatario": {
    "cpfCnpj": "12345678909",
    "nome": "Cliente Exemplo",
    "indicadorIeDest": "9",
    "logradouro": "Avenida Afonso Pena",
    "numero": "1000",
    "bairro": "Centro",
    "codigoMunicipioIbge": "3106200",
    "municipio": "Belo Horizonte",
    "uf": "MG",
    "cep": "30130002"
  },
  "itens": [
    {
      "codigo": "PROD-001",
      "descricao": "Teclado USB",
      "ncm": "84716052",
      "cfop": "6108",
      "unidadeComercial": "UN",
      "quantidadeComercial": 2,
      "valorUnitario": 50,
      "origem": "0",
      "icmsCst": "00",
      "icmsBaseCalculo": 100,
      "icmsAliquota": 12,
      "icmsValorTotal": 12,
      "icmsBaseCalculoUfDestino": 100,
      "icmsAliquotaInternaUfDestino": 18,
      "icmsValorUfDestino": 6,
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
    }
  ],
  "pagamentos": [{ "formaPagamento": "17", "valorPagamento": 100 }]
}
```

Neste exemplo, o DIFAL também foi retirado das bases de PIS, COFINS e IBS/CBS. Confirme esse critério, e a forma de calcular a base do DIFAL em cada UF, com a contabilidade.

## Erros 400

A nota não é criada e nenhum número é consumido. `message` traz a lista de problemas da nota e dos itens.

| Mensagem | O que fazer |
|---|---|
| `icmsCst … não é suportado` | Usar um dos CST listados neste guia |
| `cest é obrigatório para o icmsCst …` | Preencher o CEST no cadastro do produto |
| `envie icmsStBaseCalculo, icmsStAliquota e icmsStValor` | Enviar os três campos, mesmo que algum seja zero |
| `envie icmsStModBc, ou icmsStMva …` | Informar como a base da ST foi formada |
| `icmsCst … não admite ICMS-ST` | Trocar o CST ou deixar de enviar a ST |
| `icmsCst … não é aceito em venda a não contribuinte` | Rever o CST ou o `indicadorIeDest` |
| `informe o DIFAL …` | Enviar os campos de DIFAL. Se o comprador for contribuinte, corrigir `indicadorIeDest` |
| `DIFAL só é aceito em operação com outra UF …` | Deixar de enviar os campos de DIFAL |
| `icmsAliquota … acima da interestadual` | Usar 4%, 7% ou 12%, conforme a tabela |
| `em venda com DIFAL, envie o FCP em fcpValorUfDestino …` | Mover o FCP para os campos da UF de destino |
| `envie indicadorIntermediador …` | Enviar `"0"` ou `"1"` |
| `envie intermediador …` | Enviar CNPJ e identificador do marketplace |
| `CFOP … não combina com a operação entre … e …` | Usar 5.xxx (ou 1.xxx na entrada) dentro da UF e 6.xxx (ou 2.xxx) entre UFs, pela UF de entrega ou retirada |
| `entrega.cpfCnpj é obrigatório …` | Enviar o documento da pessoa ou deixar de enviar `nome`. Vale também para `retirada` |
| `entrega.codigoMunicipioIbge … não é de …` | Corrigir o município ou a UF do local. Vale também para `retirada` |
| `entrega só é aceita em nota de saída …` | Em devolução de venda, usar `retirada` |
| `retirada só é aceita em nota de entrada …` | Em venda, usar `entrega` |
| `descricaoPagamento é obrigatório …` | Descrever a forma de pagamento 99 |
| `tipoIntegracao "1" exige …` | Enviar CNPJ da instituição e código de autorização, ou usar `"2"` |
| `… só são aceitos com formaPagamento 03, 04 ou 17` | Deixar de enviar os dados da transação |
| `… tem caracteres que a SEFAZ não aceita` | Retirar emojis e símbolos como € e ™. Travessões, aspas curvas e quebras de linha são trocados pelo emissor |

## Ainda não aceito

- Diferimento (CST 51) e combustíveis (CST 02, 15, 53 e 61)
- ICMS desonerado
- Entrega em domicílio com DANFE simplificado (`presencaComprador: "4"`)

Se o seu cliente precisa de algum desses casos, fale com o suporte do emissor antes de integrar.

## Checklist

- [ ] CEST no cadastro do produto, guardado como texto
- [ ] Valores de ST retida gravados na entrada da mercadoria
- [ ] CST, MVA e alíquotas por UF definidos pela contabilidade
- [ ] ICMS-ST e FCP da ST somados ao pagamento e às parcelas
- [ ] `presencaComprador` conforme o canal de venda
- [ ] CNPJ e identificador de cada marketplace no cadastro
- [ ] Endereço de entrega enviado quando for diferente do endereço do comprador
- [ ] CFOP, ICMS e DIFAL calculados pela UF de entrega
- [ ] Local de entrega gravado na venda e enviado como `retirada` na devolução
- [ ] DIFAL calculado nas vendas a consumidor de outro estado

### Testes em homologação

| Teste | Resultado esperado |
|---|---|
| CST 10 com CEST e ST | 201, `AUTORIZADA`, total com a ST somada |
| CST 60 com CEST | 201, `AUTORIZADA`, ou rejeição 906 ou 938 se a UF exigir os valores |
| CST 60 sem CEST | 400 |
| Internet, site próprio, mesma UF | 201, `AUTORIZADA` |
| Marketplace com `intermediador` | 201, `AUTORIZADA` |
| Internet sem `indicadorIntermediador` | 400 |
| Consumidor de outra UF, com DIFAL | 201, `AUTORIZADA` |
| Consumidor de outra UF, sem DIFAL | 400 |
| Comprador da sua UF, entrega em outra UF, com CFOP 6.xxx e DIFAL | 201, `AUTORIZADA`, ou rejeição 523 conforme a UF |
| Comprador de outra UF, entrega na sua UF, com CFOP 5.xxx | 201, `AUTORIZADA` |
| Devolução da venda entregue em outra UF, com `retirada`, CFOP 2.xxx e DIFAL | 201, `AUTORIZADA`, ou rejeição 523 conforme a UF |

## Referências

- [Documentos técnicos da NF-e](https://dfe-portal.svrs.rs.gov.br/Nfe/Documentos): MOC 7.0 Anexo I (ICMS, ST e DIFAL), NT 2020.006 (intermediador), NT 2023.004 (pagamento) e NT 2025.002 v1.62
- [Lei Complementar 190/2022](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp190.htm): DIFAL devido à UF onde a mercadoria é entregue
