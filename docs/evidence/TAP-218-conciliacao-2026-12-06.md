# TAP-218 — Conciliação do histórico do modelo por evento (2026-12-06)

Item: TAP-218, fase F1 do [ADR TAP-215](../architecture/TAP-215-adr-pdv-unico.md) (branch `docs/tap-215-adr-pdv-unico`).
Base: banco DEV (`cervejaria_dev`, cópia do PRD com dados até 2026-12-04). Nada foi gravado: o script abre uma sessão somente leitura e confere isso no fim.
Empresas aparecem só pelo id. Não há nome, telefone nem e-mail neste relatório.

## Resultado

O quadro antigo, os resumos executivos e os rankings antigos **batem com as telas canônicas** em todas as empresas ativas e em todos os meses. As diferenças encontradas têm causa conhecida: uma empresa de teste inativa e vendas novas do caixa, que só a tela canônica soma. Nenhuma diferença real.

## Como foi feito

- Script `backend/scripts/conciliar-historico-legado.ts` (funções puras e testes em `conciliar-historico-legado-lib*.ts`). Ele recusa qualquer banco que não seja o Postgres DEV local (`127.0.0.1`/`localhost`, porta 5434, banco `cervejaria_dev`) e qualquer variável `PROD_*`.
- **Telas antigas:** o script chama as mesmas funções das rotas antigas. São elas `buildCervejariaDashboard` (`GET /api/cervejaria/dashboard`, tela `/dashboard`) e `buildEventoResumoExecutivo` (`GET /api/eventos/:id/resumo-executivo`, tela `/eventos/:id/resumo`). Para os rankings, usa as consultas de `routes/ranking.ts` (série, evento e período).
- **Tela canônica:** `buildOperacaoDashboard` (`GET /api/operacao/dashboard`, tela `/operacao/dashboard`) e as consultas do ranking por PDV (agenda e ocorrência).
- Comparação por empresa e por mês, com `TZ=America/Sao_Paulo`. Cada mês compara:
  - o total vendido;
  - o número de vendas fechadas: a tela antiga conta as avulsas dentro de "Comandas atendidas", e a canônica separa em "Comandas atendidas" e "Vendas avulsas", por isso a comparação usa a soma das duas;
  - o recebido por forma de pagamento.
- Rankings: a comparação é a litragem de chope **de cada cliente**, pelo id. Não basta o total.
- Para rodar de novo, na pasta `backend`:

  ```bash
  NODE_ENV=development TZ=America/Sao_Paulo node --env-file=.env.development \
    --import ../scripts/node24-tsx-host.mjs --import tsx \
    scripts/conciliar-historico-legado.ts --saida <arquivo.md>
  ```

## Diferenças e causa

| Onde | Diferença | Causa | Real? |
|---|---|---|---|
| Empresa `cmr9yfsdd0001hvtku98n4cjd`, set/2026 (quadro) e jul+set/2026 (resumos) | A antiga mostra R$ 20,00 em 2 comandas, R$ 10,00 cada, pagas em PIX. A canônica mostra zero | É a empresa de teste **inativa**. As 2 comandas são as únicas sem mapeamento para o PDV (seção 3). A empresa não tem configuração de PDV, e a tela canônica responde 409 (`CANONICAL_PDV_CONFIGURATION_MISSING`). Os resumos contam pelo dia do evento (julho e setembro). O quadro conta pelo fechamento, e as duas fecharam em setembro | Não |
| Empresa `cmr9yis3c0000hvu00q9fe7y1`, out/2026 (resumos × canônica) | Resumos somam R$ 3.523,00 em 73 vendas. A canônica soma R$ 6.358,00 em 138 | Os resumos só somam os eventos (até 14/10). A canônica soma também o caixa novo, que começou em 23/10: 65 comandas e R$ 2.835,00, sendo R$ 1.465,00 no crédito, R$ 353,00 no débito e R$ 1.017,00 no PIX. Conferido por SQL: a diferença é exatamente o caixa. O quadro antigo, que também soma os dois modelos, bate com a canônica nesse mês | Não |
| Rankings por série, escopo geral e out/2026 | A canônica tem mais participantes e mais mL | O ranking da agenda canônica soma as vendas novas (origem CAIXA) da mesma agenda depois da migração. Refeito só com as comandas migradas (origem EVENTO), **bate cliente a cliente** em todos os escopos | Não |
| Ranking dos 2 eventos da empresa inativa | A antiga mostra 300 mL. A canônica não tem a ocorrência | São as 2 comandas sem mapeamento, da empresa de teste inativa | Não |

