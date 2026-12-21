# Guia: como investigar no Kibana

Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de `backend/scripts/obs/kibana-guia.ts`
e do dicionário da trilha. Não edite à mão. No Kibana, o mesmo conteúdo está no painel **Quiver Tap · Guia: como investigar**,
com links que abrem cada busca pronta. Aqui os exemplos usam os índices de PRD; em DEV troque `-prd` por `-dev`.


Este guia ensina a achar **o que uma pessoa fez**, **por que algo deu errado** e a **ligar as fontes de dados** entre si.
Leia de cima para baixo na primeira vez; depois use as **receitas**, que já abrem a busca pronta.

**Três regras que resolvem quase tudo:**
1. Comece pela **Trilha funcional**: cada linha é uma ação de negócio, escrita em português.
2. Para ver *tudo* de uma ação (tela, banco, log técnico), copie a **Correlação** (`attributes.correlationId`) e use a receita 2.
3. Confira sempre o **período** no canto superior direito: fora dele, nada aparece.

### As fontes de dados

| Fonte | Onde está | Uma linha é… | Use para |
|---|---|---|---|
| **Trilha funcional** | data view *Quiver Tap Trilha Funcional PRD* · `logs-functional.otel-prd` | uma ação de negócio (uma requisição à API) | saber quem fez o quê, com quais dados e se deu certo |
| **Auditoria e tela** | `logs-audit*.otel-prd` (data view `logs-*`) | um clique, uma página aberta ou uma requisição vista pelo navegador | seguir o que a pessoa fez na tela, aba por aba |
| **Logs técnicos** | `logs-technical.otel-prd` (data view `logs-*`) | uma mensagem do servidor (início e fim de requisição, aviso, erro) | ver o detalhe técnico de um erro |
| **Traces** | `traces-*.otel-prd` (receita 2, passo 3) | uma parte de uma requisição: a rota, cada consulta ao banco, com o tempo de cada uma | descobrir onde ficou lento (em gráfico, no APM: receita 2, passo 4) |
| **Alertas enviados** | busca *Alertas enviados — PRD* | um alerta que o Kibana gerou e se ele chegou ao Telegram | conferir avisos |

### Os ids que ligam tudo

```
Aba do navegador ── session.id ─┐
                                ├─ Clique ── interactionId ─┐
                                │                           ├─ Requisição ── correlationId ─┬─ Trilha (ação)
                                │                           │                               ├─ Auditoria e tela
                                │                           │                               └─ Log técnico
                                │                           └─ Trilha ── trace_id ── Traces (a requisição por dentro)
```

| Id | Campo | O que identifica | Está em |
|---|---|---|---|
| **Sessão do navegador** | `attributes.session.id` | uma aba do navegador, do momento em que abre até fechar | Auditoria e tela |
| **Interação** | `attributes.interactionId` | um clique ou envio, e as requisições que ele disparou | Auditoria e tela; Logs técnicos |
| **Correlação** | `attributes.correlationId` | uma requisição à API. **É a chave principal** | Trilha; Auditoria e tela; Logs técnicos |
| **Trace** | `trace_id` | a requisição por dentro: cada SQL e o tempo de cada parte | Trilha; Auditoria; Logs técnicos; Traces |
| **Id da ação** | `attributes.app.action.id` | uma ação da trilha (único, gerado no servidor) | Trilha |
| **Id do evento** | `attributes.event.id` | um documento (uso técnico) | todas |
| **Usuário** | `attributes.user.id` | quem fez (pessoa da equipe ou cliente do portal) | Trilha; Auditoria |
| **Sessão de caixa** | `attributes.app.entity.caixa_sessao` | um caixa, da abertura ao fechamento | Trilha |
| **Comanda, pedido, cliente…** | `attributes.app.entity.<tipo>` | o objeto de negócio que a ação tocou | Trilha |

A Trilha **não** tem a sessão do navegador nem a interação: para chegar nela a partir de um clique, passe pela **Correlação**.

### Receitas

