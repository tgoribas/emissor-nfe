# Integração: NFS-e pelo padrão nacional

Guia para desenvolvedores de sistemas que emitem nota de serviço pela API do emissor.

Atualizado em 29/12/2026. Leiaute **1.02** (NT 009) do Sistema Nacional NFS-e.

## Antes de começar: o município precisa usar o emissor nacional

O emissor fala só com a SEFIN Nacional. **Municípios que não aderiram ao emissor nacional não são atendidos**: a nota deve sair pelo sistema da prefeitura.

Não há consulta prévia: a resposta vem na própria emissão, com `status: "REJEITADA"` e uma destas mensagens:

| Código | Significado |
|---|---|
| `E0037` | O município não está no cadastro de convênio |
| `E0038` | O convênio do município não está ativo |
| `E0039` | O município aderiu, mas não liberou os emissores nacionais para este prestador |

Junto vem sempre a mensagem `MUNICIPIO_NAO_ATENDIDO`, com um texto pronto para o usuário:

> O município 3550308 não usa o emissor nacional de NFS-e para este prestador. Emita pelo sistema da prefeitura.

O leiaute oficial abre exceções para MEI e, para competências a partir de 01/11/2026, para ME/EPP do Simples Nacional. Quem decide é a SEFIN Nacional.

O emitente precisa ter certificado A1 ativo no emissor e `codigoMunicipioIbge` igual ao do cadastro do CNPJ.

## Emitir

`POST /api/v1/nfse/emitir`, com o cabeçalho `x-api-key`.

```json
{
  "emitenteId": "fd2c788a-2ea1-47ff-bf5e-356ba514a88f",
  "referenciaExterna": "OS-1001",
  "serie": 1,
  "numero": 42,
  "dataCompetencia": "2026-12-29",
  "municipioPrestacaoIbge": "3550308",
  "prestador": { "optanteSimples": "NAO", "regimeEspecial": "0" },
  "tomador": {
    "cpfCnpj": "12345678000195",
    "nome": "Cliente Exemplo Ltda",
    "endereco": {
      "cep": "01310100",
      "codigoMunicipioIbge": "3550308",
      "logradouro": "Avenida Paulista",
      "numero": "1000",
      "bairro": "Bela Vista"
    },
    "email": "financeiro@exemplo.com.br"
  },
  "servico": {
    "codigoTributacaoNacional": "010701",
    "codigoNbs": "115021000",
    "descricao": "Suporte técnico em informática"
  },
  "valores": {
    "servico": 1500.50,
    "issRetido": false,
    "retencoes": { "pis": 9.75, "cofins": 45.02, "csll": 15.01, "irrf": 22.51 },
    "tributosPorEsfera": { "federal": 13.45, "estadual": 0, "municipal": 5 }
  },
  "ibsCbs": {
    "cst": "000",
    "classificacaoTributaria": "000001",
    "indicadorOperacao": "100301"
  }
}
```

Os códigos do exemplo são ilustrativos: confirme `codigoTributacaoNacional`, `codigoNbs`, `classificacaoTributaria` e `indicadorOperacao` com o contador do emitente.

Resposta (201):

```json
{
  "id": "0a9d8b9b-9f95-4f1b-a158-414805b258b5",
  "emitenteId": "fd2c788a-2ea1-47ff-bf5e-356ba514a88f",
  "referenciaExterna": "OS-1001",
  "ambiente": "2",
  "serie": 1,
  "numero": 42,
  "numeroNfse": "1",
  "chaveAcesso": "35503082211222333000181000000000000126120000000010",
  "codigoVerificacao": null,
  "status": "AUTORIZADA",
  "mensagens": [],
  "dhAutorizacao": "2026-12-29T17:42:16.000Z",
  "dhCancelamento": null,
  "valorIss": 75.03
}
```

- `numero` é o da **DPS**, controlado pelo seu sistema. `numeroNfse` é o que a SEFIN Nacional gerou.
- `codigoVerificacao` é sempre nulo: no padrão nacional, a chave de acesso cumpre esse papel.
- `ambiente`: `"1"` produção, `"2"` produção restrita (homologação).

### Campos

Percentuais vão como número: `5` significa 5%. Valores aceitam até 2 casas.

