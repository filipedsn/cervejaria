# Cinco perguntas — inventário da aplicação

Work item: TAP-209. Atualizado em 2026-12-04.

Este documento diz como o Kibana responde às cinco perguntas em cada área do sistema e o que ainda falta.

- A lista rota a rota (ação, tela, emissão, fonte da frase) é gerada pelo portão de cobertura: [INVENTARIO-ROTAS.md](./INVENTARIO-ROTAS.md).
- O significado de cada coluna no Kibana está no [dicionário de dados](./DICIONARIO-TRILHA-FUNCIONAL.md).
- O relato histórico as-is × alvo está em [RELATORIO-AS-IS-ALVO.md](./RELATORIO-AS-IS-ALVO.md).
- A prova em DEV está em [PROVA-DEV-TRILHA-FUNCIONAL.md](./PROVA-DEV-TRILHA-FUNCIONAL.md).

## Contrato: uma ação = um documento

Toda requisição de negócio gera **um** documento no índice `logs-functional.otel-*` (data view "Trilha funcional"), com a chave `app.action.id` = correlation id.

| # | Pergunta | Campo no Kibana | Como responde hoje |
|---|---|---|---|
| 1 | Qual tela | `ui.screen` (Tela) | Nome de negócio em 100% das rotas (Comanda, Adicionar itens, Caixa, Portal PDV, Ranking…). O portão reprova rota sem tela. |
| 2 | Quem | `actor.type`, `user.name`, `user.email`, `empresa.name`, `app.cliente.nome`, `app.cliente.telefone` | Funcionário: nome e e-mail de login. Cliente do portal: ator `cliente-pdv` e, na comanda, nome e telefone do cliente (visíveis por decisão de produto de 2026-12-03). Sem sessão: `anonymous`; no login, quem entrou vira o autor. |
| 3 | SQL | `app.sql.text` e `body.structured.app.database` | Cada comando do Postgres com os valores, na ordem, no sucesso e no erro, com tempo e linhas. Acima de 300 comandos, os excedentes continuam contados por texto (`app.database.sem_detalhe`). |
| 4 | Rota | `http.route`, `http.request.method` | Rota-modelo por extenso, por exemplo `POST /api/operacao/comandas/:id/pedidos`. |
| 5 | Fato | `app.summary` (O que aconteceu), `app.action.name` (Ação) | Frase de negócio com número visível, produto, quantidade e valor. Em toda escrita a frase vem do catálogo ou de um fato da regra; o portão reprova escrita sem fonte de frase. |

Exemplos reais de fato:

- "Caixa aberto — troco R$ 100,00"
- "Pedido nº 140 feito pelo portal na comanda nº 32 — 2 item(ns)"
- "Cancelado 1× Água da comanda nº 4"
- "Pagamento recebido (PIX R$ 31,00)"
- "Tap 3: Pilsen → IPA" e "Tap 1: vazio → Pilsen"
- "Quantidade de Água aumentada de 1 para 3 na comanda nº 4"
- "Entrada de 12 no estoque de Água (saldo: 538)"
- "Comanda nº 2 aberta — mesa 5"
- "Recusado: Fechou comanda · Esta comanda já foi fechada"

## Cobertura por área

Contagem do portão em 2026-12-04: **278 rotas registradas** (249 rotas distintas), **245 na trilha**, **4 fora de propósito** (técnicas), **0** sem nome, tradução, tela, emissão ou fonte de frase.