**1. "O cliente (ou o operador) diz que algo deu errado"**
1. Abra **Trilha funcional PRD — ações**.
2. Na barra de busca, filtre pela empresa e pela pessoa: `attributes.empresa.name : "Nome do bar*"` e `attributes.user.name : "Maria*"`.
3. Leia a coluna **O que aconteceu**. Se começar com *Recusado* ou *Falhou*, o motivo está na própria frase e em **Tipo do erro**.
4. Precisa de mais detalhe? Abra a linha (seta à esquerda), copie a **Correlação** e siga a receita 2.

**2. "Quero ver tudo o que aconteceu numa requisição"**
1. Abra **Tudo de uma requisição** (Discover, modo ES|QL):

```esql
FROM logs-functional.otel-prd, logs-audit*.otel-prd, logs-technical.otel-prd METADATA _index | WHERE attributes.correlationId == "COLE-AQUI" | EVAL fonte = CASE(_index LIKE "*functional*", "Trilha", _index LIKE "*audit*", "Auditoria e tela", "Log técnico"), o_que_aconteceu = COALESCE(attributes.app.summary, body.text) | KEEP @timestamp, fonte, o_que_aconteceu, attributes.event.action, attributes.http.response.status_code, attributes.app.erro.tipo, trace_id | SORT @timestamp | LIMIT 1000
```
 Troque `COLE-AQUI` pelo valor (entre as aspas) e aperte **Enter**.
2. As linhas vêm em ordem de horário. A coluna **fonte** diz de onde veio cada uma: **Trilha** (a ação de negócio, em português), **Auditoria e tela** (o que o navegador e o banco registraram) ou **Log técnico** (o servidor). **o_que_aconteceu** traz a frase de cada linha.
3. Para ver a requisição por dentro, copie o `trace_id` da linha da Trilha e abra **A requisição por dentro** (Discover, modo ES|QL):

```esql
FROM traces-*.otel-prd | WHERE trace_id == "COLE-AQUI" | EVAL ms = ROUND(duration / 1000000.0, 1) | KEEP @timestamp, name, ms, attributes.db.query.text, status.code | SORT @timestamp | LIMIT 1000
```
 Troque `COLE-AQUI` pelo valor (entre as aspas) e aperte **Enter**. Cada linha é uma parte: a rota, cada SQL (**attributes.db.query.text**) e quanto tempo levou (**ms**).
4. Prefere ver em gráfico? Abra **A requisição no APM** (endereço `/app/apm/link-to/trace/COLE-AQUI?rangeFrom=now-7d&rangeTo=now`) e, na barra de endereço do navegador, troque `COLE-AQUI` pelo `trace_id`. Cada barra é uma parte da requisição, na ordem em que aconteceu, e a mais comprida é a que mais demorou. Só aparecem requisições a partir da ligação do APM (20/12/2026); as anteriores, só pelo passo 3.

**3. "O que essa pessoa fez nesta aba?"**
1. Ache a **Sessão do navegador** (`attributes.session.id`) num evento de tela da pessoa (por exemplo, filtrando `attributes.user.name` no data view `logs-*`).
2. Abra **Linha do tempo da aba** (Discover, modo ES|QL):

```esql
FROM logs-audit*.otel-prd | WHERE attributes.session.id == "COLE-AQUI" | KEEP @timestamp, attributes.event.action, attributes.ui.screen, body.text, attributes.http.route, attributes.http.response.status_code, attributes.interactionId, attributes.correlationId | SORT @timestamp | LIMIT 1000
```
 Troque `COLE-AQUI` pelo valor (entre as aspas) e aperte **Enter**.
3. Cada `ui.click` tem uma **Interação**; as requisições que ela disparou têm a mesma Interação e uma **Correlação**: use a receita 2 com ela.
4. Para ver só um clique e o que ele causou: **O que um clique causou** (Discover, modo ES|QL):

```esql
FROM logs-audit*.otel-prd, logs-technical.otel-prd | WHERE attributes.interactionId == "COLE-AQUI" | KEEP @timestamp, attributes.event.action, attributes.ui.screen, body.text, attributes.http.route, attributes.correlationId | SORT @timestamp | LIMIT 1000
```


