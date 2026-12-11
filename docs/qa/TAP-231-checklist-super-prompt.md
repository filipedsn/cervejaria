# TAP-231 — Checklist: nenhuma regra do super prompt perdida

O super prompt (`docs/codex-super-prompt-arquitetura-vps.md`) foi reduzido de 260 para 61 linhas. Cada item do texto antigo aparece abaixo com o destino exato. "SP" = novo super prompt; "Handoff" = `docs/handoff-vps-hostinger-arquiteto.md`. Nada foi apagado: o que não é regra invariante foi movido para o handoff §13, com o mesmo texto.

## Cabeçalho e §0 antigos — leitura e fonte da verdade

| # | Regra / conteúdo antigo | Destino |
|---|---|---|
| 1 | Leitura obrigatória no início de todo chat; apontado por `AGENTS.md` e `.cursor/rules/codex-super-prompt-vps.mdc` | SP, cabeçalho (acrescido `CLAUDE.md`, que já o importava) |
| 2 | Complementa (não substitui) o handoff e o `CONTRIBUTING.md` | SP, cabeçalho |
| 3 | Se divergir do handoff na `main`, prevalecem o handoff + `origin/main` | SP, cabeçalho |
| 4 | Siga ao pé da letra; não invente infraestrutura | SP, parágrafo de abertura |
| 5 | Não "melhore" produção sem autorização | SP §3, item 1 |
| 6 | Não faça deploy sem autorização explícita | SP §3, itens 1 e 2; SP §7 |
| 7 | Não peça confirmação sobre decisões fechadas — execute | SP, parágrafo de abertura |
| 8 | §0.1 Repo `filipedsn/cervejaria` | SP §1, item 1 |
| 9 | §0.2 Trabalho novo parte de main limpa (`git fetch origin main` + `git switch -c <prefixo>/... origin/main`) | SP §4, item 2 |
| 10 | §0.3 Pasta única; proibido worktree, clone ou cópia (TAP-136) | SP §4, item 1; SP §7 |
| 11 | §0.3 Working tree sujo / outra feature: não misture; commite na branch dele ou pergunte antes de trocar | SP §4, item 1 |
| 12 | §0.3 O DEV roda desta pasta: trocar de branch muda o código do DEV | SP §4, item 1 |
| 13 | §0.4 Ordem de leitura: super prompt → handoff (checklist, §0, §0.1, §7.1, §11.0) → `CONTRIBUTING.md` → `AGENTS.md` | SP §1, item 1 |
| 14 | §0.4 Se a cópia local divergir do GitHub, prevalece `origin/main` | SP §1, item 1 |
| 15 | §0.5 Handoff é interno: não reproduzir IPs Tailscale, paths de `.env`, `rclone.conf`, inventário de chaves; linkar o handoff em vez de copiar | SP §1, item 2 |

## §1 antigo — realidade vigente