| Área | Telas | Sucesso | Exceções típicas (toda recusa sai com motivo e tipo do erro) |
|---|---|---|---|
| Acesso | Login, Esqueci a senha, Nova senha, Sair, Início | Login com nome e papel; pedido de redefinição; senha redefinida; logout | Senha errada, conta inativa, limite de tentativas, link inválido ou expirado |
| Caixa (PDV) | Caixa, Venda avulsa | Abrir, fechar, sangria/suprimento, corrigir movimento, encerramento administrativo, trocar e retirar chope da tap, cardápio e preço do turno | Valor inválido, caixa já aberto ou fechado, comanda aberta no fechamento, sem permissão |
| Comanda (PDV) | Comandas, Nova comanda, Comanda, Adicionar itens, Pagamento | Abrir, lançar itens, alterar quantidade, cancelar item (imediato, pendente, entregue), desconto, vincular cliente, avisar cliente, pagar, fechar grupo, cancelar comanda, atender pedido de conta | Caixa fechado, comanda fechada, pagamento acima do saldo, desconto maior que o subtotal, item em cancelamento, pedido já enviado à estação, sem permissão |
| Cozinha e bar | Cozinha, Bar | Avançar pedido, solicitar e confirmar cancelamento (item e pedido), confirmar no balcão | Status desatualizado (409), pedido já entregue |
| Estoque | Estoque | Entrada, saída, ajuste, estoque mínimo | Quantidade inválida, produto sem controle de estoque |
| Cardápio | Cardápio | Produto, categoria, opcional, combo, cardápio salvo | Validação, nome duplicado |
| Contas pendentes | Contas pendentes | Recebimento parcial e total | Valor acima do saldo |
| Agenda | Agenda | Criar, ativar, interromper, retomar, arquivar, gerar ocorrências | Conflito de horário, agenda arquivada |
| Configurações | Configurações, Configurações da operação, Configurações do portal, Aparência, Equipe, Torneiras, Trailers, Pontos de venda | Cada alteração com o que mudou ("ligou cozinha · desligou bar · 20 mesa(s)") | Validação, sem permissão (só o dono) |
| Modo evento | Eventos, Comanda do evento, Pagamento do evento, Caixa do evento, Pedidos do portal | Mesmo contrato do PDV, mais iniciar, fechar, reabrir e cancelar evento | Evento fechado, caixa do evento fechado |
| Portal do cliente | Portal PDV, Cardápio do portal, Pedir a conta, Portal do evento | Identificar-se, abrir comanda, pedir, pedir a conta, cancelar pedido | Telefone inválido, pedido sem sessão, limite de taxa (429), item indisponível |
| Ranking, quadro e relatórios | Ranking, Quadro, Quadro do turno, Relatórios | Leituras com nome e tela | Sem permissão |
| Admin | Admin | Provisionar e alterar empresa, configuração global | Validação |

### Consultas de atualização automática

Doze leituras são repetidas pela própria tela a cada poucos segundos: fila da cozinha, ranking na TV, pedidos do portal no modo evento e a comanda/cardápio/pedidos do portal do cliente. Elas geram **um documento por pessoa + empresa + rota a cada 10 minutos**, com:

- `app.consulta.automatica = true`;
- `app.consulta.omitidas` = quantas consultas iguais aconteceram desde o registro anterior;
- frase "<ação> · atualização automática da tela (…)".

Consulta que falha sempre gera documento. Assim o suporte vê quem estava com a tela aberta sem inundar o índice.

### Fora da trilha, de propósito

| Rota | Motivo |
|---|---|
| `GET /api/health`, `GET /api/ready` | Verificação de saúde e prontidão (monitoramento e deploy), sem ação de pessoa |
| `POST /api/audit/events` | Lote de eventos de tela; cada evento vira registro próprio no índice de auditoria |
| `POST /api/observability/kibana-alert` | Webhook do alerta do Kibana (integração técnica) |

## Fluxos de exceção: como aparecem

| Situação | Resultado (`app.action.result`) | Frase | Tipo do erro (`app.erro.tipo`) |
|---|---|---|---|
| Dado inválido (schema) | `rejected` | "Recusado: <ação> · <mensagem da tela>" | `validacao` |
| Regra de negócio devolvida pela rota | `rejected` | "Recusado: <ação> · <campo error da resposta>" | `http_409`, `http_403`, `http_404`… |
| Regra de negócio lançada como exceção | `rejected` | idem | classe ou código do erro |
| Banco (duplicado, FK) | `rejected` ou `error` | idem | código do banco (`P2002`…) |
| Falha inesperada | `error` | "Falhou: <ação> · <mensagem segura>" | classe do erro |
| Login recusado | `rejected` | "Login recusado para <e-mail>: <motivo>" | motivo próprio |

O detalhe técnico (stack, SQL que falhou) fica no log técnico e no trace, ligados pelo `app.action.id`.

## Fluxos de várias etapas

Cada etapa grava a entidade comum (`app.entity.comanda`, `app.entity.pedido`, `app.entity.caixa_sessao`), e um filtro por ela mostra o fluxo inteiro:

- cancelamento com confirmação da cozinha ou do bar ("aguardando confirmação da cozinha" → "Cozinha confirmou o cancelamento…");
- pedido do portal aceito ou recusado pela equipe;
- turno de caixa: abertura → vendas → movimentos → fechamento (ou encerramento administrativo).

## O que ainda falta

| Lacuna | Situação |
|---|---|
| Jobs agendados (renovação da agenda a cada 6 h, poller de alerta do Kibana) | Não geram documento: não há escopo de ação fora de requisição HTTP. Proposto como tarefa à parte ("Trilha funcional para jobs"). |
| Leituras comuns (GET) | Saem com a frase genérica "<ação> · <tela> · <status> · n comando(s) SQL", aceita para leitura. |
| Dados pessoais no histórico do git | Os documentos foram saneados em 2026-12-04, mas versões antigas continuam no histórico do repositório. |