Jul, ago e set/2026 batem exatamente nas três visões. Nos rankings mensais desses meses, os participantes e os mL batem cliente a cliente. Os 26 eventos mapeados têm ranking igual ao da ocorrência canônica.

## Comandas antigas sem mapeamento

Das 533 comandas do modelo por evento, 531 estão no modelo PDV. A migração manteve o mesmo id e preencheu o `pontoVendaId`, com mapa em `PdvMigrationMap`. O `PdvMigrationMap` saiu do banco no TAP-221; desde então o script reconhece a comanda migrada pelo `pontoVendaId` e a agenda/ocorrência pelo mesmo id do evento. As 2 restantes valem R$ 10,00 cada e pertencem à empresa de teste inativa `cmr9yfsdd0001hvtku98n4cjd`. Os eventos são de julho e setembro, e as duas fecharam em setembro. Elas ficam fora da tela canônica por serem de uma empresa inativa sem configuração de PDV. A limpeza dessa empresa é do TAP-221.

## Redirecionamento: antiga → canônica

A migração manteve os ids: a série virou a agenda com o mesmo id e cada evento virou a ocorrência com o mesmo id. O mapa fica em `frontend/src/lib/historico-redirects.ts`. As páginas antigas continuam no código, e só o `Route` passou a redirecionar.

| Tela antiga | Redireciona? | Tela canônica | O dono perde? |
|---|---|---|---|
| `/dashboard` (Quadro antigo) | **Sim** | `/operacao/dashboard`, com o mês ou período (`modo`, `ano`, `mes`, `de`, `ate`) | **Sim, indicadores secundários.** Os números financeiros batem: vendido, vendas, ticket médio, recebido por forma e a receber. A canônica não tem: **chope vendido em litros** no período, a tabela **"Eventos encerrados no mês"** (receita/h e chope/h por evento), o **"Comparativo por agenda"** e os filtros por tipo (agendado/avulso/caixa) e por trailer. "Comandas atendidas" passa a vir sem as avulsas, que aparecem em "Vendas avulsas" |
| `/relatorios` (já ia para `/dashboard`) | Sim | `/operacao/dashboard` | Não |
| `/ranking/serie/:serieId` e `/ranking/tv/serie/:serieId` | **Sim** | `/operacao/ranking/tv?agendaId=<serieId>&escopo=geral\|mensal` | **Sim, só o ranking mensal de meses passados.** A canônica tem o geral e o mês atual; a antiga deixava escolher jul–out/2026. O geral canônico inclui as vendas novas da agenda |
| `/ranking/tv/:eventoId` (TV antiga) | **Sim** | `/operacao/ranking/tv?ocorrenciaId=<eventoId>&escopo=dia` | Não. Os 26 eventos mapeados batem. O modo demonstração (`?demo=N`) continua na tela antiga |
| `/eventos/:eventoId/resumo` (resumo executivo com CSV) | **Não** | — | **Lacuna.** A canônica não tem resumo por evento ou ocorrência nem exportação CSV. Faltam o fluxo de 15 min, o chope por 15 min, o tempo de comanda aberta, os clientes únicos, os top clientes e o top chope do evento, além do CSV. Os totais do evento estão no quadro canônico do mês, e eles batem |
| `/ranking/periodo/:eventoId` e `/ranking/tv/periodo/:eventoId` | **Não** | — | **Lacuna.** A antiga junta todos os eventos do trailer (séries e avulsos). A canônica só tem ranking por turno, ocorrência ou agenda. No trailer da empresa ativa, a antiga mostra 156 participantes e 665.900 mL no geral |

O link "Quadro" do menu antigo (`/dashboard`, em `NAV_ITEMS`) saiu. O menu canônico já tem "Quadro" → `/operacao/dashboard`.

### Decisões de produto pendentes

1. **Chope em litros, por evento e por agenda, no quadro.** O dono perde esses números ao abrir `/dashboard`. As telas tiveram zero visitas em 45 dias, e o quadro canônico, que não os tem, é o usado no dia a dia desde outubro. Se o dono precisar deles, é um item novo para a tela canônica.
2. **Resumo executivo por evento e CSV.** Não foi redirecionado. O TAP-219 só pode remover a tela se o dono aceitar perder a visão por evento e o CSV, ou depois que a tela canônica ganhar um resumo por ocorrência.
3. **Ranking do trailer inteiro (período).** Não foi redirecionado. A decisão segue o mesmo raciocínio do item 2.
4. **Ranking mensal de meses passados.** Foi redirecionado. O dono passa a ver só o mês atual e o geral.