| # | Regra / conteúdo antigo | Destino |
|---|---|---|
| 16 | §1.1 Tabela DEV × PRD (máquina, app, Postgres, Elastic, URL, HTTPS, SSH) | Regras: SP §2, itens 1 e 2. Tabela completa: Handoff §13.1 (e já em §0 / §0.1) |
| 17 | PRD: Docker `cervejaria-api`, Postgres e Elastic no VPS; URL `https://tap.quivercloud.com.br`; Cloudflare proxy → nginx `:443` → `127.0.0.1:3001` | SP §2, item 1 |
| 18 | SSH admin só Tailscale; porta 22 fechada na internet | SP §2, itens 1 e 5 |
| 19 | Kibana HTTPS público só com Access (`kibana.quivercloud.com.br`); ES nunca público | SP §2, item 5 |
| 20 | DEV: Node nativo, Postgres Docker no PC, cluster Elastic Docker no PC, sem URL de cliente | SP §2, item 2 |
| 21 | App DEV não aponta Postgres/Elastic/APP_URL do VPS | SP §2, item 3 |
| 22 | App PRD não depende do PC ligado | SP §2, item 3 |
| 23 | `*.otel-dev` ≠ `*.otel-prd`; clusters diferentes | SP §2, item 3 |
| 24 | PC desligado não derruba produção (já provado) | Regra: SP §2, item 3. Prova: Handoff §0 e §13.1 |
| 25 | §1.2 Lista "o que JÁ está feito" (cutover, tunnel removido, watchdog, SSH, Actions + protection, backups local e off-site, segregação, esteira, painel Ops) | Handoff §13.1 (texto integral); vivo no checklist do topo e §11.0/§11.1. Regra "não tratar como pendência": SP §3, item 4 |
| 26 | §1.3 Lista de pendências datadas (restore, esteira, `releaseSha`, smoke, OTEL, API DEV Docker, TAP-209) | Handoff §13.1 (texto integral); lista viva no §11.0 |
| 27 | §1.3 Pendências só se a missão pedir explicitamente | SP §3, item 1 |
| 28 | "NÃO é pendência: configurar backup OneDrive do banco" | SP §3, item 4; SP §7; Handoff §13.1 |
| 29 | §1.4 Actions `build-and-unit` obrigatório para merge (supersede TAP-116) | SP §5, item 1 |
| 30 | §1.4 `npm run ci` complementar (suite Windows, Pester, atestado legado); não substitui o Actions | SP §5, item 2 |
| 31 | §1.4 Textos "Actions desligado" / "TAP-116 = desligar Actions" estão errados; corrigir em missão de docs | SP §5, item 3 |
| 32 | §1.5 Path oficial: esteira "Deploy PRD (VPS)" com aprovação humana no environment `production` (painel Ops ou GitHub), handoff §7.1 | SP §3, item 2 |
| 33 | §1.5 SSH manual via Tailscale só como contingência, com autorização explícita | SP §3, item 2 |
| 34 | §1.5 `deploy.cmd` / `scripts/prod/deploy.ps1` = legado; não publica o Tap; manter, relabelar, não apagar sem missão | SP §3, item 3 |

## §2 antigo — decisões fechadas

| # | Regra antiga | Destino |
|---|---|---|
| 35 | 2.1 DEV oficial = localhost, API `:3002`, Vite `:5202` | SP §2, item 2 |
| 36 | 2.1 Não recriar `tapdev` nem tunnel para DEV | SP §2, item 5 |
| 37 | 2.1 Docs que citem `tapdev`/tunnel de DEV como vigente: reescrever para localhost ou marcar legado (missões de docs) | Handoff §13.3 (padrão de reescrita: "DEV=localhost; tunnel/watchdog=legado"); proibição de recriar em SP §2, item 5 |
| 38 | 2.2 Scripts Windows de prod: manter; doc marca LEGADO; não deletar para limpar | SP §3, item 3; SP §7 |
| 39 | 2.3 Postgres no PC `cervejaria-db` (`:5432`) e/ou `cervejaria-db-dev` (`:5434`); sempre local Docker, jamais VPS | SP §2, item 2 |
| 40 | 2.3 Não mudar scripts só para "escolher uma porta"; alinhar o texto ao script | SP §2, item 2 |
| 41 | 2.4 Mínimo: commits + `git push -u origin HEAD` | SP §4, item 3 |
| 42 | 2.4 Tentar `gh auth status` e `gh pr create` | SP §4, item 3 |
| 43 | 2.4 Se 403 / not logged in / token inválido / browser não controlável: PARE; sem loop de `gh auth login`, sem automação de browser | SP §4, item 4; SP §7 |
| 44 | 2.4 Relatório obrigatório nesse caso (modelo com link compare e "Produção não foi alterada") | SP §4, item 4 (modelo integral) |
| 45 | 2.4 Exemplo real `fix/cozinha-tablet-ocupacao` / PR #121 | Handoff §13.2 |
| 46 | 2.4 Não afirmar que a PR existe se só a branch foi enviada | SP §4, item 5; SP §7 |
| 47 | 2.5 Merge: squash só se você criou a PR, `build-and-unit` verde e (docs-only ou OK humano para runtime); PR de outro agente: não mergear | SP §4, item 6 |
| 48 | 2.6 `docs/observability/**`: não reescrever TAP-96 em massa; só corrigir frases vigentes de PC/tunnel como prod ou "Actions desligado" | SP §6, item 2; SP §7 |
| 49 | 2.7 Plane: WI só com autorização/indicação; não criar épico sozinho; não bloquear missão no Plane | SP §6, item 1 (detalhe no `AGENTS.md`, inalterado) |
| 50 | 2.8 Secrets Tailscale / aprovar deploy PRD / ensaio de rollback / restore do arquivo OneDrive / Docker API DEV: só se a missão pedir; senão anotar em próximos passos | SP §3, item 1 |
| 51 | 2.9 Dúvida clone vs GitHub → `origin/main` + handoff + este arquivo | SP §1, item 1 |
| 52 | 2.10 Não reabrir 22 / 3001 / 5432 / 9200 / 5601; Kibana público só via `kibana.quivercloud.com.br` + Access (TAP-192); ES em localhost/Tailscale | SP §2, item 5 |
| 53 | 2.11 Não commitar `.env`, chaves, senhas, tokens, `rclone.conf` | SP §4, item 7; SP §7 |
| 54 | 2.12 Não rodar comandos destrutivos no VPS sem autorização explícita | SP §3, item 1 |
| 55 | 2.13 Idioma: manter o do arquivo; não traduzir o repo | SP §1, item 3 |
| 56 | 2.14 Produção não muda sem autorização explícita do humano | SP §3, título; SP §7 |