**4. "Quero o turno inteiro de um caixa"**
1. Na Trilha, abra uma ação do caixa (abrir, fechar, lançar) e copie **Sessão de caixa (id)**.
2. Abra **Turno do caixa** (Discover, modo ES|QL):

```esql
FROM logs-functional.otel-prd | WHERE attributes.app.entity.caixa_sessao == "COLE-AQUI" | KEEP @timestamp, attributes.user.name, attributes.app.summary, attributes.app.action.result | SORT @timestamp | LIMIT 1000
```
 Troque `COLE-AQUI` pelo valor (entre as aspas) e aperte **Enter**.

**5. "Quero a história de uma comanda"**
1. Copie **Comanda (id)** de qualquer ação dela.
2. Abra **História da comanda** (Discover, modo ES|QL):

```esql
FROM logs-functional.otel-prd | WHERE attributes.app.entity.comanda == "COLE-AQUI" | KEEP @timestamp, attributes.user.name, attributes.app.summary, attributes.app.action.result, attributes.correlationId | SORT @timestamp | LIMIT 1000
```
 Troque `COLE-AQUI` pelo valor (entre as aspas) e aperte **Enter**.

**6. "Chegou um alerta no Telegram"**
1. Abra **Alertas enviados — PRD**: **ruleName** diz qual regra disparou e **delivery** se a mensagem chegou (`sent`).
2. Para o contexto, use os painéis **Operação** e **Saúde da plataforma**.

**Dicas:** passe o mouse sobre um valor e clique na **lupa com +** para filtrar por ele · `campo : *` acha onde o campo existe · `not` exclui · `*` no fim do texto acha o começo de um nome.

### Campos da Trilha funcional

O **Rótulo** é o nome que aparece na coluna do Discover; o **Campo** é o que se digita na busca. *(dado pessoal)* marca nome, telefone, e-mail e textos digitados.

**Ação**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Quando | `@timestamp` | Data e hora em que a ação terminou. |
| O que aconteceu | `attributes.app.summary` | Frase de negócio da ação, com os dados principais. |
| Ação | `attributes.app.action.name` | Código da ação no formato objeto.verbo. A tradução de cada código está na tabela de ações do dicionário. |
| Resultado | `attributes.app.action.result` | accepted = deu certo; rejected = recusada por regra de negócio ou validação (HTTP 4xx); error = falha do sistema (HTTP 5xx). |
| Duração (ms) | `attributes.app.action.duration_ms` | Tempo da requisição em milissegundos. |
| Id da ação | `attributes.app.action.id` | Identificador único da ação, gerado no servidor a cada requisição (requisição repetida pelo cliente ganha outro id). Para ligar aos logs técnicos e ao trace, use a Correlação. |
| Tela | `attributes.ui.screen` | Tela do sistema em que a ação foi feita. |
| Atualização automática | `attributes.app.consulta.automatica` | true quando a ação é uma consulta que a tela repete sozinha (fila da cozinha, ranking, portal do cliente). Só a primeira de cada 10 min por pessoa e rota vira documento. |
| Repetições omitidas | `attributes.app.consulta.omitidas` | Quantas consultas automáticas iguais (mesma pessoa, empresa e rota) aconteceram desde o documento anterior e não foram registradas. |
| Tipo do erro | `attributes.app.erro.tipo` | Por que não deu certo: validacao (dado inválido), código do banco (P2002 = duplicado), http_<status> na recusa de regra (http_409 conflito, http_403 sem permissão) ou a classe do erro. Detalhe no log, pelo correlationId. |

**Quem**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Empresa | `attributes.empresa.name` | Nome da empresa (cervejaria/estabelecimento) em que a ação aconteceu. |
| Empresa (slug) | `attributes.cervejaria.slug` | Identificador curto da empresa, o mesmo usado nas URLs. |
| Empresa (id) | `attributes.cervejaria.id` | Id interno da empresa. |
| Usuário | `attributes.user.name` | Nome do funcionário que fez a ação. *(dado pessoal)* |
| E-mail do usuário | `attributes.user.email` | E-mail de login do funcionário. *(dado pessoal)* |
| Usuário (id) | `attributes.user.id` | Id interno do usuário. |
| Tipo de ator | `attributes.actor.type` | usuario = funcionário; cliente / cliente-pdv = cliente no portal; system = rotina automática; anonymous = sem login. |