## Prova no DEV

Foi usada uma API temporária na :3012 e o Vite desta branch na :5212. A sessão era de um dono sintético da empresa `cmr9yis3c0000hvu00q9fe7y1`, apagado no fim.

| Aberto | Foi para | Números da tela canônica |
|---|---|---|
| `/dashboard?modo=mes&ano=2026&mes=8&tipo=agendado` | `/operacao/dashboard?modo=mes&ano=2026&mes=8` | R$ 8.304,00 vendido em 157 vendas (147 comandas + 10 avulsas) e R$ 8.304,00 recebido; igual ao quadro antigo |
| `/ranking/serie/cmrcutj2u004zhv2whtx7cuck?escopo=geral` | `/operacao/ranking/tv?agendaId=…&escopo=geral&pontoVendaId=…` | 108 participantes e 521.500 mL, iguais à linha "geral" da canônica na seção 2 |
| `/ranking/tv/serie/cmrcutj2u004zhv2whtx7cuck?escopo=mensal&mes=2026-08` | `/operacao/ranking/tv?agendaId=…&escopo=mensal&…&mes=2026-12` | O mês passado não está disponível, e a TV mostra o mês atual (a perda listada acima) |
| `/ranking/tv/cmrffe2kb0001hvrkfb6ebf46` | `/operacao/ranking/tv?ocorrenciaId=…&escopo=dia&dia=2026-07-10&agendaId=…` | 37 participantes e 47.600 mL |
| `/eventos/cmrffe2kb0001hvrkfb6ebf46/resumo` | Ficou na tela antiga | R$ 1.830,00 em 40 vendas |
| `/ranking/periodo/cmrffe2kb0001hvrkfb6ebf46?escopo=geral` | Ficou na tela antiga | 156 participantes e 665.900 mL |
| `/relatorios` | `/operacao/dashboard` | — |

No quadro canônico, o menu tem 0 links para `/dashboard` e 1 para `/operacao/dashboard`.

## Plano de volta

Reverter o PR. As rotas voltam a abrir as páginas antigas, que não saíram do código, e o link do menu volta.

---

# Anexo — saída do script (2026-12-06)

## 1. Quadro por empresa e mês

Antiga = `GET /api/cervejaria/dashboard` (`buildCervejariaDashboard`, tela `/dashboard`). 
Resumos = soma de `GET /api/eventos/:id/resumo-executivo` (`buildEventoResumoExecutivo`) dos eventos encerrados com data no mês. 
Canônica = `GET /api/operacao/dashboard` (`buildOperacaoDashboard`, tela `/operacao/dashboard`). 
"Comandas" = vendas fechadas (comandas + vendas avulsas). "Recebido" = pagamentos por forma.

### Empresa `cmr9yfsdd0001hvtku98n4cjd` (inativa)

| Mês | Vendido antiga | Vendido canônica | Comandas antiga | Comandas canônica | Vendido resumos | Comandas resumos | Quadro bate? | Resumos batem? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| 2026-07 | R$ 0,00 | indisponível (CANONICAL_PDV_CONFIGURATION_MISSING) | 0 | 0 | R$ 10,00 | 1 | sim | **não** |
| 2026-09 | R$ 20,00 | indisponível (CANONICAL_PDV_CONFIGURATION_MISSING) | 2 | 0 | R$ 10,00 | 1 | **não** | **não** |

### Empresa `cmr9yis3c0000hvu00q9fe7y1` (ativa)

| Mês | Vendido antiga | Vendido canônica | Comandas antiga | Comandas canônica | Vendido resumos | Comandas resumos | Quadro bate? | Resumos batem? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| 2026-07 | R$ 10194,00 | R$ 10194,00 | 208 | 208 | R$ 10194,00 | 208 | sim | sim |
| 2026-08 | R$ 8304,00 | R$ 8304,00 | 157 | 157 | R$ 8304,00 | 157 | sim | sim |
| 2026-09 | R$ 4351,00 | R$ 4351,00 | 81 | 81 | R$ 4351,00 | 81 | sim | sim |
| 2026-10 | R$ 6358,00 | R$ 6358,00 | 138 | 138 | R$ 3523,00 | 73 | sim | **não** |
| 2026-11 | R$ 4974,00 | R$ 4974,00 | 100 | 100 | — | — | sim | — |
| 2026-12 | R$ 60,00 | R$ 60,00 | 4 | 4 | — | — | sim | — |

### Empresa `cmsry9xrn0000hvlgopjxy0oo` (ativa)

