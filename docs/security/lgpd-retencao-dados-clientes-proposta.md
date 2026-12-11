# LGPD: proposta de retenção dos dados de clientes (TAP-227)

> **Status: PROPOSTA. Aguarda decisão do usuário.** Nada daqui está implementado. Os prazos são sugestões para discussão. Os prazos fiscais e contábeis precisam ser confirmados com o contador antes de virarem regra.

## O que já existe (TAP-227)

- **Anonimizar cliente:** ação manual do dono na tela do cliente, rota `POST /api/clientes/:id/anonimizar`.
  - **Apaga:** nome (vira "Cliente anonimizado"), telefone, e-mail, nascimento, observações e consentimento de marketing. O cadastro também sai da lista de clientes.
  - **Mantém:** comandas, itens, pagamentos e contas recebidas.
  - **Limpa também:**
    - o identificador das comandas "por nome";
    - o nome, o telefone e o e-mail copiados no registro de transações (`TransacaoLog`) dessas comandas.
  - **Recusa** quando há comanda aberta ou conta pendente.
- **Ranking da TV:** não leva mais o telefone.
- **Ainda guardam dado pessoal:**
  - o cadastro de clientes não anonimizados;
  - o texto livre (observação de pedido, motivo de recusa);
  - a trilha funcional no Elastic;
  - os backups.

## Onde o dado pessoal do cliente fica hoje

| Lugar | O que tem | Prazo hoje |
|---|---|---|
| Cadastro (`Cliente`) | nome, telefone, e-mail, nascimento, observações, opt-in | indefinido |
| Comanda (`identificador`) | nome do cliente nas comandas "por nome" | indefinido |
| Registro de transações (`TransacaoLog.metadata`) | nome, telefone e e-mail copiados no fechamento e no cancelamento, e no snapshot da comanda | indefinido |
| Texto livre (observação de pedido, motivo de recusa) | o que a pessoa digitar | indefinido |
| Trilha funcional (Elastic, `logs-functional.otel-*`) | nome e telefone do cliente da comanda (`app.cliente.*`), parâmetros SQL | 7 dias em DEV e 30 dias em PRD |
| Backups do Postgres | cópia de tudo acima | 30 dumps locais; prazo da cópia off-site a confirmar |

## Proposta de prazos (sugestão)

| Dado | Prazo sugerido | Como |
|---|---|---|
| Cliente **sem nenhuma venda** | apagar após **12 meses** sem visita | exclusão normal (já permitida) |
| Cliente **com vendas** | anonimizar após **24 meses** sem visita (última comanda fechada) | rotina mensal que chama a mesma anonimização; pula quem tem conta pendente |
| Consentimento de marketing | desligar após **24 meses** sem visita, ou na hora em que a pessoa pedir | parte da mesma rotina |
| Vendas (comandas, itens, pagamentos, caixa) | **5 anos** (prazo fiscal comum; **confirmar com o contador**) | sem dado pessoal depois da anonimização; apagar ou arquivar depois do prazo |
| Contas a receber em aberto | até receber ou até a prescrição da dívida | a anonimização fica bloqueada enquanto houver saldo |
| Trilha funcional (Elastic PRD) | manter **30 dias** | já vigente; avaliar mascarar o telefone (`app.cliente.telefone`) |
| Backups | **30 dias** no local e no off-site | a anonimização não chega aos backups; eles saem pelo prazo |

## Pontos para o usuário decidir

1. **Prazos:** os prazos acima (12 e 24 meses sem visita; 5 anos para vendas) e quem confirma o prazo fiscal.
2. **Rotina automática ou só manual:** a rotina automática é um job novo. Pela lacuna conhecida da trilha (jobs ainda não emitem documento funcional), ela precisa de um escopo próprio com ator `system` e uma frase do tipo "Rotina anonimizou N clientes".
3. **Restore de backup:** um restore de um dump anterior à anonimização traz o cliente de volta. Há duas saídas:
   - guardar uma lista permanente, sem dado pessoal, com o id do cliente e a data da anonimização, e reaplicar a anonimização depois de todo restore (precisa de migration);
   - aceitar o risco enquanto o backup durar 30 dias.
4. **Telefone na trilha funcional:** manter, mascarar (só os 2 últimos dígitos) ou tirar `app.cliente.telefone`. Hoje ele fica visível por decisão de produto (TAP-209).
5. **Nome completo em telas públicas:** a TV do ranking mostra o nome completo do cliente. Uma alternativa é o primeiro nome com a inicial do sobrenome.
6. **Texto livre:** se a anonimização também deve apagar as observações dos pedidos do cliente. Hoje elas ficam.
7. **Pedido do titular:** o canal para a pessoa pedir acesso ou exclusão (e-mail da empresa, balcão) e o prazo de resposta.
