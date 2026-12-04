# Dicionário de dados — trilha funcional

Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de
`backend/src/lib/functional/field-dictionary.ts`. Não edite à mão: altere o dicionário no código e gere de novo.

Índice: `logs-functional.otel-<ambiente>`. Data view no Kibana (DEV): **Quiver Tap Trilha Funcional DEV**. Cada documento é uma ação de negócio
(uma requisição à API): quem fez, onde, o que aconteceu, com quais dados e qual SQL rodou.

No Kibana as colunas aparecem com o **Rótulo**; o **Campo** é o nome técnico, usado em filtros KQL.
A coluna **Pessoal** marca campos que podem conter dado pessoal (nome, telefone, e-mail, dados digitados).

## Como achar uma história

| Quero ver | Filtre por |
|---|---|
| Tudo de um caixa (turno) | **Sessão de caixa (id)** — `attributes.app.entity.caixa_sessao : "<id>"` |
| A história de uma comanda | **Comanda (id)** — `attributes.app.entity.comanda : "<id>"` |
| Tudo de um cliente | **Cliente** ou **Telefone do cliente** — `attributes.app.cliente.telefone : "27999990000"` |
| O que um funcionário fez | **Usuário** — `attributes.user.name : "Nome"` |
| Só o que deu errado | **Resultado** — `not attributes.app.action.result : "accepted"` |
| Todos os cancelamentos | **Tipo de cancelamento** existe — `attributes.app.cancelamento.tipo : *` |
| Cancelamentos que a cozinha/bar ainda não confirmou | `attributes.app.cancelamento.tipo : "pendente"` e depois procure o `confirmado` do mesmo **Item da comanda (id)** |
| Ações lentas ou com muito SQL | **Duração (ms)** > 1000, **Qtd. de SQL** > 50, **Maior repetição de SQL** > 10 |

Dica: passe o mouse sobre um valor na tabela e clique na lupa com + para filtrar por ele.

## Campos

### Ação

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Quando** | `@timestamp` | Data e hora em que a ação terminou. | Sempre. |  |  |
| **O que aconteceu** | `attributes.app.summary` | Frase de negócio da ação, com os dados principais. | Sempre. | `Pedido nº 12 da comanda nº 4 pronto no bar` |  |
| **Ação** | `attributes.app.action.name` | Código da ação no formato objeto.verbo. A tradução de cada código está na tabela de ações do dicionário. | Sempre. | `comanda.lancar_itens` |  |
| **Resultado** | `attributes.app.action.result` | accepted = deu certo; rejected = recusada por regra de negócio ou validação (HTTP 4xx); error = falha do sistema (HTTP 5xx). | Sempre. | `accepted` |  |
| **Duração (ms)** | `attributes.app.action.duration_ms` | Tempo da requisição em milissegundos. | Sempre. | `84` |  |
| **Id da ação** | `attributes.app.action.id` | Identificador único da ação (correlation id). Liga o documento aos logs técnicos e ao trace. | Sempre. |  |  |
| **Tela** | `attributes.ui.screen` | Tela do sistema em que a ação foi feita. | Quando a rota tem tela conhecida. | `Nova comanda` |  |

### Quem

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Empresa** | `attributes.empresa.name` | Nome da empresa (cervejaria/estabelecimento) em que a ação aconteceu. | Ações de usuário logado ou do portal da empresa. |  |  |
| **Empresa (slug)** | `attributes.cervejaria.slug` | Identificador curto da empresa, o mesmo usado nas URLs. | Sempre (unknown quando não identificada). |  |  |
| **Empresa (id)** | `attributes.cervejaria.id` | Id interno da empresa. | Quando a empresa é identificada. |  |  |
| **Usuário** | `attributes.user.name` | Nome do funcionário que fez a ação. | Ações de funcionário logado. |  | sim |
| **E-mail do usuário** | `attributes.user.email` | E-mail de login do funcionário. | Ações de funcionário logado. |  | sim |
| **Usuário (id)** | `attributes.user.id` | Id interno do usuário. | Ações de usuário logado. |  |  |
| **Tipo de ator** | `attributes.actor.type` | usuario = funcionário; cliente / cliente-pdv = cliente no portal; system = rotina automática; anonymous = sem login. | Sempre. |  |  |

### Onde

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Ponto de venda (id)** | `attributes.app.entity.ponto_venda` | Id do ponto de venda (PDV) da ação. | Ações de caixa, comanda e estoque que informam o ponto de venda. |  |  |

