# Cinco perguntas — inventário da aplicação

Work item: TAP-209. Este documento é o inventário de telas. O relato as-is × alvo e a camada semântica estão em [RELATORIO-AS-IS-ALVO.md](./RELATORIO-AS-IS-ALVO.md). A instrumentação que faz o Kibana responder estas frases fica fora daqui. O significado de cada coluna no Kibana está no [dicionário de dados](./DICIONARIO-TRILHA-FUNCIONAL.md).

Contrato de toda ação que grava, altera ou falha. Consulta (GET) responde 1, 2 e 4. A leitura no Kibana é a frase e as colunas semânticas; o nome do campo abaixo é só armazenamento.

| # | Pergunta | Forma |
|---|---|---|
| 1 | Qual tela | Nome de negócio: Comanda, Adicionar itens, Estoque, Pagamento, Cliente |
| 2 | Quem | Funcionário: e-mail. Cliente do portal: nome e telefone |
| 3 | SQL | Comando do Postgres com parâmetros, no sucesso e no erro, no mesmo trace |
| 4 | Rota | Rota por extenso, por exemplo `POST /api/operacao/comandas/:id/pedidos` |
| 5 | Fato | Frase com o dado. Sucesso e erro |

Exemplo de fato: "Adicionado Churrasquinho de boi à comanda do Filipe / 27981283526". Erro: "Erro ao editar o estoque de Água com gás".

Estado em 2026-12-01, Audit DEV: o pedido de cozinha saiu como "Pedido operacao #? — 1 item(ns)", com e-mail do funcionário e id da comanda. Sem tela, sem nome do produto, sem telefone, sem SQL. Nenhuma linha abaixo está coberta nesse formato. Status de todas: **gap**.

Rotas de tela: `frontend/src/App.tsx`. Prefixo de API do caixa: `/api/operacao`. O modo evento repete comanda, pagamento e caixa em `/api/comandas`, `/api/pagamentos` e `/api/eventos/:eventoId/caixa`.

## Caixa (PDV)

| Tela | Rota UI | Ações | Fato esperado |
|---|---|---|---|
| Entrada | `/` | redirect | "Abriu a home operacional" |
| Comandas | `/operacao/comandas` | `GET /api/operacao/comandas` | "Listou comandas abertas" |
| Nova comanda | `/operacao/comandas/nova` | `POST /api/operacao/comandas` | "Abriu a comanda de {nome} / {telefone}" |
| Comanda | `/operacao/comandas/:id` | ver detalhes, cliente, desconto, cancelar, atendimento balcão | "Alterou o cliente da comanda para {nome} / {telefone}" |
| Adicionar itens | mesma tela | `POST /api/operacao/comandas/:id/pedidos` | "Adicionado {produto} à comanda de {nome} / {telefone}" |
| Alterar quantidade | mesma tela | `PATCH .../itens/:itemId` | "Alterou {produto} para {qtd} na comanda de {nome}" |
| Cancelar item | mesma tela | `DELETE .../itens/:itemId` | "Removeu {produto} da comanda de {nome}" |
| Pagamento | mesma tela | `POST .../pagamentos` | "Recebeu {forma} R$ {valor} da comanda de {nome} / {telefone}" |
| Resolver solicitação | mesma tela | `DELETE .../solicitacao-pagamento` | "Equipe resolveu a solicitação de pagamento de {nome}" |
| Fechar grupo | mesma tela | `POST /api/operacao/comandas/fechar-grupo` | "Fechou {n} comandas com {forma} R$ {valor}" |
| Venda avulsa | `/operacao/comandas/venda-avulsa` | `POST /api/operacao/vendas` | "Venda avulsa de {produto} por R$ {valor}" |
| Caixa | `/operacao/caixa` | abrir, fechar, movimento, corrigir movimento | "Abriu o caixa com troco R$ {valor}" / "Erro ao fechar o caixa: {motivo}" |
| Chope no tap | mesma tela | `PUT/DELETE /api/operacao/caixa/taps/:tapId/chope` | "Posicionou {chope} no tap {nome}" |
| Cardápio do turno | mesma tela | `PUT/PATCH /api/operacao/caixa/cardapio` | "Alterou o preço de {produto} no turno para R$ {valor}" |
| Cozinha | `/operacao/cozinha` | `PATCH /api/operacao/cozinha/:id/status` | "Cozinha marcou {produto} de {nome} como {status}" |
| Cozinha TV | `/operacao/cozinha/tv` | leitura da fila | "Abriu a TV da cozinha" |
| Bar | `/operacao/bar` | mesmo contrato da cozinha, estação bar | "Bar marcou {produto} como {status}" |
| Bar TV | `/operacao/bar/tv` | leitura | "Abriu a TV do bar" |
| Estoque | `/operacao/estoque` | `POST entrada`, `POST saida`, `POST ajuste`, `PUT minimo` | "Erro ao editar o estoque de Água com gás" |
| Cardápio | `/operacao/catalogo` | produto, categoria, opcional, combo em `/api/operacao/produtos` | "Alterou o preço de {produto} para R$ {valor}" |
| Agenda | `/operacao/agenda` | agendas e ocorrências | "Agendou {nome} em {data}" |
| Contas pendentes | `/operacao/contas-pendentes` | `POST /api/operacao/contas-pendentes/:id/pagamentos` | "Recebeu R$ {valor} da conta de {nome}" |
| Quadro | `/operacao/dashboard` | GET | "Abriu o quadro do turno" |
| Resumo do turno | `/operacao/turnos/:sessaoId` | GET sessão | "Abriu o resumo do turno {id}" |
| Configurações | `/operacao/configuracoes/:tab` | equipe, PIX, branding, capacidades, portal | "Alterou {campo} nas configurações" |
| Sem acesso | `/operacao/sem-acesso` | nenhuma mutação | "Tentou abrir o PDV sem permissão" |

