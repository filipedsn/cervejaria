# Dicionário de dados — trilha funcional

Work item: TAP-209. Gerado por `backend/scripts/obs/functional-dictionary.ts md` a partir de
`backend/src/lib/functional/field-dictionary.ts`. Não edite à mão: altere o dicionário no código e gere de novo.

Índice: `logs-functional.otel-<ambiente>`. Data view no Kibana: **Quiver Tap Trilha Funcional DEV** e **Quiver Tap Trilha Funcional PRD** (rótulos e descrições aplicados por `functional-dictionary.ts kibana [prd]`). Cada documento é uma ação de negócio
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
| Tentativas de login recusadas | **Resultado do login** — `attributes.app.login.resultado : "recusado"` |
| Tudo de um membro da equipe (inclusive senha) | **Membro da equipe (id)** — `attributes.app.entity.usuario : "<id>"` |
| Recebimentos de fiado | **Ação** — `attributes.app.action.name : "conta_pendente.receber"` |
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
| **Id da ação** | `attributes.app.action.id` | Identificador único da ação, gerado no servidor a cada requisição (requisição repetida pelo cliente ganha outro id). Para ligar aos logs técnicos e ao trace, use a Correlação. | Sempre. |  |  |
| **Tela** | `attributes.ui.screen` | Tela do sistema em que a ação foi feita. | Quando a rota tem tela conhecida. | `Nova comanda` |  |
| **Atualização automática** | `attributes.app.consulta.automatica` | true quando a ação é uma consulta que a tela repete sozinha (fila da cozinha, ranking, portal do cliente). Só a primeira de cada 10 min por pessoa e rota vira documento. | Consultas de atualização automática. | `true` |  |
| **Repetições omitidas** | `attributes.app.consulta.omitidas` | Quantas consultas automáticas iguais (mesma pessoa, empresa e rota) aconteceram desde o documento anterior e não foram registradas. | Consultas de atualização automática. | `19` |  |
| **Tipo do erro** | `attributes.app.erro.tipo` | Por que não deu certo: validacao (dado inválido), código do banco (P2002 = duplicado), http_<status> na recusa de regra (http_409 conflito, http_403 sem permissão) ou a classe do erro. Detalhe no log, pelo correlationId. | Status 400 ou mais. | `validacao` |  |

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
| **Conta pendente (id)** | `attributes.app.entity.conta_pendente` | Id da conta pendente (fiado) criada ao fechar a comanda deixando o saldo para depois. | Recebimento de conta pendente. |  |  |
| **Agenda (id)** | `attributes.app.entity.agenda` | Id da agenda operacional (repetição de turnos/eventos). | Ações da agenda. |  |  |
| **Ocorrência da agenda (id)** | `attributes.app.entity.agenda_ocorrencia` | Id de um dia gerado pela agenda. | Cancelar, restaurar ou criar ocorrência. |  |  |
| **Cardápio (id)** | `attributes.app.entity.cardapio` | Id do cardápio. | Ações de cardápio. |  |  |
| **Opcional (id)** | `attributes.app.entity.opcional` | Id do opcional (adicional) de produto. | Ações de opcionais. |  |  |
| **Categoria (id)** | `attributes.app.entity.categoria` | Id da categoria de produto. | Ações de categoria. |  |  |
| **Membro da equipe (id)** | `attributes.app.entity.usuario` | Id do usuário tocado pela ação (cadastro, permissões, login, redefinição de senha). Quem fez a ação está em Usuário. | Equipe, login e senha. |  |  |
| **Torneira (id)** | `attributes.app.entity.tap` | Id da torneira de chope. | Trocar, remover ou ativar chope. |  |  |
| **Trailer (id)** | `attributes.app.entity.trailer` | Id do trailer (ponto de venda do modo evento). | Cadastro de trailer e portal do evento. |  |  |
| **Pedido do portal (id)** | `attributes.app.entity.pedido_cliente` | Id do pedido feito pelo cliente no portal (QR code), antes de virar pedido da comanda. | Pedidos e recusas do portal. |  |  |
| **Configuração da operação (id)** | `attributes.app.entity.configuracao_operacional` | Id da configuração da operação da empresa (módulos e capacidades). | Alterações de configuração. |  |  |
| **Configuração do ponto de venda (id)** | `attributes.app.entity.configuracao_ponto_venda` | Id da configuração de um ponto de venda. | Alterações de configuração do ponto de venda. |  |  |