### Objetos do negócio

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Sessão de caixa (id)** | `attributes.app.entity.caixa_sessao` | Id do caixa aberto (do abrir ao fechar). Filtre por ele para ver o turno inteiro. | Ações de caixa e toda ação ligada a uma comanda. |  |  |
| **Comanda (id)** | `attributes.app.entity.comanda` | Id interno da comanda. Filtre por ele para ver a história da comanda. O número que o cliente vê está na frase. | Toda ação ligada a uma comanda (inclusive cozinha e bar). |  |  |
| **Pedido (id)** | `attributes.app.entity.pedido` | Id do pedido enviado à cozinha/bar. Pode ser uma lista quando a ação gera vários pedidos. | Lançar itens, avançar pedido, fechar comanda. |  |  |
| **Produto (id)** | `attributes.app.entity.produto` | Id do produto tocado pela ação. | Cadastro de produto e movimentos de estoque. |  |  |
| **Item da comanda (id)** | `attributes.app.entity.item_comanda` | Id do item lançado na comanda. | Alterar ou cancelar item. |  |  |
| **Movimento de caixa (id)** | `attributes.app.entity.caixa_movimento` | Id da sangria/suprimento. | Movimentos de caixa. |  |  |
| **Evento (id)** | `attributes.app.entity.evento` | Id do evento (modo evento). | Ações do modo evento. |  |  |

### Cliente

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Cliente (id)** | `attributes.app.entity.cliente` | Id do cliente da comanda ou do cliente tocado pela ação. | Comanda com cliente associado, ou ação sobre o cliente. |  |  |
| **Cliente** | `attributes.app.cliente.nome` | Nome do cliente da comanda. | Comanda com cliente associado. |  | sim |
| **Telefone do cliente** | `attributes.app.cliente.telefone` | Telefone do cliente da comanda (só dígitos). | Comanda com cliente que tem telefone. |  | sim |

### Cancelamento

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Tipo de cancelamento** | `attributes.app.cancelamento.tipo` | imediato (saiu na hora), pendente (aguarda cozinha/bar), confirmado (estação confirmou), entregue (item já entregue), pedido_solicitado / pedido_confirmado (pedido inteiro), comanda (comanda inteira), recusa_portal. | Ações de cancelamento. | `pendente` |  |
| **Motivo do cancelamento** | `attributes.app.cancelamento.motivo` | Motivo digitado pelo operador. A tela só pede motivo para item já entregue e para recusa de pedido do portal. | Cancelamento de item entregue e recusa do portal. |  | sim |
| **Qtd. cancelada** | `attributes.app.cancelamento.quantidade` | Quantas unidades do item foram canceladas (cancelamento parcial cancela menos que o lançado). | Cancelamento de item. | `1` |  |
| **Estação do cancelamento** | `attributes.app.cancelamento.estacao` | cozinha ou bar: estação que precisa confirmar ou que confirmou. | Cancelamento de item ou pedido com preparo. |  |  |
| **Tratamento de estoque** | `attributes.app.cancelamento.tratamento_estoque` | Escolha do operador ao cancelar item entregue: erro de lançamento (volta ao estoque) ou preparado/entregue/perdido (não volta). | Cancelamento de item entregue. |  |  |
| **Estoque devolvido** | `attributes.app.cancelamento.estoque_estornado` | true quando o cancelamento devolveu o produto ao estoque. | Cancelamento de item entregue. |  |  |
| **Valor retirado (R$)** | `attributes.app.cancelamento.valor_retirado` | Quanto saiu do total da comanda. | Cancelamento de item entregue. |  |  |
| **Pedido cancelado junto** | `attributes.app.cancelamento.pedido_cancelado` | true quando o item cancelado era o último ativo e o pedido inteiro virou CANCELADO. | Cancelamento de item. |  |  |

### Conteúdo

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Dados enviados** | `attributes.app.payload.input` | O que a tela enviou (JSON), com senha, token, CPF, cartão, endereço e observação mascarados. Textos longos aparecem, mas não servem para busca. | Ações com corpo ou filtros. |  | sim |
| **Resposta** | `attributes.app.payload.output` | O que o sistema devolveu (JSON), com a mesma máscara. Respostas grandes aparecem só com o tamanho. | Ações com resposta JSON. |  | sim |