| Campo | Obrigatório | Descrição |
|---|---|---|
| `referenciaExterna` | Sim | Identifica a nota no seu sistema, única por emitente. Até 100 caracteres |
| `serie` | Sim | De 1 a 49999, faixa dos aplicativos próprios |
| `numero` | Sim | Número da DPS. Não repita entre referências |
| `dataCompetencia` | Sim | AAAA-MM-DD, até hoje |
| `prestador.optanteSimples` | Sim | `NAO`, `MEI` ou `ME_EPP`. Deve bater com o cadastro da Receita |
| `prestador.regimeApuracaoSimples` | ME_EPP | `1` tudo pelo Simples, `2` ISS fora do Simples, `3` tributos federais e ISS fora do Simples |
| `prestador.regimeEspecial` | Não | `0` nenhum (padrão), `1` cooperativa, `2` estimativa, `3` microempresa municipal, `4` notário, `5` autônomo, `6` sociedade de profissionais, `9` outros |
| `prestador.inscricaoMunicipal` | Depende | Só se o município cadastrou o prestador no CNC. Rejeições: `E0116` pede para informar, `E0120` pede para retirar |
| `tomador` | Não | Obrigatório, com endereço, se `issRetido` for `true` ou se o ISS for devido no município do tomador |
| `servico.codigoTributacaoNacional` | Sim | 6 dígitos: item, subitem e desdobro da lista nacional |
| `servico.codigoTributacaoMunicipal` | Não | 3 dígitos, se o município desdobrar o serviço. MEI não informa |
| `servico.codigoNbs` | Com `ibsCbs` | 9 dígitos |
| `servico.obra` | Construção civil | Um entre `codigo` (CNO), `cib` e `endereco`; mais `inscricaoImobiliaria`, opcional |
| `servico.informacoesComplementares` | Não | Até 2000 caracteres |
| `valores.deducoes` | Não | Deduções da base do ISS |
| `valores.aliquotaIss` | Depende | Veja [Alíquota do ISS](#alíquota-do-iss) |
| `valores.tributacaoIss` | Não | `TRIBUTAVEL` ou `NAO_INCIDENCIA`. O padrão é `NAO_INCIDENCIA` nos códigos 99.xx.xx e `TRIBUTAVEL` nos demais |
| `valores.retencoes` | Não | Valores **retidos** pelo tomador. O emissor soma PIS, COFINS e CSLL em um campo só, como o leiaute pede |
| `valores.tributosPorEsfera` | `NAO` | `federal`, `estadual` e `municipal`: percentuais aproximados (Lei 12.741/2012) |
| `valores.totalTributosPercentual` | `ME_EPP` | Alíquota total do Simples Nacional |

MEI não informa tributos, retenções, deduções nem alíquota.

### Alíquota do ISS

A SEFIN Nacional calcula o ISS pela alíquota que o município cadastrou. Na dúvida, **não envie** `aliquotaIss`.

| Situação | `aliquotaIss` |
|---|---|
| Não optante, município da incidência com convênio ativo | Não envie (`E0617`) |
| Não optante, município da incidência sem convênio ativo | Envie (`E0619`) |
| ME_EPP com `regimeApuracaoSimples` `1` e ISS retido | Envie, mínimo 1,8% |
| ME_EPP com `regimeApuracaoSimples` `1` sem retenção | Não envie |
| ME_EPP com `regimeApuracaoSimples` `2` ou `3` | Como o não optante (`E0635`, `E0640`) |

### IBS e CBS

O grupo é obrigatório para competências a partir de 01/10/2026 (rejeição `E0855`). A documentação oficial diz que optantes do Simples Nacional só informam a partir de 2027.

| Campo em `ibsCbs` | Obrigatório | Descrição |
|---|---|---|
| `cst`, `classificacaoTributaria` | Sim | Os 3 primeiros dígitos da classificação são o CST |
| `indicadorOperacao` | Quando houver tributação | cIndOp, 6 dígitos, conforme o Anexo VII |
| `consumidorFinal` | Não | `true` para uso ou consumo pessoal |
| `destinatario` | Não | Só quando quem recebe o serviço **não** é o tomador. `cpfCnpj`, `nome`, `endereco`, `telefone`, `email` |
| `tipoEnteGovernamental`, `tipoOperacao` | Compra governamental | `1` União, `2` Estado, `3` DF, `4` Município; e o tipo da operação, de `1` a `5` |
| `notasReferenciadas` | `tipoOperacao` 2 e 3 | Chaves de NFS-e |
| `creditoPresumido`, `tributacaoRegular`, `diferimento` | Conforme a classificação | `tributacaoRegular`: `cst` e `classificacaoTributaria`. `diferimento`: `ibsUf`, `ibsMunicipio` e `cbs`, em % |

O emissor não calcula IBS nem CBS: os valores vêm prontos na NFS-e autorizada.

### O que ainda não é atendido

Tomador no exterior, exportação de serviço, imunidade, suspensão de exigibilidade, benefício municipal, intermediário, evento, locação e condomínio (99.03, 99.04 e 99.05), operações com imóvel fora da construção civil e substituição de nota.

## Situações da nota

| `status` | O que fazer |
|---|---|
| `AUTORIZADA` | Nada. Repetir a emissão devolve a mesma nota |
| `REJEITADA` | Corrija o que `mensagens` aponta e emita de novo, com a **mesma referência**. O número pode ser o mesmo |
| `ERRO_ENVIO` | Não houve resposta. Repita a emissão com a mesma referência, série e número |
| `PROCESSANDO` | Outra chamada está transmitindo. Consulte em alguns segundos |
| `CANCELADA` | Nada |

Rejeição e falha de comunicação devolvem **201**. Dado inválido devolve **400**, com a lista de problemas em `message`, e nada é gravado.

### Por que repetir é seguro

- Cada referência tem uma linha só. Chamadas simultâneas transmitem uma vez; as demais recebem `PROCESSANDO`.
- Depois de um `ERRO_ENVIO`, o emissor pergunta à SEFIN Nacional se a DPS virou nota. Se virou, devolve a nota **que foi autorizada**, mesmo que o novo pedido traga outro conteúdo. Só reenvia se ela não existir.
- Por isso, nesse caso, trocar a série ou o número é recusado com 400.
- Se o emissor cair no meio do envio, a nota fica em `PROCESSANDO` por até 5 minutos. Depois disso, a próxima emissão ou consulta a recupera.
- `DPS_DE_OUTRA_NOTA` significa que outro sistema já usou aquele número com o mesmo CNPJ. Emita com outro número.

A referência vale para os dois ambientes: nota autorizada em homologação não é emitida de novo em produção com a mesma referência. Use referências diferentes nos testes.

## Consultar, cancelar e baixar

| Rota | Descrição |
|---|---|
| `GET /nfse/:id` | Dados gravados, sem consultar a SEFIN Nacional |
| `GET /nfse/referencia/:referencia` | Idem, pela referência. Com vários emitentes, acrescente `?emitenteId=` |
| `POST /nfse/:id/consultar` | Atualiza pela SEFIN Nacional: resolve `ERRO_ENVIO` e percebe cancelamento feito em outro sistema. Nunca transmite |
| `POST /nfse/:id/cancelar` | Cancela |
| `GET /nfse/:id/xml` | XML da NFS-e. Com `?tipo=cancelamento`, o do evento |
| `GET /nfse/:id/danfse` | PDF |

Cancelamento:

```json
{ "codigoMotivo": 1, "justificativa": "Valor do serviço informado errado" }
```

`codigoMotivo`: `1` erro na emissão, `2` serviço não prestado, `9` outros. A `justificativa` tem de 15 a 255 caracteres.

Se a SEFIN Nacional recusar (prazo do município vencido, por exemplo) ou não responder, a nota continua `AUTORIZADA`, com o motivo em `mensagens`.

O PDF é gerado pelo emissor no modelo da NT 008, porque a API oficial do DANFSe foi suspensa em 03/08/2026. O nome do município do tomador só aparece quando consta no XML; senão, sai o código do IBGE.

## Configuração do servidor

| Variável | Efeito |
|---|---|
| `SEFAZ_FORCE_HOMOLOGACAO=true` | Força a produção restrita, como na NF-e. Sem ela, vale o ambiente do emitente |
| `NFSE_ASSINATURA_SHA256=true` | Assina com SHA-256. O padrão é SHA-1, como pede o manual oficial. Use se aparecer a rejeição `E0714` |
| `NFSE_URL_TESTE` | Troca o endereço da SEFIN Nacional pelo do servidor falso. Com `NODE_ENV=production`, a aplicação não sobe |

Aplique a migration `NotasServico1798700000000` (`npm run migration:run` ou `DB_MIGRATIONS_RUN=true`).

## Testar sem a SEFIN Nacional

```bash
# 1. Servidor falso, em 127.0.0.1:8444
node scripts/servidor-falso-nfse.js 8444

# 2. Emissor apontado para ele, com um banco descartável
NODE_ENV=development NFSE_URL_TESTE=https://127.0.0.1:8444 SEFAZ_FORCE_HOMOLOGACAO=true \
  DB_MIGRATIONS_RUN=true DB_SYNCHRONIZE=false npm run start:dev

# 3. Certificado de teste, para POST /certificados/upload
node scripts/gerar-certificado-teste.js /tmp/teste.pfx teste123 11222333000181

# 4. Todos os cenários (cria tenant e emitente próprios; use o mesmo ADMIN_API_KEY do emissor)
ADMIN_API_KEY=... node scripts/testar-nfse.js http://127.0.0.1:3000/api/v1 https://127.0.0.1:8444
```

O servidor falso confere a assinatura e, com `xmllint` instalado, o XSD oficial. O texto em `servico.descricao` ou na `justificativa` escolhe o resultado:

| Texto | Resultado |
|---|---|
| `[teste:rejeitar]` | Rejeição |
| `[teste:municipio]` | Município não atendido (`E0037`) |
| `[teste:queda]` | Processa, mas a resposta se perde |
| `[teste:queda-antes]` | A conexão cai antes de processar |
| `[teste:erro500]` | HTTP 500 |
| `[teste:lento]` | Responde depois de 2 segundos |

## Fontes oficiais

- [Documentação atual](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual): esquemas XSD 1.02 (08/12/2026), Anexo I com o leiaute e as rejeições (10/12/2026) e manuais
- [Reforma tributária](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc): NT 007, NT 008 (DANFSe), NT 009 e Anexo VII (cIndOp)
- [Endereços das APIs](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao)
- [Manual integrado](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/manualintegradosnnfse_v1-00-02-producao.pdf): padrão da assinatura