### Cliente

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Cliente (id)** | `attributes.app.entity.cliente` | Id do cliente da comanda ou do cliente tocado pela ação. | Comanda com cliente associado, ou ação sobre o cliente. |  |  |
| **Cliente** | `attributes.app.cliente.nome` | Nome do cliente da comanda. | Comanda com cliente associado. |  | sim |
| **Telefone do cliente** | `attributes.app.cliente.telefone` | Telefone do cliente da comanda (só dígitos). | Comanda com cliente que tem telefone. |  | sim |

### Cancelamento

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Tipo de cancelamento** | `attributes.app.cancelamento.tipo` | imediato, pendente (aguarda cozinha/bar), confirmado (estação confirmou), entregue (já entregue), pedido_solicitado / pedido_confirmado (pedido inteiro), comanda (inteira), recusa_portal (equipe recusou), cancelado_pelo_cliente (no portal). | Ações de cancelamento. | `pendente` |  |
| **Motivo do cancelamento** | `attributes.app.cancelamento.motivo` | Motivo digitado pelo operador. A tela só pede motivo para item já entregue e para recusa de pedido do portal. | Cancelamento de item entregue e recusa do portal. |  | sim |
| **Qtd. cancelada** | `attributes.app.cancelamento.quantidade` | Quantas unidades do item foram canceladas (cancelamento parcial cancela menos que o lançado). | Cancelamento de item. | `1` |  |
| **Estação do cancelamento** | `attributes.app.cancelamento.estacao` | cozinha ou bar: estação que precisa confirmar ou que confirmou. | Cancelamento de item ou pedido com preparo. |  |  |
| **Tratamento de estoque** | `attributes.app.cancelamento.tratamento_estoque` | Escolha do operador ao cancelar item entregue: erro de lançamento (volta ao estoque) ou preparado/entregue/perdido (não volta). | Cancelamento de item entregue. |  |  |
| **Estoque devolvido** | `attributes.app.cancelamento.estoque_estornado` | true quando o cancelamento devolveu o produto ao estoque. | Cancelamento de item entregue. |  |  |
| **Valor retirado (R$)** | `attributes.app.cancelamento.valor_retirado` | Quanto saiu do total da comanda. | Cancelamento de item entregue. |  |  |
| **Pedido cancelado junto** | `attributes.app.cancelamento.pedido_cancelado` | true quando o item cancelado era o último ativo e o pedido inteiro virou CANCELADO. | Cancelamento de item. |  |  |

### Operação

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Tempo de preparo (min)** | `attributes.app.pedido.tempo_preparo_min` | Minutos entre o pedido chegar na cozinha/bar e ficar pronto (ou ser entregue, quando a estação não marca pronto). Alimenta o alerta de cozinha/bar atrasado. | Avançar pedido para pronto ou entregue. | `18` |  |
| **Diferença no fechamento (R$)** | `attributes.app.caixa.divergencia` | Soma das diferenças (sem sinal) entre o contado e o esperado em dinheiro, Pix, débito e crédito. Alimenta o alerta de caixa fechado com diferença. | Fechar caixa. | `2.5` |  |
| **Esperado no fechamento (R$)** | `attributes.app.caixa.esperado` | Total que o sistema esperava no fechamento: dinheiro na gaveta (troco + vendas em dinheiro + suprimentos − sangrias) mais Pix, débito e crédito. | Fechar caixa. | `1480` |  |
| **Contado no fechamento (R$)** | `attributes.app.caixa.contado` | Soma do que foi informado como contado em dinheiro, Pix, débito e crédito ao fechar o caixa. | Fechar caixa. | `1400` |  |
| **Fechado sem contagem** | `attributes.app.caixa.sem_contagem` | true quando os quatro valores contados vieram zerados e havia valor esperado: ninguém contou o caixa. Nesse caso a diferença não é falta de dinheiro. | Fechar caixa. | `true` |  |