### Banco de dados

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **SQL executado** | `attributes.app.sql.text` | Roteiro do SQL que a ação executou, com os valores no lugar dos parâmetros, na ordem, com tempo e linhas de cada comando. | Ações que tocaram o banco. |  | sim |
| **Qtd. de SQL** | `attributes.app.database.query_count` | Quantos comandos SQL a ação executou. | Sempre. |  |  |
| **SQL distintos** | `attributes.app.database.distinct_statements` | Quantos comandos diferentes (mesmo texto conta uma vez). | Sempre. |  |  |
| **Maior repetição de SQL** | `attributes.app.database.max_repeats` | Quantas vezes o comando mais repetido rodou. Valor alto indica consulta em laço (N+1). | Sempre. |  |  |
| **SQL com erro** | `attributes.app.database.failed_count` | Quantos comandos SQL falharam. | Sempre. |  |  |
| **Captura de SQL** | `attributes.app.database.capture` | in_process = SQL capturado no driver do Postgres; none = captura desligada neste ambiente (sem SQL no documento). | Sempre. |  |  |

### Técnico

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Método HTTP** | `attributes.http.request.method` | GET, POST, PUT, PATCH ou DELETE. | Sempre. |  |  |
| **Rota** | `attributes.http.route` | Rota da API com parâmetros, por exemplo /api/operacao/comandas/:id/pedidos. | Sempre. |  |  |
| **Status HTTP** | `attributes.http.response.status_code` | Código HTTP da resposta (200, 201, 400, 409, 500…). | Sempre. |  |  |
| **Trace** | `attributes.trace_id` | Id do trace no APM, para abrir a requisição completa. | Quando há trace ativo. |  |  |
| **Id do evento** | `attributes.event.id` | Identificador único do documento. Para ligar com logs e trace use o Id da ação. | Sempre. |  |  |
| **Tipo de evento** | `attributes.event.action` | Sempre functional.action neste índice (padrão ECS). | Sempre. |  |  |
| **Desfecho** | `attributes.event.outcome` | success quando a ação foi aceita; failure quando foi recusada ou deu erro. | Sempre. |  |  |
| **Ambiente** | `attributes.data_stream.namespace` | dev ou prd (namespace do índice). | Sempre. |  |  |
| **Categoria** | `attributes.event.category` | Sempre functional neste índice. | Sempre. |  |  |

Outros tipos de objeto podem aparecer como `attributes.app.entity.<tipo>` (id do objeto). Quando a ação toca vários objetos do
mesmo tipo, o campo vira uma lista e o filtro casa com qualquer item.

## Cenários de cancelamento

Cada linha é um caso; a coluna **Tipo** é o valor de **Tipo de cancelamento** (`attributes.app.cancelamento.tipo`),
exceto `recusado`, que não preenche esse campo: a tentativa recusada se acha por **Resultado** `rejected`.
Cancelamentos com preparo têm duas etapas (pedido e confirmação da estação): filtre pelo **Item da comanda (id)** ou
pelo **Pedido (id)** para ver as duas. Cancelamento parcial (menos unidades que o lançado) vale para imediato, pendente e entregue:
a **Qtd. cancelada** mostra quantas saíram. Nenhum caso pede passo a mais ao operador: a trilha só registra o que a tela já envia.