## Evento

| Tela | Rota UI | Ações | Fato esperado |
|---|---|---|---|
| Trailer | `/trailer` | seleção de contexto | "Selecionou o trailer {nome}" |
| Eventos | `/eventos` | `POST/PATCH/DELETE /api/eventos` | "Abriu o evento {nome}" |
| Comandas do evento | `/comandas` | `POST /api/comandas` | "Abriu a comanda de {nome} / {telefone}" |
| Comanda do evento | `/comandas/:id` | itens, desconto, cancelar | "Adicionado {produto} à comanda de {nome}" |
| Pagamento do evento | mesma tela | `POST /api/pagamentos/comandas/:id/fechar` | "Recebeu {forma} R$ {valor} da comanda de {nome}" |
| Caixa do evento | fluxo do evento | `/api/eventos/:eventoId/caixa/abrir|fechar|movimentos` | "Abriu o caixa do evento {nome}" |
| Tap do evento | fluxo do evento | `PUT /api/eventos/:id/taps/:tapId/chope` | "Posicionou {chope} no tap {nome}" |
| Contas do evento | `/eventos/:eventoId/contas-pendentes` | pagamento da conta | "Recebeu R$ {valor} da conta de {nome}" |
| Clientes | `/clientes`, `/clientes/novo`, `/clientes/:id` | criar, editar, unir, excluir | "Alterou o telefone de {nome} para {telefone}" |
| Ranking | `/ranking/...` e TVs | leitura | "Abriu o ranking de {evento}" |
| Quadro | `/dashboard` | GET | "Abriu o quadro" |
| Resumo | `/eventos/:eventoId/resumo` | GET | "Abriu o resumo de {evento}" |
| Configurações | `/configuracoes/:tab` | mesmo contrato do dono | "Alterou {campo} nas configurações" |

## Portal do cliente

Ator da pergunta 2 aqui é nome + telefone, não e-mail.

| Tela | Rota UI | Ações | Fato esperado |
|---|---|---|---|
| Portal PDV | `/c/:slug/p/:pontoVendaId` | `POST .../comandas` | "Cliente {nome} / {telefone} abriu comanda" |
| Cardápio do portal | mesma tela | `POST .../comanda/pedidos` | "Cliente {nome} / {telefone} pediu {produto}" |
| Pedir a conta | mesma tela | `POST .../comanda/solicitar-pagamento` | "Cliente {nome} / {telefone} pediu a conta" |
| Portal evento | `/c/:slug/t/:trailerId` | sessão e pedidos em `/api/public/.../cliente` | "Cliente {nome} / {telefone} pediu {produto}" |
| Cancelar pedido | portal evento | `POST /cliente/pedidos/:id/cancelar` | "Cliente {nome} cancelou {produto}" |

## Acesso e admin

| Tela | Rota UI | Ações | Fato esperado |
|---|---|---|---|
| Login | `/login` | `POST /api/auth/login` | "Login de {email}" / "Erro de login para {email}" |
| Esqueci a senha | `/forgot-password` | `POST /api/auth/forgot-password` | "Pediu redefinição para {email}" |
| Nova senha | `/reset-password` | `POST /api/auth/reset-password` | "Redefiniu a senha de {email}" |
| Empresas | `/admin/cervejarias` | provisionar e alterar empresa | "Provisionou a empresa {nome}" |
| Configurações admin | `/admin/configuracoes` | configuração global | "Alterou {campo} no admin" |

## Fora da tela

| Origem | Ações | Fato esperado |
|---|---|---|
| Job da agenda | renovação a cada 6 h | "Job gerou ocorrências da agenda {nome}" |
| Poller de alerta | Kibana → Telegram | "Job enviou alerta {nome}" |

Leitura de saúde (`/api/health`, `/api/ready`) não entra no fato de negócio.

## O que falta para o Kibana responder

1. `ui.screen` em toda mutação, vindo da tela que disparou a ação.
2. Cliente sempre com nome e telefone. Hoje o portal grava `actor.cliente_id`.
3. SQL do Postgres (comando + parâmetros) no mesmo trace, sucesso e erro. O cliente em `observed-prisma.ts` não captura SQL. `prisma-audit.ts` não está ligado e só resume args do Prisma.
4. Rota por extenso na leitura. Hoje só alguns logs trazem a rota, fora da grade semântica.
5. Frase com produto, pessoa e valor. O pedido P0 saiu sem o nome do item (`#?`).