### Login e senha

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Resultado do login** | `attributes.app.login.resultado` | entrou ou recusado. | Login. | `recusado` |  |
| **Motivo da recusa do login** | `attributes.app.login.motivo` | e-mail ou senha não conferem, ou empresa inativa. A tela mostra a mesma mensagem genérica. | Login recusado. |  |  |
| **E-mail digitado** | `attributes.app.login.email` | E-mail digitado no esqueci a senha (pode não existir no cadastro). No login recusado não é gravado: veja E-mail mascarado e Hash do e-mail. | Esqueci a senha. |  | sim |
| **E-mail mascarado** | `attributes.app.login.email_mascarado` | E-mail digitado no login recusado, mascarado (primeira letra do nome e do domínio). Pode ser de outra pessoa, por isso não vai inteiro. | Login recusado. | `f***@e***.com` |  |
| **Hash do e-mail** | `attributes.app.login.email_hash` | Hash curto (SHA-256, 12 caracteres) do e-mail digitado no login recusado, em minúsculas. Igual em tentativas com o mesmo e-mail: serve para ver tentativas repetidas. | Login recusado. | `3f2a9c0b1d4e` |  |
| **Sessão no logout** | `attributes.app.logout.sessao` | ativa = saiu com a sessão válida; expirada = sessão já vencida, mas a assinatura confere e o autor foi identificado; ausente = sem sessão válida (autor desconhecido). | Sair do sistema. | `expirada` |  |
| **E-mail cadastrado** | `attributes.app.senha.usuario_encontrado` | true quando o e-mail do esqueci a senha pertence a um usuário. A tela responde igual nos dois casos. | Esqueci a senha. |  |  |
| **Link enviado** | `attributes.app.senha.email_enviado` | true quando o e-mail com o link de redefinição saiu; false quando o envio falhou. | Esqueci a senha com e-mail cadastrado. |  |  |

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
| **SQL sem detalhe** | `attributes.app.database.sem_detalhe` | Comandos além dos 300 primeiros da ação: sem parâmetros nem horário de cada um, mas contados por texto na lista de comandos (statements), na maior repetição e nas falhas. | Ações com mais de 300 comandos SQL. | `120` |  |
| **Captura de SQL** | `attributes.app.database.capture` | in_process = SQL capturado no driver do Postgres; none = captura desligada neste ambiente (sem SQL no documento). | Sempre. |  |  |

### Técnico