| Tipo | Cenário | Quem faz | Ação | Frase no Kibana (exemplo) | Campos preenchidos | Depois |
|---|---|---|---|---|---|---|
| `imediato` | Item sem preparo (ex.: água, lata) ainda não entregue | Caixa/garçom, na tela da comanda | `comanda.cancelar_item` | Cancelado 1× Água da comanda nº 4 | Qtd. cancelada; Item, Produto e Pedido (id); Pedido cancelado junto quando era o último item | Nenhum: o item sai da comanda na hora. |
| `pendente` | Item com preparo (cozinha ou bar) ainda não entregue | Caixa/garçom, na tela da comanda | `comanda.cancelar_item` | Solicitado cancelamento de 1× Porção da comanda nº 4; aguardando confirmação da cozinha | Qtd. cancelada; Estação; Item, Produto e Pedido (id) | A estação precisa confirmar (tipo confirmado). Até lá o item fica "em cancelamento". |
| `confirmado` | Cozinha ou bar confirma o cancelamento pendente de um item | Cozinha/bar, no painel da estação | `cozinha.confirmar_cancelamento`<br>`bar.confirmar_cancelamento` | Cozinha confirmou o cancelamento de 1× Porção da comanda nº 4 · Pedido nº 12 da comanda nº 4 cancelado: nenhum item ativo | Qtd. cancelada; Estação; Pedido cancelado junto (true quando o pedido ficou sem itens) | Fim do cancelamento do item. Filtre pelo mesmo Item da comanda (id) para ver o pedido (pendente) e a confirmação. |
| `entregue` | Item já entregue ao cliente (inclusive chope servido) | Caixa com permissão "Cancelar item já entregue" | `comanda.cancelar_item` | Cancelado 1× Drink já entregue da comanda nº 4 (R$ 28,50 retirados) · motivo: Cliente desistiu · estoque devolvido | Motivo; Tratamento de estoque; Estoque devolvido; Valor retirado; Qtd. cancelada; Estação | Nenhum. Só é aceito em comanda sem pagamento. Clique repetido gera "Repetição sem nova alteração". |
| `pedido_solicitado` | Pedido inteiro marcado para cancelar no painel da estação | Dono | `cozinha.solicitar_cancelamento_pedido`<br>`bar.solicitar_cancelamento_pedido` | Pedido nº 12 da comanda nº 4 com cancelamento solicitado na cozinha | Estação; Pedido e Comanda (id) | A estação confirma (tipo pedido_confirmado). |
| `pedido_confirmado` | Estação confirma o cancelamento de um pedido inteiro | Cozinha/bar, no painel da estação | `cozinha.confirmar_cancelamento_pedido`<br>`bar.confirmar_cancelamento_pedido` | Pedido nº 12 da comanda nº 4 cancelado na cozinha | Estação; Pedido e Comanda (id) | Fim. Acontece depois de pedido_solicitado ou do cancelamento da comanda inteira com pedido na fila. |
| `comanda` | Comanda inteira cancelada | Caixa com permissão de cancelar comanda, ou dono | `comanda.cancelar`<br>`comanda_evento.cancelar` | Cancelada a comanda nº 3; 1 pedido(s) aguardando a cozinha/bar confirmar o cancelamento | Tipo de cancelamento; Comanda e Sessão de caixa (id) | Cada pedido que estava na fila precisa ser confirmado pela estação (pedido_confirmado). Recusado se a comanda tem pagamento. |
| `recusa_portal` | Pedido feito pelo cliente no portal recusado (modo evento) | Operador do evento | `pedido_portal.recusar` | Pedido do portal recusado · motivo: sem estoque | Motivo; Tipo de cancelamento | Nenhum. |
| `recusado` | Tentativa de cancelar recusada pelo sistema | Qualquer um | `comanda.cancelar_item`<br>`comanda.cancelar`<br>`cozinha.confirmar_cancelamento`<br>`bar.confirmar_cancelamento` | Recusado: Cancelou item da comanda · Este item já está em cancelamento | Resultado = rejected; o motivo da recusa está na frase e em Resposta. Não tem Tipo de cancelamento. | Nada mudou. Veja a lista de recusas comuns abaixo. |

### Recusas comuns

Aparecem como **Resultado** `rejected` e na frase "Recusado: <ação> · <mensagem>".

| Mensagem | O que significa |
|---|---|
| Este item já está em cancelamento | Já existe um cancelamento pendente para o item; falta a estação confirmar. |
| Este pedido já foi cancelado | O pedido do item já foi cancelado (ou está com cancelamento pendente). |
| Este item não possui cancelamento pendente | A estação tentou confirmar um item que ninguém pediu para cancelar (ou já confirmado). |
| Comanda não encontrada ou fechada | A comanda já foi fechada ou cancelada. |
| Esta comanda possui pagamentos. Use o fluxo próprio de correção ou estorno. | Item entregue não pode ser cancelado depois de pagamento registrado. |
| Comanda com pagamento registrado não pode ser cancelada | A comanda inteira não pode ser cancelada com pagamento registrado. |
| A quantidade disponível mudou em outra sessão. Atualize a comanda e tente novamente. | Outra pessoa alterou o item ao mesmo tempo. |
| Quantidade inválida para cancelamento | Quantidade maior que a lançada ou menor que 1. |
| Só o dono pode cancelar um pedido | Pedido inteiro só pode ser marcado para cancelar pelo dono. |

## Ações

Tradução de **Ação** (`attributes.app.action.name`). Ação fora desta lista recebe um código derivado da rota
(`<último trecho>.<método>`, por exemplo `status.patch`) e deve ganhar nome e tradução no catálogo.