## §3, §4 e §5 antigos — roteiro da missão de alinhamento de docs

| # | Conteúdo antigo | Destino |
|---|---|---|
| 57 | §3 Objetivo, escopo e fora de escopo da missão de docs | Handoff §13.3; ponteiro em SP §6, item 3 |
| 58 | §3 Busca obrigatória (13 termos) | Handoff §13.3 (lista integral) |
| 59 | §3 Arquivos já flagrados (11 itens) | Handoff §13.3 (lista integral) |
| 60 | §3 Padrão de reescrita | Handoff §13.3 |
| 61 | §3 História única (teste mental) | Handoff §13.3 |
| 62 | §4.1 Comandos de commit e push (exemplo de mensagem `docs: align ...`) | Regra: SP §4, item 3. Exemplo: Handoff §13.3 |
| 63 | §4.2 PR: `gh auth status` + `gh pr create ... --body-file`; se falhar → modelo compare; produção intocada | SP §4, itens 3 e 4; Handoff §13.3 |
| 64 | §4.3 Merge: docs-only + PR sua + CI verde → squash; senão regra de merge | SP §4, item 6; Handoff §13.3 |
| 65 | §5 Definition of Done da missão de docs (8 itens) | Handoff §13.3 |
| 66 | §5 Modelo de relatório final da missão de docs | Handoff §13.3 |

## §6 e §7 antigos — proibições e prompt mental

| # | Proibição antiga ("missão falha se violar") | Destino |
|---|---|---|
| 67 | Deploy VPS (aprovar `production` ou SSH manual) sem autorização | SP §7; SP §3, item 1 |
| 68 | Criar worktree, clone ou cópia fora da pasta `Cervejaria` | SP §7; SP §4, item 1 |
| 69 | Secrets no GitHub sem pedido | SP §7; SP §3, item 1 |
| 70 | Reabrir firewall / recriar tunnel do `tap` | SP §7; SP §2, item 5 |
| 71 | Cruzar Elastic/DB DEV↔PRD; única exceção (TAP-129): cópia PRD→DEV pelo botão "Copiar o banco do site" do painel Ops | SP §7; SP §2, item 4 (com o caminho exato no handoff: §0.1, linha Postgres; painel Ops em §7.1) |
| 72 | Apagar scripts legados "para limpar" | SP §7; SP §3, item 3 |
| 73 | Reescrever TAP-96 inteiro | SP §7; SP §6, item 2 |
| 74 | Commitar credenciais | SP §7; SP §4, item 7 |
| 75 | Tratar off-site OneDrive Postgres como pendência de config | SP §7; SP §3, item 4 |
| 76 | Inventar que a API DEV já é Docker | SP §7; SP §2, item 2 |
| 77 | Loop de login `gh` / browser | SP §7; SP §4, item 4 |
| 78 | Mentir que a PR existe | SP §7; SP §4, item 5 |
| 79 | Alterar produção sem OK explícito | SP §7; SP §3, título |
| 80 | §7 Prompt mental (uma linha) | SP, última linha (texto integral) |

## Links conferidos

- `AGENTS.md`, `CLAUDE.md` (`@docs/codex-super-prompt-arquitetura-vps.md`) e `.cursor/rules/codex-super-prompt-vps.mdc` continuam apontando para o mesmo arquivo, que não mudou de nome.
- As seções do handoff citadas pelo SP (checklist do topo, §0, §0.1, §7.1, §11.0, §13, §13.3) existem.
- `CONTRIBUTING.md`, `README.md`, `.cursor/skills/**` e `.claude/skills/**` não citavam números de seção do super prompt antigo; nada a ajustar.
