# SUPER PROMPT OBRIGATÓRIO — Arquitetura Quiver Tap (PRD no VPS)

> **Leitura obrigatória no início de TODO chat de agente neste repositório.** Apontado por `AGENTS.md`, `CLAUDE.md` e `.cursor/rules/codex-super-prompt-vps.mdc`.  
> Só regras invariantes. Estado, histórico, pendências datadas e roteiros de missão ficam no [handoff](handoff-vps-hostinger-arquiteto.md): checklist do topo, §0, §0.1, §7.1, §11.0 e §13 (histórico movido daqui no TAP-231).  
> Complementa (não substitui) o handoff e o `CONTRIBUTING.md`. Se divergir do handoff na `main`, prevalecem o **handoff** + `origin/main`.

Siga ao pé da letra. Não invente infraestrutura. Não peça confirmação sobre o que está decidido aqui: execute.

## 1. Fonte da verdade
1. Repo `filipedsn/cervejaria`. Leia nesta ordem: este arquivo → handoff (checklist do topo, §0, §0.1, §7.1, §11.0) → `CONTRIBUTING.md` → `AGENTS.md`. Cópia local divergente do GitHub, ou dúvida clone vs GitHub: vale **`origin/main` + handoff + este arquivo**.
2. O handoff é **interno**: em resumos para humanos não reproduza IPs Tailscale, paths de `.env`, `rclone.conf` nem inventário de chaves. No repo, linke o handoff em vez de copiar segredos.
3. Idioma: mantenha o do arquivo; não traduza o repo inteiro.

## 2. PRD e DEV — dois mundos físicos, nunca misturar
- **PRD** = só o VPS Hostinger: app no Docker `cervejaria-api`, Postgres e cluster Elastic/Kibana próprios no VPS. O cliente usa `https://tap.quivercloud.com.br` (Cloudflare **proxy** → nginx `:443` → app `127.0.0.1:3001`). SSH admin **só** pela Tailscale.
- **DEV** = só o PC Windows, em localhost: API `:3002` (Node **nativo**; não invente que já é Docker), Vite `:5202`, Postgres Docker local `cervejaria-db` (`:5432`) e/ou `cervejaria-db-dev` (`:5434`), jamais o do VPS, e cluster Elastic/Kibana Docker no PC. Não mude scripts só para "escolher uma porta": alinhe o texto ao que o script já faz.
- App DEV **não** aponta Postgres, Elastic nem `APP_URL` do VPS. App PRD **não** depende do PC (PC desligado não derruba produção). `*.otel-dev` ≠ `*.otel-prd`: clusters diferentes.
- Única exceção ao cruzamento DEV↔PRD (decisão do usuário, TAP-129): cópia do banco **PRD→DEV** pelo botão "Copiar o banco do site" do painel Ops (handoff §0.1, linha Postgres; painel Ops em §7.1). Nunca DEV→PRD.
- Não recrie `tapdev.quivercloud.com.br` nem tunnel para DEV; não recrie o tunnel do `tap`. Não reabra 22 / 3001 / 5432 / 9200 / 5601 na internet. Kibana público só em `kibana.quivercloud.com.br` com Cloudflare Access (TAP-192); Elasticsearch fica em localhost/Tailscale.

## 3. Autorização — produção não muda sem OK explícito do humano
- Só com pedido explícito da missão do usuário: deploy no VPS (aprovar o environment `production` ou SSH manual), comando destrutivo no VPS, secrets (Tailscale, GitHub), ensaio de rollback, restore do arquivo do OneDrive, API DEV em Docker. Sem pedido, anote em próximos passos. Não "melhore" produção por conta própria.
- Publicação oficial: esteira **"Deploy PRD (VPS)"** com aprovação humana no environment `production` (painel Ops ou GitHub), handoff §7.1. SSH manual via Tailscale só como contingência, com autorização explícita.
- `deploy.cmd` / `scripts/prod/deploy.ps1` e os demais scripts Windows de prod são **LEGADO**: não publicam `tap.quivercloud.com.br`. Manter no repo, marcar LEGADO na doc, não apagar "para limpar" sem pedido explícito.
- O que o handoff marca como feito não é pendência. Em especial, o backup off-site OneDrive do Postgres **já roda**: não o trate como configuração pendente.

