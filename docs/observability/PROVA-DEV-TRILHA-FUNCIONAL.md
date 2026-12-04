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

## Rodada 4 — 2026-12-04: caminhos de sucesso com dado real (base `884eabf5` + correções de frase)

Escopo: o que a rodada 3 só cobriu por recusa ou por teste unitário. Com a autonomia que o usuário deu para o DEV, esta rodada **mudou dados e configurações de verdade**.

- Torneiras ligadas na empresa, chope cadastrado, torneiras criadas, troca e retirada de chope com sucesso.
- Uma ação real com mais de 300 comandos SQL.
- Estoque mínimo e configuração da operação com valores novos.

| Item | Resultado |
|---|---|
| Chamadas | 54 no roteiro, todas com documento esperado. Mais 2 alterações de configuração feitas numa primeira tentativa interrompida; os documentos delas foram conferidos à parte ("ligou torneiras" e "ligou aviso feito na tela da cozinha · 15 mesa(s)") |
| Documentos por passo | 1 em todos |
| Problemas no validador | **0** |
| Ator | usuário 54 |
| Recusas por tipo | `http_409` 4 · `http_400` 2 |
| Segredos nos documentos | 0 |
| Estado final | 0 caixas abertos, 0 comandas abertas |

O que a rodada mostrou no Kibana:

- **Torneiras:**
  - "Torneira 3 cadastrada com Sim Chope IPA";
  - "Tap 1: Sim Chope Pilsen → Sim Chope IPA";
  - "Chope retirado da tap 2 (tap vazia)";
  - "Tap 1: vazio → Sim Chope Pilsen";
  - recusas "Já existe um Tap 1 neste PDV", "Chope inválido para esta empresa" (Água numa torneira) e "A gestão de Trailer não está disponível para o PDV canônico".
- **Mais de 300 SQL:** um pedido de 60 linhas gerou **549 comandos**. Os 300 primeiros têm parâmetros e horário; os outros **249** aparecem em `app.database.sem_detalhe` e continuam contados por texto na lista de comandos.
- **Estoque:**
  - "Estoque mínimo de Água definido em 10" e "… de Refrigerante definido em 6";
  - "Entrada de 12 no estoque de Água (saldo: 538)";
  - "Saída de 1 do estoque de Coco (consumo interno) (saldo: 94)", que passa a sair como "(consumo interno; saldo: 94)";
  - "Estoque de Coco ajustado para 40".
- **Configuração da operação:** "Configuração da operação alterada: 20 mesa(s)", além das duas da primeira tentativa.
- **Caixa e comanda:**
  - "Caixa aberto — troco R$ 80,50";
  - "Comanda nº 2 aberta — mesa 5";
  - "Comanda fechada — R$ 520,00 (PIX R$ 520,00)";
  - "Caixa fechado — divergência R$ 0,00".

Defeitos de frase achados nesta rodada e corrigidos antes da parte B:

| Antes | Depois | Causa |
|---|---|---|
| "Tap 2: Sim Chope IPA → Sim Chope Pilsen", numa tap que tinha acabado de ser esvaziada | "Tap 1: vazio → Sim Chope Pilsen" | Sem chope montado, o "anterior" caía no chope do cadastro da torneira. Agora, se a torneira já foi esvaziada no turno ou evento, o anterior é "vazio". A mesma frase volta na resposta da API (turno com trailer) |
| "Caixa aberto — troco R$ 100.00" | "R$ 80,50" | Valores com ponto em todas as frases de transação. Agora saem com vírgula |
| "Comanda aberta — Avulsa" | "Comanda nº 2 aberta — mesa 5" | Faltavam o número e a identificação da comanda aberta no balcão |
| "Estoque entrada de Água" | "Entrada de 12 no estoque de Água (saldo: 538)" | Faltavam a quantidade e o saldo |
| "Torneira cadastrada" | "Torneira 3 cadastrada com Sim Chope IPA" | Faltavam o número da torneira e o chope |

Dados reais alterados no DEV (de propósito):

- Configuração: torneiras ligadas; aviso de pedido pronto feito na tela da cozinha; 20 mesas.
- Estoque:
  - entrada de 50 unidades em 12 produtos sem preparo e de mais 12 de Água;
  - saída de 1 Coco e ajuste do Coco para 40;
  - mínimo de 10 para Água e de 6 para Refrigerante.
- Cadastro:
  - chopes "Sim Chope Pilsen" e "Sim Chope IPA";
  - torneiras 1 a 3.
  - "Sim Pilsen" e "Sim IPA" foram criados pela rota antiga, sem ponto de venda, e depois **desativados**.
- Movimento: dois turnos de caixa abertos e fechados; comanda nº 1 com o pedido grande, paga (R$ 520,00); comanda nº 2 da mesa 5, cancelada vazia.

Observação: a rota antiga `POST /api/produtos` ainda cria produto sem ponto de venda no modo de PDV único. O app usa `POST /api/operacao/produtos`, que grava o ponto de venda. O produto criado pela rota antiga não serve para torneira.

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

Dados reais: o estoque mínimo e a configuração da operação foram regravados com o **mesmo valor** já existente; a rodada 4 os alterou de verdade. A consulta do estoque antes da gravação mostra o valor anterior, também em branco. Nada que não foi criado pela prova mudou.

Não exercitado nesta rodada (provado depois, na rodada 4):

- troca e retirada de chope com sucesso: a empresa de teste estava com o módulo de torneiras desligado;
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