| Rótulo | Campo | O que é | Quando aparece | Exemplo | Pessoal |
|---|---|---|---|---|---|
| **Método HTTP** | `attributes.http.request.method` | GET, POST, PUT, PATCH ou DELETE. | Sempre. |  |  |
| **Rota** | `attributes.http.route` | Rota da API com parâmetros, por exemplo /api/operacao/comandas/:id/pedidos. | Sempre. |  |  |
| **Status HTTP** | `attributes.http.response.status_code` | Código HTTP da resposta (200, 201, 400, 409, 500…). | Sempre. |  |  |
| **Correlação** | `attributes.correlationId` | Id de correlação enviado pela tela (ou gerado no servidor) que liga este documento aos logs técnicos, ao trace e à auditoria. Requisição repetida com o mesmo id aparece em mais de uma ação. | Sempre. |  |  |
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
| `cancelado_pelo_cliente` | Cliente cancela o próprio pedido no portal do evento antes de a equipe confirmar | Cliente, no celular (portal do evento) | `portal_evento.cancelar_pedido` | Cliente cancelou o pedido pelo portal | Tipo de cancelamento; Pedido do portal (id) quando a rota o informa | Nenhum: o pedido some da fila da equipe. |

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
| `admin.alterar_configuracao_empresa` | Admin alterou a configuração da empresa |
| `admin.alterar_configuracoes` | Admin alterou configurações da plataforma |
| `admin.alterar_empresa` | Admin alterou empresa |
| `admin.ativar_desativar_empresa` | Admin ativou ou desativou empresa |
| `admin.baixar_backup` | Admin baixou backup |
| `admin.consultar_configuracao_empresa` | Admin consultou a configuração da empresa |
| `admin.consultar_configuracoes` | Admin consultou configurações da plataforma |
| `admin.consultar_empresa` | Admin abriu os detalhes da empresa |
| `admin.consultar_metricas` | Admin consultou métricas mensais |
| `admin.criar_empresa` | Admin criou empresa |
| `admin.extrair_cores_empresa` | Admin extraiu de novo as cores da empresa |
| `admin.gerar_backup` | Admin gerou backup |
| `admin.listar_backups` | Admin listou backups |
| `admin.listar_empresas` | Admin listou empresas |
| `admin.provisionar_empresa` | Admin provisionou empresa |
| `admin.testar_email` | Admin testou o envio de e-mail |
| `agenda.agendar` | Criou agendamento |
| `agenda.alterar` | Alterou agenda |
| `agenda.arquivar` | Arquivou agenda |
| `agenda.ativar` | Salvou e ativou agenda |
| `agenda.cancelar_ocorrencia` | Cancelou um dia da agenda |
| `agenda.criar` | Criou agenda |
| `agenda.criar_ocorrencia` | Criou um dia avulso na agenda |
| `agenda.gerar_ocorrencias` | Gerou os dias da agenda |
| `agenda.interromper` | Interrompeu agenda |
| `agenda.listar_arquivadas` | Listou agendas arquivadas |
| `agenda.listar_ocorrencias` | Consultou a agenda |
| `agenda.restaurar_ocorrencia` | Restaurou um dia da agenda |
| `agenda.retomar` | Retomou agenda |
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
| `caixa.consultar_recebimentos_anteriores` | Consultou recebimentos de turnos anteriores |
| `caixa.consultar_sessao` | Consultou uma sessão de caixa |
| `caixa.corrigir_movimento` | Corrigiu sangria ou suprimento |
| `caixa.encerrar_administrativo` | Encerrou o caixa administrativamente |
| `caixa.fechar` | Fechou o caixa |
| `caixa.listar_comandas` | Listou as comandas de uma sessão de caixa |
| `caixa.listar_taps` | Listou as torneiras no caixa |
| `caixa.registrar_movimento` | Registrou sangria ou suprimento |
| `caixa.remover_chope` | Removeu o chope de uma torneira |
| `caixa.trocar_chope` | Trocou o chope de uma torneira |
| `cardapio.alterar` | Alterou cardápio |
| `cardapio.ativar_desativar` | Ativou ou desativou cardápio |
| `cardapio.consultar` | Abriu os detalhes do cardápio |
| `cardapio.consultar_catalogo` | Consultou o catálogo do cardápio |
| `cardapio.criar` | Criou cardápio |
| `cardapio.excluir` | Excluiu cardápio |
| `cardapio.listar` | Listou cardápios |
| `cliente.alterar` | Alterou cadastro do cliente |
| `cliente.anonimizar` | Anonimizou cliente (LGPD) |
| `cliente.buscar_ou_criar` | Identificou cliente pelo telefone (cria se não existe) |
| `cliente.consultar` | Abriu o cadastro do cliente |
| `cliente.consultar_historico` | Consultou o histórico do cliente |
| `cliente.criar` | Cadastrou cliente |
| `cliente.excluir` | Excluiu cliente |
| `cliente.listar` | Listou clientes |
| `cliente.unir` | Uniu cadastros duplicados do cliente |
| `comanda_evento.abrir` | Abriu comanda (modo evento) |
| `comanda_evento.aplicar_desconto` | Aplicou desconto na comanda (modo evento) |
| `comanda_evento.cancelar` | Cancelou a comanda (modo evento) |
| `comanda_evento.cancelar_item` | Cancelou item da comanda (modo evento) |
| `comanda_evento.consultar` | Abriu os detalhes da comanda (modo evento) |
| `comanda_evento.fechar` | Fechou a comanda (modo evento, pagamento) |
| `comanda_evento.fechar_grupo` | Fechou comandas em grupo (modo evento) |
| `comanda_evento.lancar_itens` | Lançou item na comanda (modo evento) |
| `comanda_evento.lancar_itens_lote` | Lançou itens na comanda (modo evento) |
| `comanda_evento.listar` | Listou comandas do evento |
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
| `configuracao.alterar_alerta_balcao` | Alterou o alerta de balcão do portal |
| `configuracao.alterar_capacidades` | Alterou capacidades da operação (cozinha, bar, estoque…) |
| `configuracao.alterar_categorias_portal` | Alterou as categorias do portal |
| `configuracao.alterar_chave_pix` | Alterou a chave PIX |
| `configuracao.alterar_marca` | Alterou a marca (cores e textos) |
| `configuracao.alterar_modo_operacao` | Alterou as preferências da tela de comandas |
| `configuracao.alterar_modulos` | Alterou módulos da operação |
| `configuracao.alterar_operacao` | Alterou as configurações da operação |
| `configuracao.consultar_alerta_balcao` | Consultou o alerta de balcão do portal |
| `configuracao.consultar_categorias_portal` | Consultou as categorias do portal |
| `configuracao.consultar_contexto` | Carregou a configuração da operação (ao abrir o sistema) |
| `configuracao.consultar_marca` | Consultou a marca (logo e cores) |
| `configuracao.consultar_operacao` | Consultou as configurações da operação |
| `configuracao.enviar_fundo_portal` | Enviou fundo do portal |
| `configuracao.enviar_logo` | Enviou logo |
| `configuracao.extrair_cores` | Extraiu as cores do logo |
| `configuracao.remover_fundo_portal` | Removeu fundo do portal |
| `conta_pendente.consultar_resumo` | Consultou o resumo de recebimentos de contas pendentes |
| `conta_pendente.listar` | Listou contas pendentes |
| `conta_pendente.receber` | Recebeu pagamento de conta pendente |
| `cozinha.avancar_pedido` | Cozinha avançou o pedido |
| `cozinha.confirmar_cancelamento` | Cozinha confirmou cancelamento de item |
| `cozinha.confirmar_cancelamento_pedido` | Cozinha confirmou o cancelamento do pedido inteiro |
| `cozinha.consultar_fila` | Consultou a fila da cozinha |
| `cozinha.solicitar_cancelamento_pedido` | Pediu o cancelamento de um pedido inteiro da cozinha |
| `dashboard.consultar` | Abriu o dashboard |
| `dashboard.consultar_empresa` | Abriu o dashboard da empresa |
| `dashboard.consultar_produto` | Consultou um produto no dashboard |
| `dashboard.consultar_produtos` | Consultou o ranking de produtos do dashboard |
| `equipe.alterar_permissoes` | Alterou permissões de membro da equipe |
| `equipe.cadastrar` | Cadastrou membro da equipe |
| `equipe.listar` | Listou a equipe |
| `estoque.ajuste` | Ajustou o estoque |
| `estoque.consultar` | Consultou o estoque |
| `estoque.definir_minimo` | Definiu o estoque mínimo |
| `estoque.entrada` | Deu entrada no estoque |
| `estoque.saida` | Deu saída no estoque |
| `evento_caixa.abrir` | Abriu o caixa do evento |
| `evento_caixa.consultar` | Consultou o caixa do evento |
| `evento_caixa.fechar` | Fechou o caixa do evento |
| `evento_caixa.registrar_movimento` | Registrou sangria ou suprimento no caixa do evento |
| `evento_conta_pendente.listar` | Listou contas pendentes do evento |
| `evento_conta_pendente.receber` | Recebeu pagamento de conta pendente do evento |
| `evento.alterar` | Alterou evento |
| `evento.alterar_cardapio` | Alterou o cardápio do evento |
| `evento.ativar_tap` | Ativou ou desativou torneira do evento |
| `evento.cancelar_agendamento` | Cancelou o agendamento do evento |
| `evento.consultar` | Abriu os detalhes do evento |
| `evento.consultar_ativo` | Consultou o evento ativo |
| `evento.consultar_cardapio` | Consultou o cardápio do evento |
| `evento.consultar_dashboard` | Abriu o dashboard do evento |
| `evento.consultar_resumo` | Consultou o resumo executivo do evento |
| `evento.criar` | Criou evento |
| `evento.excluir` | Excluiu evento |
| `evento.exportar_transacoes` | Exportou as transações do evento (CSV) |
| `evento.fechar` | Encerrou evento |
| `evento.iniciar` | Iniciou evento |
| `evento.listar` | Listou eventos |
| `evento.listar_ativos` | Listou eventos ativos |
| `evento.listar_taps` | Listou as torneiras do evento |
| `evento.listar_transacoes` | Listou as transações do evento |
| `evento.reabrir` | Reabriu evento |
| `evento.remover_chope` | Removeu o chope de uma torneira do evento |
| `evento.reverter_para_agendado` | Voltou o evento para agendado |
| `evento.trocar_chope` | Trocou o chope de uma torneira do evento |
| `notificacao.ativar` | Ativou notificações no aparelho |
| `notificacao.consultar_chave` | Preparou notificações no aparelho |
| `notificacao.desativar` | Desativou notificações no aparelho |
| `onboarding.consultar_pendencias` | Consultou as pendências de configuração inicial |
| `opcional.alterar` | Alterou opcional |
| `opcional.criar` | Criou opcional |
| `opcional.excluir` | Excluiu opcional |
| `opcional.listar` | Listou opcionais |
| `pedido_portal.confirmar` | Confirmou pedido do portal (modo evento) |
| `pedido_portal.listar` | Listou pedidos do portal (modo evento) |
| `pedido_portal.recusar` | Recusou pedido do portal do cliente (modo evento) |
| `ponto_venda.criar` | Criou ponto de venda |
| `ponto_venda.listar` | Listou pontos de venda |
| `portal_evento.cancelar_pedido` | Cliente cancelou pedido no portal do evento |
| `portal_evento.consultar_cardapio` | Cliente consultou o cardápio no portal do evento |
| `portal_evento.consultar_comanda` | Cliente consultou a comanda no portal do evento |
| `portal_evento.consultar_trailer` | Cliente abriu o portal do trailer (evento) |
| `portal_evento.entrar` | Cliente entrou no portal do evento |
| `portal_evento.fazer_pedido` | Cliente fez pedido pelo portal do evento |
| `portal_evento.identificar_cliente` | Portal do evento procurou o cliente pelo telefone |
| `portal_evento.listar_pedidos` | Cliente listou os pedidos no portal do evento |
| `portal.abrir_comanda` | Cliente abriu comanda pelo portal (QR code) |
| `portal.consultar_cardapio` | Cliente consultou o cardápio no portal |
| `portal.consultar_categorias` | Cliente consultou as categorias no portal |
| `portal.consultar_comanda` | Cliente consultou a comanda no portal |
| `portal.consultar_empresa` | Cliente abriu o portal (dados da empresa) |
| `portal.consultar_ponto_venda` | Cliente abriu o portal do ponto de venda |
| `portal.fazer_pedido` | Cliente fez pedido pelo portal |
| `portal.identificar_cliente` | Portal procurou o cliente pelo telefone |
| `portal.sair` | Cliente saiu do portal |
| `portal.solicitar_pagamento` | Cliente pediu a conta pelo portal |
| `produto.alterar` | Alterou produto |
| `produto.alterar_categoria` | Alterou categoria de produto |
| `produto.ativar_desativar` | Ativou ou desativou produto |
| `produto.consultar` | Abriu os detalhes do produto |
| `produto.consultar_combo` | Consultou a composição do combo |
| `produto.consultar_opcionais` | Consultou os opcionais do produto |
| `produto.consultar_ordem_categorias` | Consultou a ordem das categorias |
| `produto.converter_combo` | Converteu produto em combo |
| `produto.criar` | Cadastrou produto |
| `produto.criar_categoria` | Criou categoria de produto |
| `produto.definir_combo` | Alterou a composição do combo |
| `produto.definir_opcionais` | Definiu os opcionais do produto |
| `produto.excluir` | Excluiu produto |
| `produto.excluir_categoria` | Excluiu categoria de produto |
| `produto.listar` | Listou produtos |
| `produto.listar_categorias` | Listou categorias de produto |
| `produto.ordenar_categorias` | Mudou a ordem das categorias |
| `ranking.consultar_evento` | Consultou o ranking do evento |
| `ranking.consultar_evento_periodo` | Consultou o ranking do evento por período |
| `ranking.consultar_pdv` | Consultou o ranking do ponto de venda |
| `ranking.consultar_pdv_agenda` | Consultou o ranking de uma agenda |
| `ranking.consultar_pdv_ocorrencias` | Consultou o ranking por dia da agenda |
| `ranking.consultar_pdv_periodo` | Consultou o ranking do ponto de venda por período |
| `ranking.consultar_serie` | Consultou o ranking de uma série de eventos |
| `relatorio.consultar_evento` | Consultou o relatório do evento |
| `relatorio.exportar_evento` | Exportou o relatório do evento (CSV) |
| `senha.redefinir` | Redefiniu a senha pelo link |
| `senha.solicitar_redefinicao` | Pediu link para redefinir a senha |
| `sessao.consultar` | Conferiu a sessão (quem está logado) |
| `sessao.login` | Entrou no sistema |
| `sessao.logout` | Saiu do sistema |
| `sistema.consultar_bloqueio_escrita` | Conferiu se o sistema está em manutenção (escrita bloqueada) |
| `sistema.consultar_origem_app` | Consultou o endereço do app (desenvolvimento) |
| `tap.alterar` | Alterou torneira |
| `tap.ativar_desativar` | Ativou ou desativou torneira |
| `tap.criar` | Cadastrou torneira |
| `tap.excluir` | Excluiu torneira |
| `tap.listar` | Listou torneiras |
| `trailer.alterar` | Alterou trailer |
| `trailer.ativar_desativar` | Ativou ou desativou trailer |
| `trailer.criar` | Cadastrou trailer |
| `trailer.excluir` | Excluiu trailer |
| `trailer.listar` | Listou trailers |
| `trailer.listar_operacao` | Listou trailers em operação |
| `venda_avulsa.registrar` | Registrou venda avulsa (sem comanda aberta) |
| `venda_avulsa.registrar_evento` | Registrou venda avulsa (modo evento) |

## Dados pessoais

Nome e telefone do cliente, nome e e-mail do usuário, o e-mail digitado no login/esqueci a senha e o motivo do cancelamento ficam visíveis por decisão de produto (2026-12-03). Senha, token (inclusive o link de redefinição), CPF/CNPJ,
cartão, endereço e observação são mascarados como `[REDACTED]` em **Dados enviados**, **Resposta** e **SQL executado**.
Retenção do índice: 7 dias em DEV e 30 em PRD (template `quiver-tap-functional-<ambiente>`). Acesso ao Kibana de produção: pendente (P2-10).