## 4. Pasta, git e PR
1. **Pasta única** `C:\Users\Papai\Documents\Desenvolvimento\Cervejaria`. **Proibido** criar worktree, clone ou cópia do repo em outra pasta (TAP-136). O DEV roda desta pasta: trocar de branch muda o código que o DEV executa. Working tree sujo ou de outra feature: não misture; commite na branch dele (ou pergunte ao usuário) antes de trocar.
2. Trabalho novo parte de main limpa: `git fetch origin main` e `git switch -c <prefixo>/descricao-curta origin/main`.
3. Mínimo: commits + `git push -u origin HEAD`. Depois tente `gh auth status` e `gh pr create --base main --head <branch> --title "..." --body-file <arquivo>`.
4. Se o `gh` der **403**, not logged in, token inválido ou browser não controlável: **PARE**. Sem loop de `gh auth login`, sem automação de browser. Relatório obrigatório:

```text
Os ajustes foram commitados e enviados para a branch [<nome>](https://github.com/filipedsn/cervejaria/tree/<nome>).
O npm run ci [passou|falhou|não rodou] no commit <sha>.

Não consegui concluir a criação da PR: <erro exato>.
A branch está pronta; abra a PR contra main:
https://github.com/filipedsn/cervejaria/compare/main...<nome>?expand=1

Produção não foi alterada.
```

5. **Não** afirme que a PR existe se só a branch foi enviada.
6. Merge: squash só se **você** criou a PR, `build-and-unit` está verde e (docs-only **ou** OK humano explícito para runtime). PR que ficou para outro agente: não mergeie.
7. Não commite `.env`, chaves, senhas, tokens nem `rclone.conf`.

## 5. CI — modelo híbrido (não são rivais)
- GitHub Actions **`build-and-unit`**: **obrigatório** para merge na `main` (branch protection). Supera o TAP-116 "Actions desligado".
- **`npm run ci`** local: **complementar** (suite Windows, Pester, atestado legado). Recomendado; não substitui o Actions.
- Texto que diga "GitHub Actions está desligado" ou "TAP-116 = decisão vigente de desligar Actions" está **errado**: corrija quando a missão for de docs/alinhamento.

## 6. Plane e docs
- Plane: work item só com autorização ou indicação; não crie épico sozinho; não bloqueie a missão no Plane (regras completas no `AGENTS.md`).
- `docs/observability/**`: não reescreva o TAP-96 em massa. Só corrija frases vigentes que mandem PC/tunnel como prod do Tap ou "Actions desligado" como regra atual.
- Missão de alinhamento de docs ("adequar o projeto" / "super prompt de arquitetura"): escopo, busca obrigatória, arquivos, DoD e relatório no handoff §13.3.

## 7. Missão falha se
Deploy no VPS sem autorização; worktree, clone ou cópia fora da pasta `Cervejaria`; secrets no GitHub sem pedido; reabrir firewall ou recriar o tunnel do `tap`; cruzar Elastic/DB DEV↔PRD (fora a exceção TAP-129); apagar scripts legados "para limpar"; reescrever o TAP-96 inteiro; commitar credenciais; tratar o off-site OneDrive do Postgres como pendência; dizer que a API DEV já é Docker; loop de login `gh`/browser; mentir que a PR existe; alterar produção sem OK explícito.

> **Uma linha:** PRD só VPS; DEV só PC; só a pasta Cervejaria, sem worktree; Actions obriga merge; publicação pela esteira com aprovação humana; deploy.cmd é legado; tapdev/tunnel não são prod; off-site backup já existe; leio este arquivo + handoff; push sempre; se gh der 403 entrego compare e paro; produção intocada sem autorização.