**Onde**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Ponto de venda (id) | `attributes.app.entity.ponto_venda` | Id do ponto de venda (PDV) da ação. |

**Objetos do negócio**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Sessão de caixa (id) | `attributes.app.entity.caixa_sessao` | Id do caixa aberto (do abrir ao fechar). Filtre por ele para ver o turno inteiro. |
| Comanda (id) | `attributes.app.entity.comanda` | Id interno da comanda. Filtre por ele para ver a história da comanda. O número que o cliente vê está na frase. |
| Pedido (id) | `attributes.app.entity.pedido` | Id do pedido enviado à cozinha/bar. Pode ser uma lista quando a ação gera vários pedidos. |
| Produto (id) | `attributes.app.entity.produto` | Id do produto tocado pela ação. |
| Item da comanda (id) | `attributes.app.entity.item_comanda` | Id do item lançado na comanda. |
| Movimento de caixa (id) | `attributes.app.entity.caixa_movimento` | Id da sangria/suprimento. |
| Evento (id) | `attributes.app.entity.evento` | Id do evento (modo evento). |
| Conta pendente (id) | `attributes.app.entity.conta_pendente` | Id da conta pendente (fiado) criada ao fechar a comanda deixando o saldo para depois. |
| Agenda (id) | `attributes.app.entity.agenda` | Id da agenda operacional (repetição de turnos/eventos). |
| Ocorrência da agenda (id) | `attributes.app.entity.agenda_ocorrencia` | Id de um dia gerado pela agenda. |
| Cardápio (id) | `attributes.app.entity.cardapio` | Id do cardápio. |
| Opcional (id) | `attributes.app.entity.opcional` | Id do opcional (adicional) de produto. |
| Categoria (id) | `attributes.app.entity.categoria` | Id da categoria de produto. |
| Membro da equipe (id) | `attributes.app.entity.usuario` | Id do usuário tocado pela ação (cadastro, permissões, login, redefinição de senha). Quem fez a ação está em Usuário. |
| Torneira (id) | `attributes.app.entity.tap` | Id da torneira de chope. |
| Trailer (id) | `attributes.app.entity.trailer` | Id do trailer (ponto de venda do modo evento). |
| Pedido do portal (id) | `attributes.app.entity.pedido_cliente` | Id do pedido feito pelo cliente no portal (QR code), antes de virar pedido da comanda. |
| Configuração da operação (id) | `attributes.app.entity.configuracao_operacional` | Id da configuração da operação da empresa (módulos e capacidades). |
| Configuração do ponto de venda (id) | `attributes.app.entity.configuracao_ponto_venda` | Id da configuração de um ponto de venda. |

**Cliente**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Cliente (id) | `attributes.app.entity.cliente` | Id do cliente da comanda ou do cliente tocado pela ação. |
| Cliente | `attributes.app.cliente.nome` | Nome do cliente da comanda. *(dado pessoal)* |
| Telefone do cliente | `attributes.app.cliente.telefone` | Telefone do cliente da comanda (só dígitos). *(dado pessoal)* |

**Cancelamento**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Tipo de cancelamento | `attributes.app.cancelamento.tipo` | imediato, pendente (aguarda cozinha/bar), confirmado (estação confirmou), entregue (já entregue), pedido_solicitado / pedido_confirmado (pedido inteiro), comanda (inteira). recusa_portal e cancelado_pelo_cliente: só em dados antigos (modo evento). |
| Motivo do cancelamento | `attributes.app.cancelamento.motivo` | Motivo digitado pelo operador. A tela só pede motivo para item já entregue e para recusa de pedido do portal. *(dado pessoal)* |
| Qtd. cancelada | `attributes.app.cancelamento.quantidade` | Quantas unidades do item foram canceladas (cancelamento parcial cancela menos que o lançado). |
| Estação do cancelamento | `attributes.app.cancelamento.estacao` | cozinha ou bar: estação que precisa confirmar ou que confirmou. |
| Tratamento de estoque | `attributes.app.cancelamento.tratamento_estoque` | Escolha do operador ao cancelar item entregue: erro de lançamento (volta ao estoque) ou preparado/entregue/perdido (não volta). |
| Estoque devolvido | `attributes.app.cancelamento.estoque_estornado` | true quando o cancelamento devolveu o produto ao estoque. |
| Valor retirado (R$) | `attributes.app.cancelamento.valor_retirado` | Quanto saiu do total da comanda. |
| Pedido cancelado junto | `attributes.app.cancelamento.pedido_cancelado` | true quando o item cancelado era o último ativo e o pedido inteiro virou CANCELADO. |