| Mês | Vendido antiga | Vendido canônica | Comandas antiga | Comandas canônica | Vendido resumos | Comandas resumos | Quadro bate? | Resumos batem? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| 2026-08 | R$ 3243,00 | R$ 3243,00 | 41 | 41 | — | — | sim | — |
| 2026-09 | R$ 22055,00 | R$ 22055,00 | 275 | 275 | — | — | sim | — |
| 2026-10 | R$ 64226,00 | R$ 64226,00 | 947 | 947 | — | — | sim | — |
| 2026-11 | R$ 62992,00 | R$ 62992,00 | 948 | 948 | — | — | sim | — |
| 2026-12 | R$ 4477,90 | R$ 4477,90 | 48 | 48 | — | — | sim | — |

### Empresa `cmvu01eyj008sl601xunj3t1u` (ativa)

| Mês | Vendido antiga | Vendido canônica | Comandas antiga | Comandas canônica | Vendido resumos | Comandas resumos | Quadro bate? | Resumos batem? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| 2026-11 | R$ 29118,00 | R$ 29118,00 | 639 | 639 | — | — | sim | — |
| 2026-12 | R$ 661,50 | R$ 661,50 | 13 | 13 | — | — | sim | — |

Meses com movimento comparados: 15.

### Diferenças no quadro (antiga × canônica)

- `cmr9yfsdd0001hvtku98n4cjd` 2026-09: vendido: antiga R$ 20,00 · canônica R$ 0,00; comandas: antiga 2 · canônica 0; recebido.PIX: antiga R$ 20,00 · canônica R$ 0,00

### Diferenças nos resumos executivos (soma do mês × canônica)

- `cmr9yfsdd0001hvtku98n4cjd` 2026-07: vendido: antiga R$ 10,00 · canônica R$ 0,00; comandas: antiga 1 · canônica 0; recebido.PIX: antiga R$ 10,00 · canônica R$ 0,00
- `cmr9yfsdd0001hvtku98n4cjd` 2026-09: vendido: antiga R$ 10,00 · canônica R$ 0,00; comandas: antiga 1 · canônica 0; recebido.PIX: antiga R$ 10,00 · canônica R$ 0,00
- `cmr9yis3c0000hvu00q9fe7y1` 2026-10: vendido: antiga R$ 3523,00 · canônica R$ 6358,00; comandas: antiga 73 · canônica 138; recebido.CARTAO_CREDITO: antiga R$ 1940,00 · canônica R$ 3405,00; recebido.CARTAO_DEBITO: antiga R$ 593,00 · canônica R$ 946,00; recebido.PIX: antiga R$ 990,00 · canônica R$ 2007,00

## 2. Rankings de chope

Antiga = consultas de `routes/ranking.ts` para `/api/ranking/serie/:serieId`, `/api/ranking/evento/:eventoId` e `/api/ranking/evento/:eventoId/periodo`. 
Canônica = consultas de `/api/ranking/pdv/:pontoVendaId/periodo?agendaId=` (agenda) e `/api/ranking/pdv/:pontoVendaId?ocorrenciaId=` (ocorrência). 
A comparação é por id de cliente: total de mL de chope de cada um.

### Ranking por série (antiga) × ranking por agenda (canônica)

A coluna "Bate só no histórico?" refaz a canônica só com as comandas de origem EVENTO (as migradas): mostra se a diferença vem só das vendas novas da mesma agenda.

