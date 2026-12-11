# ADR TAP-215 — PDV único é o único modelo operacional

Status: proposto em 2026-12-06, aguarda aprovação do usuário
Itens ligados: TAP-216 a TAP-221 (fase F1 do plano de evolução)

## Contexto

O Quiver Tap nasceu com dois modelos de operação: o modelo por **evento** (trailer, evento, caixa de evento, comanda de evento, portal `/t/`) e o **PDV único** (ponto de venda, caixa por ponto, comanda de caixa, portal `/p/`). A migração para o PDV único terminou em 2026-10-18 e, desde então, `PDV_CANONICAL_ALL=1` está ligado em DEV e PRD. A trava `registerLegacyWriteGuard` recusa as escritas antigas.

O código do modelo por evento continua no repositório: rotas, telas, cerca de 12 desvios por flag de ambiente e suítes de teste. Ele aumenta o custo de cada mudança e esconde riscos. Os três principais:

- as permissões liberam tudo se a flag faltar;
- quando o contexto da operação falha, o app cai na tela antiga;
- uma leitura grava no banco.

## Evidência (2026-12-06)

| Pergunta | Resposta | Fonte |
|---|---|---|
| Alguém chama as rotas antigas de escrita? | Não. Zero chamadas em 45 dias a `/api/eventos`, `/api/comandas`, `/api/pagamentos`, `/api/vendas-avulsas`, `/api/pedidos`, caixa de evento e `/api/relatorios` | Auditoria de PRD, só leitura, desde 2026-10-25 |
| Alguém abre as telas antigas? | `/eventos` teve 6 visitas, a última em 14/11 (provável queda do contexto, ver TAP-217). `/dashboard`, o resumo executivo e os rankings antigos não tiveram nenhuma | Auditoria de PRD |
| O histórico foi migrado? | 531 de 533 comandas de evento estão no modelo PDV e os 89 pagamentos estão ligados ao caixa novo. As 2 restantes são de uma empresa de teste inativa | Banco DEV, cópia do PRD com dados até 2026-12-04 |
| Há evento ou caixa de evento aberto? | Nenhum | Banco DEV |

## Decisão

1. O **PDV único é o único modelo operacional**. Não há volta para o modelo por evento e nenhuma funcionalidade nova o considera.
2. O código do modelo por evento sai em etapas, cada uma com PR próprio e plano de volta: TAP-216 → TAP-217 → TAP-218 → TAP-219 → TAP-220 → TAP-221.
3. **Nenhum dado financeiro é apagado.** Eventos, caixas de evento, comandas e pagamentos antigos ficam no banco como histórico. Sai só o que é configuração morta, ferramenta da migração ou lixo de teste.

## Classificação

| Grupo | O que é | Destino |
|---|---|---|
| **VIVO** | Histórico do cliente e dashboard da cervejaria, que leem dados antigos e novos juntos. A recusa de desativar empresa com caixa de evento aberto. Bibliotecas compartilhadas: fechar comanda, numeração, cardápio. Redirecionamento dos QR antigos `/c/:slug/t/:id` | Fica |
| **HISTÓRICO** | Leituras de eventos, comandas, caixa e pedidos antigos. `/dashboard` antigo, resumo executivo com CSV, rankings por série e período, TV antiga. Nenhuma visita em 45 dias | TAP-218 confere os números e redireciona para as telas canônicas. As tabelas ficam |
| **MORTO** | Escritas antigas, módulos de pagamentos e vendas avulsas, os ~12 desvios por `PDV_CANONICAL_*` e afins, portal de evento `/t/` e a sala de socket dele, mutações de trailer, 7 telas e mais de 20 componentes do front, `backend/qa` e `e2e/legacy` | Sai: front no TAP-219, backend no TAP-220 |
| **LIXO NO BANCO** | Tabelas da migração PDV (`PdvMigration*`, cerca de 30 MB, com dados pessoais em `sourcePayload`), mapas de transformação de categoria e produto, tabelas vazias sem uso, empresa de teste inativa | TAP-221, com exportação antes e autorização para PRD |

## Ordem de publicação

| Etapa | Pode ir para PRD quando |
|---|---|
| TAP-216 permissões | Depois do teste em DEV |
| TAP-217 falhas que caem no legado | Depois do teste em DEV |
| TAP-218 conciliação e redirecionamento | Conciliação sem diferença e redirecionamento aprovado |
| TAP-219 front antigo | Depois de TAP-217 e TAP-218 em PRD |
| TAP-220 backend antigo | TAP-219 em PRD, uma semana com zero chamadas antigas na auditoria e o rollback ensaiado (TAP-210) |
| TAP-221 banco | TAP-220 em PRD, exportação das tabelas feita e autorização explícita para cada passo em PRD |

## Consequências

- Menos código no caminho da requisição e permissões que negam por padrão.
- O rollback de TAP-220 depende de republicar o SHA anterior pela esteira. Por isso o ensaio do TAP-210 vem antes.
- As telas históricas passam a ser as canônicas. O dono não perde informação desde que a conciliação do TAP-218 feche sem diferença.