**Operação**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Tempo de preparo (min) | `attributes.app.pedido.tempo_preparo_min` | Minutos entre o pedido chegar na cozinha/bar e ficar pronto (ou ser entregue, quando a estação não marca pronto). Alimenta o alerta de cozinha/bar atrasado. |
| Diferença no fechamento (R$) | `attributes.app.caixa.divergencia` | Soma das diferenças (sem sinal) entre o contado e o esperado em dinheiro, Pix, débito e crédito. Alimenta o alerta de caixa fechado com diferença. |
| Esperado no fechamento (R$) | `attributes.app.caixa.esperado` | Total que o sistema esperava no fechamento: dinheiro na gaveta (troco + vendas em dinheiro + suprimentos − sangrias) mais Pix, débito e crédito. |
| Contado no fechamento (R$) | `attributes.app.caixa.contado` | Soma do que foi informado como contado em dinheiro, Pix, débito e crédito ao fechar o caixa. |
| Fechado sem contagem | `attributes.app.caixa.sem_contagem` | true quando os quatro valores contados vieram zerados e havia valor esperado: ninguém contou o caixa. Nesse caso a diferença não é falta de dinheiro. |

**Login e senha**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Resultado do login | `attributes.app.login.resultado` | entrou ou recusado. |
| Motivo da recusa do login | `attributes.app.login.motivo` | e-mail ou senha não conferem, ou empresa inativa. A tela mostra a mesma mensagem genérica. |
| E-mail digitado | `attributes.app.login.email` | E-mail digitado no esqueci a senha (pode não existir no cadastro). No login recusado não é gravado: veja E-mail mascarado e Hash do e-mail. *(dado pessoal)* |
| E-mail mascarado | `attributes.app.login.email_mascarado` | E-mail digitado no login recusado, mascarado (primeira letra do nome e do domínio). Pode ser de outra pessoa, por isso não vai inteiro. |
| Hash do e-mail | `attributes.app.login.email_hash` | Hash curto (SHA-256, 12 caracteres) do e-mail digitado no login recusado, em minúsculas. Igual em tentativas com o mesmo e-mail: serve para ver tentativas repetidas. |
| Sessão no logout | `attributes.app.logout.sessao` | ativa = saiu com a sessão válida; expirada = sessão já vencida, mas a assinatura confere e o autor foi identificado; ausente = sem sessão válida (autor desconhecido). |
| E-mail cadastrado | `attributes.app.senha.usuario_encontrado` | true quando o e-mail do esqueci a senha pertence a um usuário. A tela responde igual nos dois casos. |
| Link enviado | `attributes.app.senha.email_enviado` | true quando o e-mail com o link de redefinição saiu; false quando o envio falhou. |

**Conteúdo**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Dados enviados | `attributes.app.payload.input` | O que a tela enviou (JSON), com senha, token, CPF, cartão, endereço e observação mascarados. Textos longos aparecem, mas não servem para busca. *(dado pessoal)* |
| Resposta | `attributes.app.payload.output` | O que o sistema devolveu (JSON), com a mesma máscara. Respostas grandes aparecem só com o tamanho. *(dado pessoal)* |

**Banco de dados**