| Série | Agenda mapeada | Escopo | Participantes antiga | Participantes canônica | mL antiga | mL canônica | Clientes divergentes | Bate? | Bate só no histórico? |
|---|---|---|---:|---:|---:|---:|---:|---|---|
| `cmrcjnjuo000ehvu0j5sgt14r` | AGENDA_OPERACIONAL `cmrcjnjuo000ehvu0j5sgt14r` | geral | 55 | 59 | 235800 | 302000 | 24 | **não** | sim |
| `cmrcjnjuo000ehvu0j5sgt14r` | AGENDA_OPERACIONAL `cmrcjnjuo000ehvu0j5sgt14r` | 2026-07 | 39 | 39 | 89100 | 89100 | 0 | sim | sim |
| `cmrcjnjuo000ehvu0j5sgt14r` | AGENDA_OPERACIONAL `cmrcjnjuo000ehvu0j5sgt14r` | 2026-08 | 21 | 21 | 60900 | 60900 | 0 | sim | sim |
| `cmrcjnjuo000ehvu0j5sgt14r` | AGENDA_OPERACIONAL `cmrcjnjuo000ehvu0j5sgt14r` | 2026-09 | 20 | 20 | 48100 | 48100 | 0 | sim | sim |
| `cmrcjnjuo000ehvu0j5sgt14r` | AGENDA_OPERACIONAL `cmrcjnjuo000ehvu0j5sgt14r` | 2026-10 | 21 | 25 | 37700 | 57400 | 14 | **não** | sim |
| `cmrcutj2u004zhv2whtx7cuck` | AGENDA_OPERACIONAL `cmrcutj2u004zhv2whtx7cuck` | geral | 102 | 108 | 419500 | 521500 | 47 | **não** | sim |
| `cmrcutj2u004zhv2whtx7cuck` | AGENDA_OPERACIONAL `cmrcutj2u004zhv2whtx7cuck` | 2026-07 | 69 | 69 | 160500 | 160500 | 0 | sim | sim |
| `cmrcutj2u004zhv2whtx7cuck` | AGENDA_OPERACIONAL `cmrcutj2u004zhv2whtx7cuck` | 2026-08 | 59 | 59 | 150000 | 150000 | 0 | sim | sim |
| `cmrcutj2u004zhv2whtx7cuck` | AGENDA_OPERACIONAL `cmrcutj2u004zhv2whtx7cuck` | 2026-09 | 34 | 34 | 59200 | 59200 | 0 | sim | sim |
| `cmrcutj2u004zhv2whtx7cuck` | AGENDA_OPERACIONAL `cmrcutj2u004zhv2whtx7cuck` | 2026-10 | 27 | 37 | 49800 | 82700 | 26 | **não** | sim |
| `cmro31lc20001hv3oio6zvrba` | AGENDA_OPERACIONAL `cmro31lc20001hv3oio6zvrba` | geral | 1 | 14 | 3000 | 22900 | 13 | **não** | sim |
| `cmro31lc20001hv3oio6zvrba` | AGENDA_OPERACIONAL `cmro31lc20001hv3oio6zvrba` | 2026-07 | 1 | 1 | 3000 | 3000 | 0 | sim | sim |

### Ranking por evento / TV antiga (antiga) × ranking por ocorrência (canônica)

Eventos com comanda: 28; ranking igual: 26; sem ocorrência mapeada: 2.

### Ranking por período do trailer (antiga, `/ranking/periodo/:eventoId`)

Junta todos os eventos do trailer (séries e avulsos) no mês ou no geral. A tela canônica só tem ranking por turno, ocorrência ou agenda: não há equivalente direto. Totais da antiga, por trailer:

- trailer `trailer_cmr9yfsdd0001hvtku98n4cjd` (empresa `cmr9yfsdd0001hvtku98n4cjd`): 2 participantes, 600 mL no geral.
- trailer `cmr9yis3c0001hvu0pr53z3e5` (empresa `cmr9yis3c0000hvu00q9fe7y1`): 156 participantes, 665900 mL no geral.

### Diferenças explicadas nos rankings

- série `cmrcjnjuo000ehvu0j5sgt14r` geral: a canônica soma 66200 mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate
- série `cmrcjnjuo000ehvu0j5sgt14r` 2026-10: a canônica soma 19700 mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate
- série `cmrcutj2u004zhv2whtx7cuck` geral: a canônica soma 102000 mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate
- série `cmrcutj2u004zhv2whtx7cuck` 2026-10: a canônica soma 32900 mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate
- série `cmro31lc20001hv3oio6zvrba` geral: a canônica soma 19900 mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate
- evento `cmr9yv7nk0005hvu0midxer75`: sem mapeamento para o PDV (ver seção 3); a antiga tem 300 mL
- evento `cmuamav540001hvuo66fy5hqn`: sem mapeamento para o PDV (ver seção 3); a antiga tem 300 mL

### Diferenças não explicadas pelo script nos rankings

Nenhuma.

## 3. Comandas do modelo por evento sem mapeamento para o PDV

Comandas do modelo por evento: 533; com mapa e ponto de venda: 531; sem mapeamento: 2.

| Comanda | Empresa | Valor | Mês de fechamento | Motivo |
|---|---|---:|---|---|
| `cmr9yvbco000chvu0vy7pai6c` | `cmr9yfsdd0001hvtku98n4cjd` | R$ 10,00 | 2026-09 | empresa inativa |
| `cmuamcprv000ahvuozlhnhoqo` | `cmr9yfsdd0001hvtku98n4cjd` | R$ 10,00 | 2026-09 | empresa inativa |

Sessão somente leitura até o fim: sim. Gerado em 2026-12-06T18:14:49.869Z (TZ do processo: America/Sao_Paulo).