| Código | Significado |
|---|---|
| `bar.avancar_pedido` | Bar avançou o pedido |
| `bar.confirmar_cancelamento` | Bar confirmou cancelamento de item |
| `bar.confirmar_cancelamento_pedido` | Bar confirmou o cancelamento do pedido inteiro |
| `bar.consultar_fila` | Consultou a fila do bar |
| `bar.solicitar_cancelamento_pedido` | Pediu o cancelamento de um pedido inteiro do bar |
| `caixa.abrir` | Abriu o caixa |
| `caixa.alterar_cardapio` | Alterou o cardápio do caixa |
| `caixa.alterar_preco` | Alterou preço no cardápio |
| `caixa.consultar` | Consultou o caixa |
| `caixa.consultar_cardapio` | Consultou o cardápio do caixa |
| `caixa.consultar_sessao` | Consultou uma sessão de caixa |
| `caixa.corrigir_movimento` | Corrigiu sangria ou suprimento |
| `caixa.encerrar_administrativo` | Encerrou o caixa administrativamente |
| `caixa.fechar` | Fechou o caixa |
| `caixa.listar_comandas` | Listou as comandas de uma sessão de caixa |
| `caixa.registrar_movimento` | Registrou sangria ou suprimento |
| `caixa.remover_chope` | Removeu o chope de uma torneira |
| `caixa.trocar_chope` | Trocou o chope de uma torneira |
| `comanda_evento.cancelar` | Cancelou a comanda (modo evento) |
| `comanda_evento.cancelar_item` | Cancelou item da comanda (modo evento) |
| `comanda.abrir` | Abriu comanda |
| `comanda.alterar_item` | Alterou item da comanda |
| `comanda.aplicar_desconto` | Aplicou desconto na comanda |
| `comanda.atender_balcao` | Atendeu no balcão |
| `comanda.avisar_cliente` | Marcou que o cliente foi avisado |
| `comanda.cancelar` | Cancelou a comanda |
| `comanda.cancelar_item` | Cancelou item da comanda |
| `comanda.cancelar_solicitacao_pagamento` | Cancelou a solicitação de pagamento |
| `comanda.consultar` | Abriu os detalhes da comanda |
| `comanda.espelho_turno` | Consultou o espelho do turno da comanda |
| `comanda.fechar` | Fechou a comanda (pagamento) |
| `comanda.fechar_grupo` | Fechou comandas em grupo |
| `comanda.filtrar` | Listou comandas |
| `comanda.lancar_itens` | Lançou itens na comanda |
| `comanda.vincular_cliente` | Associou cliente à comanda |
| `configuracao.alterar_operacao` | Alterou as configurações da operação |
| `configuracao.consultar_operacao` | Consultou as configurações da operação |
| `cozinha.avancar_pedido` | Cozinha avançou o pedido |
| `cozinha.confirmar_cancelamento` | Cozinha confirmou cancelamento de item |
| `cozinha.confirmar_cancelamento_pedido` | Cozinha confirmou o cancelamento do pedido inteiro |
| `cozinha.consultar_fila` | Consultou a fila da cozinha |
| `cozinha.solicitar_cancelamento_pedido` | Pediu o cancelamento de um pedido inteiro da cozinha |
| `estoque.ajuste` | Ajustou o estoque |
| `estoque.consultar` | Consultou o estoque |
| `estoque.definir_minimo` | Definiu o estoque mínimo |
| `estoque.entrada` | Deu entrada no estoque |
| `estoque.saida` | Deu saída no estoque |
| `pedido_portal.recusar` | Recusou pedido do portal do cliente (modo evento) |
| `produto.alterar` | Alterou produto |
| `produto.criar` | Cadastrou produto |
| `produto.criar_categoria` | Criou categoria de produto |
| `produto.excluir` | Excluiu produto |
| `produto.listar` | Listou produtos |
| `produto.listar_categorias` | Listou categorias de produto |
| `sessao.login` | Entrou no sistema |
| `sessao.logout` | Saiu do sistema |

## Dados pessoais

Nome e telefone do cliente, nome e e-mail do usuário e o motivo do cancelamento ficam visíveis por decisão de produto (2026-12-03). Senha, token, CPF/CNPJ,
cartão, endereço e observação são mascarados como `[REDACTED]` em **Dados enviados**, **Resposta** e **SQL executado**.
Retenção do índice e acesso ao Kibana de produção: pendentes (P2-10).