| Rótulo | Campo | Para que serve |
|---|---|---|
| SQL executado | `attributes.app.sql.text` | Roteiro do SQL que a ação executou, com os valores no lugar dos parâmetros, na ordem, com tempo e linhas de cada comando. *(dado pessoal)* |
| Qtd. de SQL | `attributes.app.database.query_count` | Quantos comandos SQL a ação executou. |
| SQL distintos | `attributes.app.database.distinct_statements` | Quantos comandos diferentes (mesmo texto conta uma vez). |
| Maior repetição de SQL | `attributes.app.database.max_repeats` | Quantas vezes o comando mais repetido rodou. Valor alto indica consulta em laço (N+1). |
| SQL com erro | `attributes.app.database.failed_count` | Quantos comandos SQL falharam. |
| SQL sem detalhe | `attributes.app.database.sem_detalhe` | Comandos além dos 300 primeiros da ação: sem parâmetros nem horário de cada um, mas contados por texto na lista de comandos (statements), na maior repetição e nas falhas. |
| Captura de SQL | `attributes.app.database.capture` | in_process = SQL capturado no driver do Postgres; none = captura desligada neste ambiente (sem SQL no documento). |

**Técnico**

| Rótulo | Campo | Para que serve |
|---|---|---|
| Método HTTP | `attributes.http.request.method` | GET, POST, PUT, PATCH ou DELETE. |
| Rota | `attributes.http.route` | Rota da API com parâmetros, por exemplo /api/operacao/comandas/:id/pedidos. |
| Status HTTP | `attributes.http.response.status_code` | Código HTTP da resposta (200, 201, 400, 409, 500…). |
| Correlação | `attributes.correlationId` | Id de correlação enviado pela tela (ou gerado no servidor) que liga este documento aos logs técnicos, ao trace e à auditoria. Requisição repetida com o mesmo id aparece em mais de uma ação. |
| Trace | `attributes.trace_id` | Id do trace no APM, para abrir a requisição completa. |
| Id do evento | `attributes.event.id` | Identificador único do documento (uso técnico). Para ligar com logs técnicos, auditoria e trace use a Correlação. |
| Tipo de evento | `attributes.event.action` | Sempre functional.action neste índice (padrão ECS). |
| Desfecho | `attributes.event.outcome` | success quando a ação foi aceita; failure quando foi recusada ou deu erro. |
| Ambiente | `attributes.data_stream.namespace` | dev ou prd (namespace do índice). |
| Categoria | `attributes.event.category` | Sempre functional neste índice. |

### Campos da Auditoria e tela (`logs-audit*.otel-prd`)

| Campo | Para que serve |
|---|---|
| `attributes.event.action` | O que aconteceu: `ui.click` (clique), `ui.page_view` (abriu uma tela), `ui.submit` (enviou formulário), `ui.error` (erro na tela), `http.request.completed` (requisição respondida). |
| `attributes.ui.screen` | Tela onde aconteceu. |
| `attributes.session.id` | Sessão do navegador (uma aba). |
| `attributes.interactionId` | Um clique ou envio e as requisições que ele disparou. |
| `attributes.correlationId` | A requisição: liga à Trilha e aos Logs técnicos. |
| `attributes.user.id` | Quem fez. |
| `attributes.actor.type` | Tipo de autor: usuario, anonymous (sem login) ou system. |
| `attributes.http.route` | Rota da API chamada. |
| `attributes.http.response.status_code` | Código da resposta (200 deu certo; 4xx recusado; 5xx falha). |
| `body.text` | Mensagem do evento. |

### Campos dos Logs técnicos (`logs-technical.otel-prd`)

| Campo | Para que serve |
|---|---|
| `severity_text` | Gravidade: info, warn, error. |
| `body.text` | A mensagem do servidor (ex.: request completed). |
| `attributes.correlationId` | A requisição: liga à Trilha e à Auditoria. |
| `attributes.interactionId` | O clique que originou a requisição, quando veio da tela. |
| `attributes.route` | Rota da API. |
| `attributes.statusCode` | Código da resposta. |
| `attributes.responseTime` | Tempo de resposta em milissegundos. |
| `attributes.exception.message` | Mensagem do erro, quando houve. |
| `trace_id` | A requisição no APM. |
