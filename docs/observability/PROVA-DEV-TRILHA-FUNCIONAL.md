# Prova em DEV da trilha funcional

Work item: TAP-209. Registro das rodadas que provam, ponta a ponta, que cada ação vira um documento legível no Kibana:

- API local de DEV (`127.0.0.1:3002`);
- banco local;
- índice `logs-functional.otel-dev`.

Sem dado pessoal: os clientes da prova são fictícios. O nome começa com "Sim " e o telefone com o prefixo `27 90000-`, que marca o fictício. O Brasil não tem faixa reservada para teste.

Como conferir: cada chamada leva um `x-correlation-id` próprio. Depois da indexação, o documento é buscado pelo `app.action.id` e conferido com `validar_trilha.py`, da skill functional-observability, usando o perfil de campos deste projeto (ver a skill `trilha-funcional-cervejaria`). O validador exige:

- exatamente 1 documento por chamada;
- nome `objeto.verbo`;
- empresa preenchida;
- toda recusa com frase "Recusado/Falhou" e tipo do erro;
- nenhuma escrita com frase genérica;
- nenhum segredo (senha, hash, token).

## Rodada 3 — 2026-12-04 (base `a3ebf145` + correções desta entrega)

Escopo: o que esta entrega mudou.

- Telas novas.
- Frases das escritas que saíam genéricas.
- Consultas de atualização automática (polling).
- Abertura de comanda pelo portal.
- Mensagens de erro com acentuação corrigida.

| Item | Resultado |
|---|---|
| Chamadas | 67, das quais 63 devem gerar documento (partes A, B e C; a A parou no ranking, que respondeu 404 porque o PDV não tem ranking de chope, e a B continuou do mesmo estado) |
| Documentos por passo | 1 em todos os passos validados. As 4 consultas repetidas da cozinha (2ª a 5ª, dentro da janela de 10 min) não geram documento, como projetado |
| Problemas no validador | **0** (55 passos das partes A e B + 8 da parte C) |
| Ator | usuário 58 · cliente do portal 3 · anônimo 2 |
| Recusas por tipo | `http_404` 6 · `validacao` 2 · `http_401` 1 · `http_409` 1 |
| Segredos nos documentos | 0 |
| Estado final | 0 caixas abertos, 0 comandas abertas |

O que a rodada mostrou no Kibana:

- **Tela** em todas as rotas exercitadas que eram "unresolved": Início, Cardápio, Torneiras, Trailers, Equipe, Aparência, Configurações do portal, Quadro, Quadro do turno, Pontos de venda, Notificações, Portal PDV, Ranking, Sair.
- **Frases novas**, que antes eram "… · n comando(s) SQL":
  - "Cardápio do turno definido: montado na hora · 4 produto(s)";
  - "Preço de Água alterado para R$ 5,00 (só neste turno)";
  - "Cliente desvinculado da comanda nº 1" / "Cliente vinculado à comanda nº 1";
  - "Quantidade de Água aumentada de 1 para 3 na comanda nº 1" e "reduzida de 3 para 2";
  - "Cliente avisado pelo WhatsApp: pedido nº 1 da comanda nº 1 pronto" e "Aviso ao cliente já estava registrado (…)";
  - "Pedido de conta da comanda nº 2 atendido no balcão (saiu da fila de solicitações)";
  - "Estoque mínimo de Água em branco (sem alerta de estoque baixo)";
  - "Configuração da operação alterada: ligou cozinha";
  - "Cliente abriu a comanda nº 1 pelo portal".
- **Polling:** 5 consultas da fila da cozinha geraram 1 documento, com `app.consulta.automatica = true`, `app.consulta.omitidas` e a frase "Consultou a fila da cozinha · atualização automática da tela (…)". As 3 consultas do ranking que falharam (404) geraram 3 documentos, porque falha sempre registra.
- **Recusas:**
  - "Recusado: Alterou item da comanda · A quantidade não pode ser alterada depois que o pedido foi enviado à cozinha";
  - "Recusado: Trocou o chope de uma torneira · Submódulo de Tap/Chope desativado";
  - "Recusado: Cancelou a solicitação de pagamento · Solicitação pendente não encontrada", que antes saía com acentuação corrompida.

Dados reais: o estoque mínimo e a configuração da operação foram regravados com o **mesmo valor** já existente. A consulta do estoque antes da gravação mostra o valor anterior, também em branco. Nada que não foi criado pela prova mudou.

Não exercitado nesta rodada (coberto por teste unitário):

- troca e retirada de chope com sucesso: a empresa de teste está com o módulo de torneiras desligado;
- SQL acima de 300 comandos numa ação.

## Rodada 2 — 2026-12-03/04: limpeza pela API

Foram 63 ações de limpeza, todas com 1 documento cada:

- cancelamento das comandas fictícias;
- confirmação de cancelamento pela cozinha;
- entrega de pedidos pendentes;
- cancelamento de 2 mesas esquecidas de 01/12, com autorização;
- encerramento administrativo do caixa de 01/12.

## Rodada 1 — 2026-12-03: dia simulado (commit `a3ebf145`)

O dia simulado teve 177 passos com o perfil de um dia real: abertura, portal e balcão, cozinha, exceções, dinheiro e fechamento.

| Item | Resultado |
|---|---|
| Documentos por passo | 1 em todos |
| Ator | usuário 153 · cliente do portal 20 · anônimo 4 |
| Recusas por tipo | `http_404` 6 · `validacao` 5 · `http_400` 4 · `http_401` 2 · `http_403` 2 · `http_409` 2 |
| Problemas no validador (revalidado em 2026-12-04) | 2: o logout saía com frase genérica. **Corrigido** (catálogo `sessao.logout`) e provado na rodada 3 ("Saiu do sistema (sessão encerrada neste aparelho)") |

## Lacunas abertas

- Jobs agendados (renovação da agenda, poller de alerta) não geram documento. Ver [CINCO-PERGUNTAS.md](./CINCO-PERGUNTAS.md#o-que-ainda-falta).
