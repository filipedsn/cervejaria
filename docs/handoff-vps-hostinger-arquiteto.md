# Handoff arquiteto / IA — Quiver Tap no VPS Hostinger

**Data:** 2026-10-24 (cutover + hardening + CI/CD + segregação Dev/PRD + checklist canônico) · atualizado 2026-10-26 (esteira ativa, painel Ops, pasta única) · atualizado 2026-11-29 (TAP-192: Kibana público com Cloudflare Access) · atualizado 2026-12-06 (TAP-209: trilha funcional e alertas em PRD, crons instalados pelo deploy, IPs e e-mails retirados deste arquivo) · atualizado 2026-12-06 (TAP-231: histórico do super prompt movido para §13)  
**Repo:** `filipedsn/cervejaria` (**público**) · clone típico `C:\Users\Papai\Documents\Desenvolvimento\Cervejaria`  
**Escopo:** operação PRD no VPS Hostinger + Cloudflare + CI/CD + mapa Dev/PRD + postura de segurança  
**Estado:** **PRD** só no VPS (`https://tap.quivercloud.com.br`) · **DEV** só no PC · clusters Elastic **separados** · CI Actions + branch protection em `main` · PC **não** serve clientes · Kibana PRD em `https://kibana.quivercloud.com.br` **somente** atrás de Cloudflare Access (ES nunca público)

**Classificação:** documento **interno / restrito**, mas o repositório é **público**: por isso IPs (público e Tailscale) e e-mails não ficam aqui — consulte o admin da Tailscale, da Hostinger e da Cloudflare, ou use o alias `ssh quiver-vps`. Contém topologia, paths e *localização* de credenciais (não as senhas). **Não** colar o arquivo inteiro em chat público, issue aberta, e-mail externo ou PR de terceiros. Em respostas a humanos, resumir o estado **sem** reproduzir IPs Tailscale, paths de `.env`/rclone nem inventário de chaves.

**Leitor principal:** **Codex** (agente do dia a dia). Assuma zero contexto prévio. **Fonte da verdade = este arquivo na branch `main` do GitHub** (`origin/main`). Se a cópia local divergir, `git fetch` + ler `origin/main` — ignores WIP em feature branches.

### Checklist canônico (use isto; ignore redações antigas / riscadas)

| Tema | Status | Evidência / nota |
|---|---|---|
| PRD no VPS; PC fora do path de clientes | **Feito** | Cutover 2026-10-24; site OK com PC desligado |
| Backup Postgres local no VPS (cron 01:00 BRT, 30 dumps) | **Feito** | `/etc/cron.d/quiver-tap-backup` + dumps em `/opt/quiver-tap/backups/postgres` |
| Cópia **off-site** OneDrive (rclone) | **Feito** | `OFFSITE_ENABLED=1`; log `OFFSITE ok` em 2026-10-24 19:38 BRT; remote `…/Backup banco/PRD` |
| Restore drill (ensaiar restore) | **Feito** (2026-10-26, TAP-129) | `pg_dump -Fc` de PRD restaurado em banco separado (`cervejaria_dev` no PC): 54 tabelas, 68.367 linhas, `prisma migrate deploy` ok, `/api/ready` 200. Ainda não ensaiado: restaurar o arquivo do OneDrive em si (mesmo formato) |
| CI remoto `build-and-unit` + protection em `main` | **Feito** | Repo público; PR obrigatório |
| `npm run ci` local | **Complementar** | Continua útil (atestado / suite Windows); **não** substitui o check Actions no merge |
| CD no VPS com aprovação humana | **Feito** (ativa desde 2026-10-26) | Esteira "Deploy PRD (VPS)" (TAP-126, §7.1): push na `main` → CI → build → aprovação humana (painel Ops ou GitHub) → deploy via Tailscale → smoke. V864–V868 publicadas assim em 2026-10-26 |
| `releaseSha` no container + smoke | **Feito** | `/api/health` devolve o `releaseSha`; o smoke da esteira e o painel Ops conferem o SHA publicado |
| Rollback intencional para versão anterior | **Implementado — ensaio pendente** | Esteira por SHA da `main` (`workflow_dispatch` / painel Ops); rollback automático se o deploy falhar já existe. Falta ensaiar um rollback intencional |
| Trabalho de agentes só na pasta canônica | **Regra** (2026-10-26, TAP-136) | Tudo na pasta `Cervejaria`; **proibido** criar worktree, clone ou cópia do repo em outra pasta. O DEV roda dessa pasta |
| OTEL → ES PRD no VPS | **Feito** | Collector `deploy/tap-quiver/docker-compose.observability.yml` → `*.otel-prd`; cluster PRD ≠ DEV |
| Equalizar API DEV em Docker | **Pendente** | Hoje API DEV = Node nativo |
| Trilha funcional + alertas no Telegram (TAP-209) | **Feito — confirmar entrega** | Trilha com SQL em PRD desde 2026-12-04; 31 regras no Kibana PRD. O poller estava em modo de teste (nada chegava); o compose agora força entrega real e o evento grava `delivery` (§7 Fase D). Falta: 1ª mensagem confirmada no Telegram, `rede-alta` e 1º backup de uploads (§11.0) |

**Não é pendência:** “configurar backup OneDrive do Postgres”. Isso já roda. Quem listar off-site como lacuna está lendo trecho riscado, mensagem velha ou confusão com *restore*.

---

## 0. Como roda agora (verdade operacional)

| Camada | DEV (PC Windows) | PRD (VPS Hostinger) |
|---|---|---|
| **Onde vive** | Máquina do Filipe | VPS `2093568` · `<IP público do VPS>` / Tailscale `<IP Tailscale do VPS>` |
| **Aplicação** | Node **nativo** (scripts locais) — ver §0.1 sobre equalizar em Docker | Docker `cervejaria-api` (`network_mode: host`) |
| **Banco Postgres** | Docker local (`cervejaria-db` / `cervejaria-db-dev` em `docker-compose.yml`) | Docker `cervejaria-db` · só `127.0.0.1:5432` |
| **Elasticsearch / Kibana** | **Cluster local** (Docker no PC) | **Cluster aparte no VPS** · ES `127.0.0.1:9200` (+ Tailscale) · Kibana `127.0.0.1:5601` + **público só via Access** |
| **Ingress público** | Nenhum (não é origem de clientes) | Cloudflare **proxy** → nginx `:443` → app `:3001` **e** Kibana `:5601` (Access) |
| **URL canônica** | localhost / portas de dev | App: `https://tap.quivercloud.com.br` · Kibana: `https://kibana.quivercloud.com.br` (Access) |
| **Uploads** | pastas locais do repo | Volume `vps_uploads_data` |
| **SSH admin** | — | **Somente Tailscale** · porta 22 **fechada** na internet |

**Prova de cutover:** com o PC desligado, `https://tap.quivercloud.com.br` continuou respondendo.  
**Regra de ouro:** PC desligado **não pode** afetar PRD; mexer em DEV **não pode** escrever no Elastic/Postgres/app do VPS.

---

## 0.1 Ambientes Dev vs PRD — segregação física (mastigado para o Codex)

### Por que isso existe

Antes o notebook era SPOF de produção (app + tunnel). Agora há **dois mundos físicos**:

| Mundo | Máquina | Papel |
|---|---|---|
| **DEV** | PC Windows do Filipe | Codar, testar, OTEL de desenvolvimento, banco/ES de brinquedo |
| **PRD** | VPS Hostinger | Único lugar que atende cliente em `tap.quivercloud.com.br` |

Não é “o mesmo stack com `NODE_ENV` diferente”. São **hosts diferentes**, **discos diferentes**, **clusters Elastic diferentes**, **credenciais diferentes**. Se o Codex misturar, estraga telemetria, dados ou o site no ar.

### Mapa lado a lado (cole na retina)

| Peça | DEV (local) | PRD (VPS) | Misturar? |
|---|---|---|---|
| **App Quiver Tap** | Processo Node no PC (hoje) | Container `cervejaria-api` | **NUNCA** apontar o binário local para URL/DB/ES de PRD “só pra testar” |
| **Postgres** | Compose raiz `docker-compose.yml` → `cervejaria-db` (`:5432`) e/ou `cervejaria-db-dev` (`:5434`, DB `cervejaria_dev`) | Container `cervejaria-db` no VPS, só loopback | **NUNCA** `pg_dump`/`restore` DEV→PRD sem pedido explícito + backup. Exceção decidida pelo usuário (2026-10-26, TAP-129): cópia **PRD→DEV** completa, sem mascarar, só pelo botão do painel (§ Painel Ops); o DEV continua sem conexão com o Postgres/Elastic do VPS |
| **Elasticsearch** | Cluster Docker **no PC** (rede típica `elasticsearch-kibana_elastic`, `:9200` local) | Cluster Docker **no VPS** em `/docker/elasticsearch-kibana/` · `127.0.0.1:9200` · Tailscale `<IP Tailscale do VPS>:9200` | **NUNCA** — dois clusters; índices `*.otel-dev` ≠ `*.otel-prd` |
| **Kibana** | Local (PC) | `https://kibana.quivercloud.com.br` (Cloudflare Access) + Tailscale break-glass | Idem — Access ≠ permissão do app DEV indexar PRD |
| **OTEL / EDOT Collector** | `docker-compose.observability.yml` → `quiver-edot-collector` · OTLP `127.0.0.1:4317/4318` · **só DEV** (`filter/dev-only`) | `deploy/tap-quiver/docker-compose.observability.yml` → `quiver-edot-collector-prd` · OTLP loopback · `filter/prd-only` → `*.otel-prd` | App DEV → ES **local**; app PRD → ES **VPS** |
| **Backups DB** | Não são a retenção oficial | Cron VPS 01:00 BRT + rclone OneDrive `…/Backup banco/PRD` | Offsite PRD ≠ cópia do notebook |
| **DNS / Cloudflare** | Não publica o Tap | `tap` → IP do VPS | Não recolocar tunnel do Tap no PC |
| **Secrets** | `.env` / env local (fora do git) | `/opt/quiver-tap/deploy/tap-quiver/.env.staging` no VPS | Não copiar secret de PRD para repo nem para log |

### Clusters Elastic — regra explícita (Codex erra aqui se não ler)

```
DEV  →  Elasticsearch no PC     →  data streams / índices de desenvolvimento (ex.: *.otel-dev)
PRD  →  Elasticsearch no VPS    →  telemetria/ops de produção (ex.: *.otel-prd) quando ligado
```

1. **São clusters distintos.** Mesmo que a versão do ES seja a mesma (ex. 9.5.5), os dados **não** são compartilhados.  
2. App em DEV deve usar `ELASTICSEARCH_URL` (ou equivalente) apontando para **127.0.0.1:9200 do PC**, nunca para `<IP Tailscale do VPS>`.  
3. App em PRD (container no VPS, host network) fala com **127.0.0.1:9200 do VPS**.  
4. Abrir Kibana PRD (`https://kibana.quivercloud.com.br` com Access, ou Tailscale `:5601`) é **só leitura/ops** — não significa que o app DEV possa indexar lá.  
5. Scripts em `scripts/observability/` e inventários TAP-96: se o alvo não disser “VPS/PRD”, assuma **cluster local DEV**. Mutação em PRD exige confirmação humana explícita.  
6. Histórico: quando DEV e “prod” compartilhavam um único ES no PC, havia pressão de shards/`*.otel-dev` misturado com `*.otel-prd`. **Essa era uma dívida; a segregação física no VPS existe para acabar com isso.** Não recriar o monólito.

### Assimetria de arquitetura (DEV ainda não é igual ao PRD)

| | DEV hoje | PRD hoje | Alvo |
|---|---|---|---|
| App | Node nativo no Windows | Docker Compose (`deploy/tap-quiver/`) | **Equalizar:** DEV também subir a API via Docker (mesmo Dockerfile/compose de espírito), para “o que roda no PC ≈ o que roda no VPS” |
| Postgres | Já Docker | Docker | OK (manter DBs **separados**) |
| Elastic | Já Docker local | Docker no VPS | OK (clusters **separados**) |

**Pendência de produto/engenharia:** containerizar o app de DEV (compose de desenvolvimento reutilizando `deploy/tap-quiver/Dockerfile` ou um `docker-compose.dev.yml`). Até lá, Codex **não** inventa que DEV “já é Docker na API” — só DB/observability são.

### Como o Codex decide “em qual ambiente estou?”

| Sinal | DEV | PRD |
|---|---|---|
| Hostname / SSH | Sessão local no Windows | `ssh` → `<IP Tailscale do VPS>` / `quiver-vps` |
| URL no browser | `http://localhost:…` | `https://tap.quivercloud.com.br` |
| `docker ps` no PC | `cervejaria-db`, `cervejaria-db-dev`, ES local, talvez `quiver-edot-collector` | Não é PRD |
| `docker ps` no VPS | — | `cervejaria-api`, `cervejaria-db`, stack em `/docker/elasticsearch-kibana/` |
| Path de código | `C:\Users\Papai\Documents\Desenvolvimento\Cervejaria` | `/opt/quiver-tap` |
| Env file | locais / `backend` env de development | `.env.staging` no compose do VPS |

Na dúvida: **pergunte ao humano** antes de apontar qualquer URL de Elastic, Postgres ou `APP_URL` para o outro mundo.

### Proibições absolutas (imprimir na testa do Codex)

1. **Não** apontar app DEV para Postgres ou Elastic do VPS.  
2. **Não** apontar app PRD para serviços do PC (PC pode estar desligado; PRD quebra).  
3. **Não** rodar migrate/seed/destructive em PRD “porque passou em DEV”.  
4. **Não** indexar telemetria DEV no cluster PRD (nem o contrário).  
5. **Não** reativar Cloudflare Tunnel do `tap` no PC.  
6. **Não** reabrir `:22` / `:3001` / `:9200` / `:5601` na internet.  
7. **Não** assumir que equalizar DEV em Docker já foi feito — está na lista de evolução.  
8. Deploy PRD: só via esteira do §7.1 com aprovação humana no environment `production` (ou SSH manual com autorização explícita).

### Prompt curto (Copiar para o Codex)

```
Leia docs/handoff-vps-hostinger-arquiteto.md seções 0, 0.1 e 7.1.
DEV = PC (app Node local hoje; DB/ES Docker local). PRD = só VPS.
Elastic DEV e Elastic PRD são clusters físicos diferentes — nunca cruzar.
Não reabra portas; não use tunnel do tap no PC; deploy PRD só com a minha aprovação na esteira (§7.1).
Se for equalizar DEV em Docker, proponha PR pequeno (compose dev) sem tocar PRD.
```

---

## 1. Inventário de infraestrutura

| Item | Valor |
|---|---|
| App | Quiver Tap (Fastify + frontend estático no mesmo processo) |
| VPS | Hostinger KVM 4 · `srv2093568.hstgr.cloud` · `<IP público do VPS>` · VM id `2093568` |
| SO | Ubuntu 26.04 LTS · 4 vCPU · 16 GB · 200 GB |
| Gestão | Hostinger MCP/API + SSH (via Tailscale) + Cloudflare MCP |
| Conta Cloudflare | `e-mail do dono da conta` · zona `quivercloud.com.br` · plano Free |
| Apex site | `quivercloud.com.br` → A `2.57.91.91` (**outro** host, não o Tap) |
| Tailscale | Free/Personal · PC `filipe` `<IP Tailscale do PC>` · VPS `srv2093568` `<IP Tailscale do VPS>` |

### 1.1 Projetos Docker no VPS (renomeados)

| Nome no Docker Manager | Path / papel |
|---|---|
| **Banco de Dados** | Postgres `cervejaria-db` · `127.0.0.1:5432` |
| **Tap Quiver** | App `cervejaria-api` · código em `/opt/quiver-tap` · compose `deploy/tap-quiver/` |
| **elasticsearch-kibana** | ES `:9200` + Kibana `:5601` · bind **`127.0.0.1`** + proxy Tailscale Serve |

### 1.2 Firewall Hostinger (`quiver-vps`, id `385624`)

| Porta | Estado |
|---|---|
| 22 SSH | **Fechada** (acesso só Tailscale) |
| 80 HTTP | **Só faixas Cloudflare** (redirect → HTTPS) |
| 443 HTTPS | **Só faixas Cloudflare** (nginx → app) |
| 3001 | **Fechada** na internet |
| 9200 / 5601 | **Fechadas** (localhost + Tailscale) |
| ICMP | Aberta |

80/443 aceitam apenas as faixas publicadas em [cloudflare.com/ips](https://www.cloudflare.com/ips/) (15 IPv4 + 7 IPv6, uma regra TCP `80:443` por faixa, desde 2026-11-01, TAP-164). Acesso direto ao IP de origem com o Host do site **não responde**, então WAF/DDoS da Cloudflare não podem ser contornados. Se a Cloudflare publicar faixa nova, acrescentar a regra no firewall e sincronizar (`vps_firewall_create-rule` + `vps_firewall_sync-to-all-assigned-v-ms`), senão parte do tráfego da borda falha com 52x.

**Vigilância das faixas (TAP-165):** a lista canônica fica em `docs/infra/cloudflare-ips.txt` (igual às regras do firewall). O workflow `.github/workflows/cloudflare-ips.yml` compara todo dia com `https://api.cloudflare.com/client/v4/ips` e, havendo diferença, manda `[MONITOR EXTERNO] SEV3 — Faixas da Cloudflare mudaram` no Telegram com as faixas novas/retiradas (repete diariamente e o run fica vermelho até resolver). A aplicação é manual e aprovada: criar/remover as regras `80:443` no firewall `quiver-vps`, sincronizar (leva ~1 min), conferir que o site responde via Cloudflare e atualizar o arquivo canônico por PR. Teste do aviso: "Run workflow" com `simular_divergencia`.

---

## 2. Cloudflare — configuração atual

### 2.1 SSL
- Modo: **Full (strict)**
- Always HTTPS: **on**
- Origem Tap: certificado **Cloudflare Origin CA** em `/etc/ssl/cloudflare/tap.{pem,key}` (nginx)
- Origem Kibana (TAP-192): Origin CA em `/etc/ssl/cloudflare/kibana.{pem,key}` (nginx)

### 2.2 DNS (A/CNAME relevantes)

| Nome | Tipo | Destino | Proxy |
|---|---|---|---|
| `quivercloud.com.br` | A | `<IP público do VPS>` (VPS) | laranja |
| `www.quivercloud.com.br` | A | `<IP público do VPS>` (VPS) | laranja |
| **`tap.quivercloud.com.br`** | **A** | **`<IP público do VPS>` (VPS)** | **laranja** |
| **`kibana.quivercloud.com.br`** | **A** | **`<IP público do VPS>` (VPS)** | **laranja** (TAP-192; protegido por Access) |
| `hostingermail-a/b/c._domainkey` | CNAME | Hostinger DKIM | **cinza** (e-mail) |

**Removidos no cutover (DNS + tunnel):**  
`app`, `daybyday`, `quiver`, `plane`, `tapdev`.  
**`kibana` foi reintroduzido em 2026-11-29 (TAP-192)** com Cloudflare Access (não mais via Tunnel sem Access).

### 2.3 Tunnel Cloudflare `quiver`
- ID: `edfe96ac-3ef6-4a44-a150-765b19777f97`
- **`tap` saiu do ingress** (não usa mais tunnel)
- Ingress restante: apenas **catch-all → 404**
- Serviço Windows `Cloudflared` no PC pode existir, mas **não é necessário para o Tap**
- **Não** usar tunnel para produção do Tap daqui pra frente

### 2.4 Fluxo HTTP atual

```
Cliente → Cloudflare (HTTPS, WAF Free) → VPS :443 (só IPs Cloudflare; nginx + Origin CA)
       → 127.0.0.1:3001 (cervejaria-api)
```

Ops (ES/Kibana):

```
PC (Tailscale) → <IP Tailscale do VPS>:9200 / :5601
              → tailscale serve → 127.0.0.1 (Docker)
```

---

## 3. O que foi feito (cronológico resumido)

### 3.1 Staging no VPS
- Auth Hostinger MCP; VPS acessível.
- Banco: dump/restore do PC **sem alterar** Docker/dados locais; 38 tabelas validadas.
- App Docker: `deploy/tap-quiver/` (Dockerfile, compose, `.env.staging`).
- Validação inicial por `http://<IP público do VPS>:3001` (DNS ainda intacto).

### 3.2 Bugs corrigidos no caminho
1. **`Invalid PDV activation destination`** — `PDV_CANONICAL_ALL` exige DB em `127.0.0.1:5432/cervejaria` → `network_mode: host`.
2. **Login volta ao formulário** — cookie `Secure` em HTTP → `authCookiesShouldBeSecure()` baseado em `APP_URL` https.
3. **Logos faltando** — sync `uploads-prod` → volume `vps_uploads_data`.

### 3.3 Cutover de produção (concluído)
- nginx no VPS (80→443, proxy para `:3001`).
- Origin CA Cloudflare + SSL **Full Strict**.
- DNS `tap` **A → <IP público do VPS>** (proxy laranja); removido CNAME do tunnel.
- `APP_URL` / `CORS_ORIGIN` = `https://tap.quivercloud.com.br`.
- Porta `3001` removida do firewall público.
- Watchdog local: tarefas **QuiverTap-AtLogon** e **QuiverTap-AtStartup** excluídas.
- Cloudflared de prod do Tap desnecessário; teste com **PC desligado** OK.

### 3.4 Elasticsearch / Kibana + Tailscale (+ Access TAP-192)
- Stack com **bind localhost** (`127.0.0.1:9200/5601`); firewall fecha essas portas na internet.
- Tailscale no PC + VPS; `tailscale serve --tcp` para `:9200` e `:5601` (só tailnet) — break-glass.
- App no VPS alcança ES em `http://127.0.0.1:9200` (host network).
- **Kibana público (TAP-192):** DNS `kibana.quivercloud.com.br` (proxy laranja) → Cloudflare Access (OTP e-mail, allowlist) → nginx → `127.0.0.1:5601`. `SERVER_PUBLICBASEURL=https://kibana.quivercloud.com.br`. **Sem** vhost/DNS para Elasticsearch.
- Script auxiliar local (opcional): `deploy/tap-quiver/tunnel-elastic.ps1` (SSH tunnel) — **preferir Tailscale** ou Access para Kibana.

### 3.5 Hardening de segurança (concluído nesta sessão)
| Ação | Detalhe |
|---|---|
| SSH | Porta 22 **fechada** na internet; admin via Tailscale `<IP Tailscale do VPS>` |
| Segredos | Rotacionados no VPS: `JWT_SECRET`, senha Postgres `cervejaria`, senha `elastic` |
| Tunnel residual | Removidos DNS/ingress de hosts locais não usados |
| Cookies / HTTPS | `APP_URL` https → cookies Secure + HSTS coerentes |

**Onde estão os segredos:** apenas no VPS  
`/opt/quiver-tap/deploy/tap-quiver/.env.staging`  
(e espelho ES em `/docker/elasticsearch-kibana/.env` se aplicável).  
**Não** versionar. Sessões de usuário foram invalidadas na rotação do JWT (re-login necessário).

---

## 4. Postura de segurança — auditoria (2026-10-24, 2ª rodada)

### 4.1 Já ok / corrigido nesta rodada

| Item | Estado |
|---|---|
| Cloudflare SSL Full Strict + Always HTTPS | ok |
| Min TLS Cloudflare | **subido para 1.2** (+ TLS 1.3 on) |
| HSTS na borda Cloudflare | **habilitado** (1 ano, includeSubDomains) |
| Firewall Hostinger | 80/443 só para faixas Cloudflare + ICMP · 22/3001/5432/9200/5601 fechados na internet |
| API `:3001` | bind `0.0.0.0` (host network; o httpcheck do collector chega pelo gateway da bridge Docker) · **inalcançável da internet** pelo firewall |
| Credenciais Elastic | collector e poller com chaves só de escrita/leitura do próprio escopo; PC com chave somente leitura + usuário `quiver-obs-admin` (sem `manage_security`) para mutações confirmadas; superusuário `elastic` só no VPS · papéis em `deploy/observability/roles/`, rotação por `scripts/observability/rotate-prd-credentials.ps1 -ConfirmPrd` |
| `.env.staging` permissões | **600** (antes 666 — corrigido) |
| SSH senha | **PasswordAuthentication no** · root só com chave |
| SSH público | timeout (fechado no firewall) |
| JWT / APP_URL https | ok após rotação |
| ES | localhost + Tailscale Serve (nunca público) |
| Kibana | localhost + Tailscale Serve **e** HTTPS público só com Cloudflare Access (TAP-192) |
| Backup diário 01:00 BRT · 30 dumps **locais** | ok |
| Off-site OneDrive via rclone (`OFFSITE_ENABLED=1`) | **ok** (comprovado 2026-10-24: log `OFFSITE ok`) |
| Headers app (Helmet) | HSTS/XFO/nosniff presentes na origem |

### 4.2 Riscos / itens ainda em aberto

| Prioridade | Item | Por quê | Ação sugerida |
|---|---|---|---|
| ~~Alta~~ | ~~Cloudflared no PC~~ | ~~Resolvido 2026-10-24~~ | Serviço **desinstalado**; tunnel down |
| ~~Alta~~ | ~~Chaves SSH~~ | ~~Resolvido / intencional~~ | (1) humana GitHub (2) agente Cursor `~/.ssh/quiver-vps/cursor-agent` · alias `ssh quiver-vps` |
| ~~Média~~ | ~~Backups só no disco do VPS / sem off-site~~ | ~~Resolvido 2026-10-24~~ | rclone → OneDrive `…/Backup banco/PRD` no mesmo cron; **não** relistar como pendência |
| Baixa | ~~Restore nunca ensaiado~~ ensaiado em 2026-10-26 (TAP-129) | Falta só restaurar o arquivo do OneDrive em si | Repetir com o dump off-site quando for conveniente |
| ~~Média~~ | ~~ES container `unhealthy`~~ | ~~Resolvido~~ | Healthcheck usava senha antiga no env do container; recreate alinhou `ELASTIC_PASSWORD` → **healthy** / cluster **green** |
| ~~Média~~ | ~~QuiverTap-ProdBackup no PC~~ | ~~Resolvido~~ | Tarefa excluída pelo usuário (2026-10-24) |
| Baixa | Secret store | `.env` em arquivo no disco | Migrar para vault/Hostinger secrets no CD |
| Baixa | WAF rules custom | Plano Free = proteção genérica | Regras se aparecer abuso/bot |
| Baixa | Apex `2.57.91.91` | Fora do Tap | Revisar à parte |
| Info | DKIM cinza | Só e-mail | Manter |

DKIM cinza (`hostingermail-*._domainkey`) é **só e-mail** (envio/autenticidade). Recebimento depende dos MX Hostinger — intactos.

---

## 5. Diagnóstico de maturidade CI/CD

### 5.1 Modelo de qualidade (dois gates — não são rivais)

| Peça | Onde | Papel **atual** |
|---|---|---|
| **CI remoto (obrigatório no merge)** | `.github/workflows/ci.yml` → job `build-and-unit` | Branch protection em `main` exige este check verde. **Supersede** a decisão antiga TAP-116 (“Actions desligado”) |
| **CI local (complementar)** | `npm run ci` | Suite mais larga no Windows (Pester, ops-panel, etc.) + atestado para tooling legado. **Não** substitui o Actions |
| Atestado | `deploy/.local-ci-attestation.json` | Ainda usado pelo `deploy.ps1` Windows **legado** |
| Deploy Windows | `scripts/prod/deploy.ps1` / `deploy.cmd` | **Legado** — **não** publica mais o Tap público (PRD = VPS) |
| Fluxo Git | `CONTRIBUTING.md` | Deve refletir Actions on; se o clone local disser “Actions desligado”, está **desatualizado** — confiar em `origin/main` |

**Para o Codex:** não diga que “o projeto decidiu manter só CI local”. A decisão vigente é **híbrida**: Actions obriga merge; `npm run ci` continua recomendado no dia a dia / legado.

### 5.2 Lacunas de plataforma (restantes)

| Lacuna | Evidência |
|---|---|
| Rollback intencional não ensaiado | Esteira por SHA existe (§7.1); rollback automático em falha de deploy existe |
| Sem push para registry | build no runner (`push: false`); tag `quiver-tap-api:<SHA>` |
| Restore drill | dumps locais + OneDrive **OK**; restore de `pg_dump` de PRD ensaiado em 2026-10-26 (TAP-129) |
| OTEL no VPS | ligado: EDOT na API + collector PRD → `*.otel-prd` |

**Não listar aqui:** off-site OneDrive do Postgres (já feito — ver checklist canônico no topo).

### 5.3 Notas (1–5) — atualizadas pós-CI remoto

| Dimensão | Antes | Agora | Comentário |
|---|---|---|---|
| Qualidade / gates locais | 4 | **4** | Intactos (`npm run ci` + atestado) |
| Processo Git / PR | 3 | **4** | PR obrigatório + check `build-and-unit` em `main` |
| CI remoto | veio 1 | **4** | Actions Free; Prisma com `working-directory: backend` + `npx prisma generate` |
| CD / promoção a prod | 2 | **4** | Esteira "Deploy PRD (VPS)" ativa desde 2026-10-26: aprovação humana, backup, ensaio de migrations, smoke e rollback automático (§7.1) |
| Infra portable / runtime | 2 | **4** | App+DB Docker no VPS = runtime oficial |
| DR / multi-env | 2 | **4** | Backup cron 01:00 BRT + offsite OneDrive; restore ensaiado (TAP-129) |

**Síntese:** o SPOF do notebook para **servir** produção foi eliminado. CI remoto e proteção de `main` estão ativos. A publicação no VPS é pela esteira com aprovação humana (§7.1), ativa desde 2026-10-26.

### 5.4 Definição de pronto (plataforma ~4)

- [x] `tap.quivercloud.com.br` no VPS com HTTPS; PC não serve prod  
- [x] `:3001` não pública; SSH restrito  
- [x] Todo PR em `main` exige CI verde no GitHub (`build-and-unit`)  
- [x] Todo deploy de prod vem de imagem tagueada com SHA de `main` (esteira "Deploy PRD (VPS)", §7.1)  
- [x] Smoke automático no VPS antes de concluir o deploy (`/api/ready` + `releaseSha`, com rollback)  
- [x] Backup DB no VPS agendado (30 dumps + rclone OneDrive) · [x] restore ensaiado (TAP-129)  
- [ ] Rollback de app (imagem n-1) documentado e testado  

---

## 6. Como o CI/CD muda (alvo)

### 6.1 Fluxo legado (PC) — desativado para prod pública

```
branch → PR → CI local → merge main
  → no PC: prod:deploy → Node :3001 → Tunnel Cloudflare
```

### 6.2 Fluxo atual / alvo

```
# Já vigente no merge:
branch → PR → CI remoto obrigatório (build-and-unit) → merge main
# Promote PRD (esteira §7.1, ativa desde 2026-10-26):
  → build imagem Docker (tag = SHA) → (opcional GHCR)
  → deploy VPS: backup DB → migrate → compose up → smoke
  → PC só DEV
```

`npm run ci` local continua **recomendado** antes do push; o **bloqueio** do botão de merge é o Actions.

### 6.3 Preservar vs substituir

| Preservar | Substituir / evoluir |
|---|---|
| Gates + confirmação humana | `prod:deploy` Windows como publisher |
| Suite `npm run ci` | Atestado só local → check GitHub |
| `PDV_CANONICAL_ALL` + DB `127.0.0.1:5432` | Continua (host network) |
| `authCookiesShouldBeSecure` / HTTPS | Já em produção com `https://tap...` |
| Watchdog Windows | Docker restart + healthcheck (+ opcional systemd) |

---

## 7. Roadmap CI/CD

### Fase A — CI remoto — **FEITA**
1. [x] Repo **público** (`filipedsn/cervejaria`) para Actions Free + branch protection.  
2. [x] `ci.yml` em push/PR/`workflow_dispatch` — job **`build-and-unit`** (Node 24, npm ci root/backend/frontend, `prisma generate` no backend, unit, build FE/BE).  
3. [x] Branch protection em `main`: PR obrigatório + status check `build-and-unit`; sem push direto.  
4. [x] Atestado local (`npm run ci`) permanece como complemento no fluxo Windows legado.

### Fase B — CD para o VPS — **FEITA** (2026-10-26)
1. [x] Esteira "Deploy PRD (VPS)" — CI + build por SHA + aprovação no environment `production` + deploy via Tailscale (TAP-126, §7.1).  
2. [x] **Ativar** — policy `tag:ci` + OAuth Tailscale + 1º deploy aprovado (§7.1.B/C) — 2026-10-26.  
3. [x] Endurecer: backup Postgres antes do recreate · migrations com guard + ensaio em cópia da PRD + `prisma migrate deploy` (§7.1.G) · `RELEASE_SHA` a cada deploy · rollback automático para a imagem anterior. (opcional) GHCR.  
4. [x] Secrets de app só no VPS (Actions só tem Tailscale + chave SSH do CI).

### Fase C — Cutover — **FEITA**
1. [x] HTTPS + Cloudflare proxy  
2. [x] `APP_URL`/`CORS` https  
3. [x] DNS `tap` → VPS; tunnel do `tap` removido  
4. [x] Watchdog de prod Windows removido (AtLogon/AtStartup)  
5. [x] Firewall: sem `:3001` / sem `:22` públicos  

### Fase D — Operação
1. [x] Backup Postgres no VPS (cron 01:00 BRT, 30 dumps) + rclone OneDrive PRD.  
2. [x] Restore ensaiado (2026-10-26, TAP-129).  
3. [x] Alertas no Telegram (bot `@Tap_Quiver_Bot`, desde 2026-11-01), em três camadas independentes:
   - **Kibana PRD** (catálogo em `backend/scripts/obs/kibana-alerts.ts`: health check, VPS, erros técnicos e funcionais, caixa, backup, segurança, batimento) → índice `quiver-tap-alert-events` → `quiver-tap-alert-poller` → Telegram. Regras e ações aplicadas por `backend/scripts/obs/kibana-alerts-apply.ts` (TAP-209). **"Processado" não é "entregue":** o `docker-compose.alerts.yml` força `OBS_ALERT_TELEGRAM_DRY_RUN=false` (o `.env.alert-poller` de PRD nasceu do exemplo antigo, em modo de teste, e os alertas eram marcados como processados sem chegar a ninguém). O poller grava em cada evento o campo `delivery` (`sent`, `dry-run`, `not-sent`, `abandoned`…), informa `telegramMode` no health e no log de início e manda uma vez "Alertas no ar — Telegram ligado" quando passa a entregar. Runbook: `docs/observability/ALERTAS.md`.
   - **Support Analyst** (contêiner `quiver-tap-support-analyst` no VPS desde TAP-171; `docker-compose.analyst.yml`, rede do Elastic, teto 256 MB; chaves `quiver-support-analyst-prd-vps` só leitura e `quiver-support-analyst-heartbeat-prd-vps` só escrita, criadas no próprio VPS): site visto de fora, Elastic inacessível/chave recusada, telemetria parada, surto de erros e **caminho de alertas parado** (`alert-path-unhealthy`, lê o estado do poller no `docker_state`). Manda direto ao Telegram, sem passar pelo poller. Também avisa `[CAIXA]` a cada abertura/fechamento do caixa da operação, com empresa, unidade, operador e horário (cota própria) — TAP-174. O `deploy-prd.sh` monta e recria o contêiner quando `.env.support-analyst` existe (falha nele não derruba a publicação). Grava um batimento por ciclo; a regra `quiver-tap-analyst-heartbeat-missing-prd` avisa uma vez quando ele some por 15 min — TAP-169. A queda do VPS inteiro fica com o monitor externo do GitHub. O agente PRD foi removido do PC em 2026-11-02 (tarefa apagada, chaves do PC revogadas; os scripts recusam watch PRD no PC); a `jornada` PRD roda no contêiner via `scripts/support-analyst/jornada-prd.ps1` (SSH + `docker exec`); no PC ficam só o analista contra a DEV e a IA local.
   - **Latência:** `quiver-tap-api-latency-p95-prd` (ES|QL nos spans de servidor): p95 > 1 s em 15 min com ≥ 20 requisições; base de 7 dias em 01/11: p95 26 ms, pior janela 53 ms — TAP-168.
   - **Monitor externo** (`.github/workflows/uptime-external.yml`, GitHub Actions a cada 5 min): `/api/ready` público; Telegram só na mudança de estado. Cobre VPS inteiro fora com o PC desligado. Teste manual: *Run workflow* com `teste_telegram`.
4. [x] Rollback: automático no `deploy-prd.sh` (imagem `quiver-tap-api:rollback` se falhar depois do sync) e manual pela esteira com um SHA antigo da `main` (painel Ops).  
5. [x] EDOT collector PRD ativo (logs do host, traces a 100%); Elastic PRD 9.5.5 desde 2026-11-01; memória limitada (TAP-170): Elasticsearch com heap 1 GB e teto de container 2 GB, Kibana com heap do Node 1 GB e teto 1,5 GB (heap vivo medido ~200 MB; um OOM aparece como reinício de container no alerta `container-restart`); repositório de snapshot `quiver-fs` em disco (`docs/observability/upgrade-elastic-9.md`).

```mermaid
flowchart LR
  feat[feat/fix branch] --> pr[Pull Request]
  pr --> gha[GitHub Actions CI]
  gha -->|verde + review| main[main]
  main --> img[Build image SHA]
  img --> vps[Deploy VPS]
  vps --> smoke[Smoke /api/ready]
  smoke --> pub["https://tap.quivercloud.com.br"]
```

### 7.1 Esteira de deploy PRD (TAP-126)

> **Audiência:** Codex/humano com acesso ao GitHub `filipedsn/cervejaria`, admin Tailscale e SSH no VPS via Tailscale.  
> **Regra:** nada chega ao VPS sem **aprovação humana** no environment `production` do GitHub. A porta 22 continua fechada na internet.

#### A. Como funciona

```
push na main (ou "Run workflow" manual)
  → resolve-sha  (SHA precisa pertencer à main; lista migrations PRD → SHA no resumo)
  → ci / build-and-unit  (mesmo ci.yml do PR, no SHA exato; migrations do zero + drift)
  → docker-build-sha     (valida as imagens api e migrator)
  → deploy-prd  ⏸ aguarda "Review deployments → Approve" (required reviewer)
       → runner entra na tailnet como tag:ci
       → ssh com chave exclusiva do CI → forced command deploy-gate.sh
       → deploy-prd.sh (da origin/main) no VPS
  → smoke público https://tap.quivercloud.com.br/api/health (releaseSha = SHA)
```

| Artefato | Path | Papel |
|---|---|---|
| Workflow | `.github/workflows/deploy-vps.yml` ("Deploy PRD (VPS)") | push na `main` + `workflow_dispatch` (input `sha` opcional = rollback; `allow_destructive` = autoriza migration destrutiva) |
| CI reutilizado | `.github/workflows/ci.yml` (`workflow_call`, input `ref`) | mesmo gate do merge |
| Gate SSH | `deploy/tap-quiver/deploy-gate.sh` → instalado em `/usr/local/sbin/quiver-tap-deploy-gate` | a chave do CI só executa `deploy <sha> [modo] [allow-destructive]` ou `status`; sem shell |
| Deploy remoto | `deploy/tap-quiver/deploy-prd.sh` (sempre a versão da `origin/main`) | procedimento abaixo |
| Guard de migrations | `deploy/tap-quiver/migration-guard.sh` | lista migrations entre dois SHAs; marca SQL destrutivo e migration alterada |
| Imagem migrator | `Dockerfile` target `migrator` + serviço `migrator` (profile `tools`) no compose | Prisma CLI + migrations do mesmo SHA; só roda via `compose run --rm` |
| Baseline de drift | `backend/prisma/known-drift.sql` | divergência histórica schema × migrations aceita pelo CI |
| Histórico | `/var/log/quiver-tap-deploy.log` no VPS | uma linha por deploy (`ok`, `rolled-back`, …) |
| Painel Ops (TAP-127) | `ops-panel/` no PC, `npm run ops:open` → `http://127.0.0.1:3099` | estado de Git, DEV, esteira e PRD numa tela; merge de PR com CI verde, aprovar/rejeitar o deploy pendente e disparar a esteira para um SHA da `main` (rollback), sempre com confirmação; usa o `gh` logado no PC |
| Relatório só leitura | `deploy/tap-quiver/ops-report.sh` → `/usr/local/sbin/quiver-tap-ops-report` | forced command de uma chave SSH própria do painel (`OPS_VPS_SSH_HOST`); imprime JSON (container, banco, disco, último backup, histórico de deploy) e não altera nada. Opcional: sem ele o cartão PRD usa só os endpoints públicos |
| Cópia do banco PRD→DEV (TAP-129) | `deploy/tap-quiver/prd-dump.sh` → `/usr/local/sbin/quiver-tap-prd-dump`; no PC `scripts/dev/copy-prd-to-dev.ps1` (botão "Copiar o banco do site", confirmação digitando COPIAR) | forced command de **outra** chave SSH dedicada (`restrict`, `from=` Tailscale, alias `quiver-vps-dump`): escreve só um `pg_dump -Fc` no stdout, sem arquivo no VPS, segurando o lock do deploy. O PC guarda backup do DEV, recria `cervejaria_dev`, restaura, apaga push subscriptions e desliga o SMTP (remove `passEnc`, `appUrl` → localhost), roda migrations e religa o DEV; o arquivo de PRD é apagado no fim. Revogar = remover a linha `quiver-tap-prd-dump` do `authorized_keys` |
| Backups do banco no painel (TAP-134) | lista: `ops-report.sh` (campo `backups`, com o sha256 de cada dump); baixar/apagar: `deploy/tap-quiver/backup-files.sh` → `/usr/local/sbin/quiver-tap-backup-files`; no PC `ops-panel/src/backups.mjs` (`OPS_BACKUP_SSH_HOST`) | forced command de uma terceira chave SSH dedicada (`restrict`, `from=` Tailscale, alias `quiver-vps-backups`): só `get <nome>` (arquivo no stdout; o PC grava em Downloads só depois de conferir o sha256) e `delete <nome>` para nomes `PREFIX-*.dump/.sql` de `BACKUP_DIR`. Apagar segura o lock do deploy, recusa o mais recente e mantém no mínimo 3; não toca a cópia off-site. Confirmação no painel digitando o nome do arquivo. Revogar = remover a linha `quiver-tap-backup-files` do `authorized_keys` |
| Crons de manutenção (TAP-158 / TAP-178) | templates em `deploy/tap-quiver/cron.d/*` (bootstrap); runtime em `/etc/cron.d/` (`root`, mode 644, LF). Lista no Ops: campo `schedules` do `ops-report.sh`. Ligar/desligar/horário: `deploy/tap-quiver/cron-manage.sh` → `/usr/local/sbin/quiver-tap-cron-manage`; no PC `ops-panel` (`OPS_CRON_SSH_HOST`) | O VPS está em **UTC** e o cron do Ubuntu **ignora `CRON_TZ`**: horários nos arquivos são UTC (BRT = UTC−3). Defaults: `quiver-tap-backup` = 01:00 BRT; `quiver-tap-backup-uploads` = 01:15 BRT (volume de uploads, mesmo `backup-postgres.env` e mesma pasta off-site, rotação separada pelo prefixo); `docker-image-prune` = 02:23 BRT (só imagens sem tag); `docker-builder-prune` = quarta 04:00 BRT; `quiver-tap-docker-state` e `quiver-tap-host-net` = a cada minuto. Desligar no Ops = renomear para `<id>.disabled` (Ubuntu ignora nomes com `.` em `cron.d`). Desde 2026-12-06 o `deploy-prd.sh` **instala os crons do catálogo que faltam** (nem `<id>` nem `<id>.disabled` em `/etc/cron.d/`), a partir dos modelos do repo; **nunca sobrescreve** um cron existente, então horário trocado e cron desligado no Ops continuam valendo e o runtime pode divergir do modelo. Script chamado pelo cron precisa estar executável no git (teste `ops-deploy-contract.test.ts`). Forced command: chave dedicada `restrict,from=` Tailscale, alias `quiver-vps-cron`. Instalação: [docs/ops/cron-manage-ops.md](ops/cron-manage-ops.md) |
| Acessos ao Kibana no painel (TAP-209) | `deploy/tap-quiver/kibana-access.py` → `/usr/local/sbin/quiver-tap-kibana-access`; no PC `ops-panel/src/access.mjs` (`OPS_ACCESS_SSH_HOST`) | Instalado em 2026-12-21 (alias `quiver-vps-acessos`). Forced command de chave dedicada (`restrict`, `from=` Tailscale): só `list`, `grant`, `role`, `reset-password` e `revoke`. Grava o e-mail no grupo do Cloudflare Access e o usuário nativo do Kibana (`viewer` ou `editor`; nunca `superuser`). Token da Cloudflare em `/etc/quiver-tap/kibana-access.env` (root, 600), vence em 2027-12-21. Contas criadas fora do painel são intocáveis. Guia: [docs/ops/kibana-access-ops.md](ops/kibana-access-ops.md) |
| Versão do DEV pelo painel (TAP-136) | `scripts/dev/switch-dev-code.ps1` (chamado pelo painel e por `sync-dev-main.ps1`) | só no PC; não toca VPS nem a esteira. O DEV continua rodando da pasta canônica do projeto (nenhuma outra pasta é criada); o script troca a versão dessa pasta, que precisa estar sem alterações versionadas: "Testar o PR" (head de PR com `build-and-unit` verde, antes de aceitar, em `detached HEAD`), "Igualar ao site" (`releaseSha` público de PRD, que precisa estar na `main`; banco do site opcional via `copy-prd-to-dev.ps1`) e "Trazer a versão oficial" (volta para a `main` com `origin/main`; só aparece quando a `main` difere do site, senão "Igualar ao site" faz o mesmo). `deploy/runtime/dev-code.json` diz qual versão está no DEV e por quê. No trilho do painel, a etapa "Ambiente de testes" fica entre "Em revisão (PR)" e "Testes e montagem" para PRs que mexem em `backend/` ou `frontend/`; código fora da `main` aparece como `V<base>+<n>` |

**`deploy-prd.sh` (ordem):** lock (`flock`) → SHA ∈ `main` (e, no modo `head-only`, = HEAD da main) → **guard de migrations** desde o `RELEASE_SHA` atual (destrutiva sem `allow-destructive` ou migration alterada = recusa, código 6, nada muda) → **backup Postgres** (`backup-postgres.sh`, mesmo do cron, inclui off-site) → imagem atual vira `quiver-tap-api:rollback` → `git checkout` em `/opt/cervejaria-git` + `rsync --delete` para `/opt/quiver-tap` **preservando** `.env.staging`, `.env.observability`, `.env.alert-poller`, `backup-postgres.env*` e `backups/` (o `backup-postgres.sh` é versionado desde TAP-164) → `RELEASE_SHA` → `docker compose build api` (tag `:<sha>`) → **se houver migrations:** build do `migrator` → **ensaio** (restaura o backup recém-feito num Postgres descartável em `127.0.0.1:55432` e roda `prisma migrate deploy` nele; o contêiner sai com o volume, `docker rm -f -v`) → `prisma migrate deploy` em PRD → **collector** (TAP-209): se o sha256 de `otel-collector-config.prd.yml` + `otel-apm-gateway-config.prd.yml` mudou desde o último deploy (marca em `/var/lib/quiver-tap/collector-config.sha256`) e as duas configs passam no `validate`, recria primeiro o gateway de APM (`edot-apm-gateway`, EDOT só de traces; confere que segue de pé após 10 s) e depois o `edot-collector`; senão mantém o atual e só avisa no log → `up -d --no-build --force-recreate api` → espera `/api/ready` + `releaseSha` → recria o alert poller → **instala os crons do catálogo que faltam** (sem sobrescrever; falha só avisa) → support analyst. **Falha depois do sync = rollback automático** do código/imagem; o schema não é revertido (§7.1.G). Mantém as 5 últimas imagens `:<sha>` de api e migrator.

**Modos:** push na main = `head-only` (se um run antigo for aprovado depois de um merge mais novo, ele é ignorado com aviso — o run mais novo publica o HEAD). `workflow_dispatch` com `sha` = `allow-older` (rollback intencional).

**Push sem efeito em runtime (TAP-166):** o `paths-ignore` do workflow não abre run quando o push só altera `docs/**`, `*.md`, `.cursor/**` ou os workflows `ci.yml`, `uptime-external.yml` e `cloudflare-ips.yml`. No `head-only`, o `deploy-prd.sh` aceita publicar um SHA atrás do HEAD quando os commits à frente só tocam esses caminhos (a mesma lista em `NO_RUNTIME_PATHS`; mudou uma, mude a outra). `deploy/**` e `scripts/**` nunca entram na lista: o deploy sincroniza esses diretórios no VPS.

**DEV antes de PRD:** a esteira não publica o DEV (que é o PC). Só aprove o deploy depois de validar o mesmo SHA no DEV local (`:3002`/`:5202`).

#### B. Configuração (uma vez)

| Item | Onde | Estado |
|---|---|---|
| Environment `production` com required reviewer `filipedsn`, só branch `main` | GitHub → Settings → Environments | ver §7.1.C |
| Secret `VPS_SSH_KEY` (privada ed25519 só do CI) | environment `production` | ver §7.1.C |
| Secret `VPS_TAILSCALE_IP` | environment `production` | ver §7.1.C |
| Variable `VPS_SSH_HOST_KEY` (`ssh-ed25519 AAAA…` do VPS, host key fixada) | environment `production` | ver §7.1.C |
| Pública do CI em `/root/.ssh/authorized_keys` com `restrict,command="/usr/local/sbin/quiver-tap-deploy-gate"` | VPS | ver §7.1.C |
| Gate instalado em `/usr/local/sbin/quiver-tap-deploy-gate` (copiado da `origin/main`) | VPS | ver §7.1.C |
| `tagOwners` com `tag:ci` (acesso à porta 22 do VPS vem do grant da policy) | Tailscale admin → Access controls | ok |
| OAuth client `github-actions-tap-deploy` (scope `auth_keys`, tag `tag:ci`) → secrets `TS_OAUTH_CLIENT_ID` / `TS_OAUTH_SECRET` | Tailscale admin → Settings → Trust credentials; environment `production` | ok |

A policy do tailnet ainda é a padrão (grant `*` → `*`), então só foi preciso declarar o `tag:ci`:

```json
"tagOwners": { "tag:ci": ["autogroup:admin"] },
```

Se a policy for restringida no futuro, manter um grant `{ "src": ["tag:ci"], "dst": ["<IP Tailscale do VPS>"], "ip": ["tcp:22"] }` para a esteira continuar funcionando.

Secrets do app (`.env.staging`, senhas DB/JWT/Elastic) **nunca** vão para o GitHub — o Actions só tem Tailscale + chave SSH do CI + IP + host key.

#### C. Status da ativação

- [x] Environment `production` + secrets/variable SSH + gate e chave no VPS  
- [x] Policy `tag:ci` + OAuth client Tailscale  
- [x] 1º deploy aprovado e verde — 2026-10-26, `12ea58d8` (inclui #125 e #127), anterior `4a2988ee`, 0 migrations, `result=ok`

#### D. Operação do dia a dia

1. Merge do PR na `main` → abre um run "Deploy PRD (VPS)" que para em **Waiting for review**.  
2. Validar o mesmo SHA no DEV local.  
3. GitHub → Actions → run → **Review deployments** → `production` → **Approve and deploy** (ou **Reject**).  
4. O run termina com o resumo (SHA publicado + smoke público).

Rollback: Actions → "Deploy PRD (VPS)" → **Run workflow** com `sha` = commit bom da `main` → aprovar.  
CLI: `gh workflow run "Deploy PRD (VPS)" --repo filipedsn/cervejaria -f sha=<sha40>`.

Emergência sem GitHub/Tailscale do runner (SSH humano via Tailscale):  
`git -C /opt/cervejaria-git fetch origin main && bash <(git -C /opt/cervejaria-git show origin/main:deploy/tap-quiver/deploy-prd.sh) <sha40> allow-older`

#### E. Limites conhecidos

- Migrations rodam **antes** do recreate, com a API antiga no ar: só funciona com expand/contract (§7.1.G).
- Schema não tem rollback automático; o ponto de restauração é o backup do início do deploy.
- Downtime de segundos no `force-recreate` (container único).
- Imagem é construída no VPS (sem registry). GHCR continua opcional.

#### F. Proibições

- Reabrir porta **22** no firewall Hostinger.  
- Colocar `.env.staging`, senhas ou chave privada no git ou em log do Actions.  
- Remover o required reviewer do environment `production` ou o forced command da chave do CI.  
- Usar o IP público no SSH do deploy.

#### G. Migrations Prisma

**Regra expand/contract.** A migration roda enquanto a versão anterior da API ainda atende, e um rollback de código volta a API antiga sobre o schema novo. Então toda migration precisa ser compatível com o código anterior:

1. **Expand** (deploy normal): só adiciona — tabela, coluna nullable ou com default, índice, FK. Código novo passa a usar.
2. **Contract** (deploy separado, depois que nenhum código usa o legado): `DROP`, `RENAME`, mudança de tipo, `SET NOT NULL`, `DELETE`/`TRUNCATE`. O guard marca isso como destrutivo; publicar só via **Run workflow** com `allow_destructive` marcado, após revisar o SQL no resumo do `resolve-sha`.
3. Migration já publicada **nunca** é editada nem removida (guard recusa). Corrigir = nova migration.

**Onde cada coisa é checada:**

| Etapa | O que garante |
|---|---|
| PR (`build-and-unit`) | todas as migrations aplicam do zero em Postgres 16; `schema.prisma` não diverge das migrations além de `known-drift.sql` |
| `resolve-sha` | lista no resumo as migrations entre o `releaseSha` público e o candidato; falha cedo se destrutiva sem `allow_destructive` |
| VPS (`deploy-prd.sh`) | repete o guard contra o `RELEASE_SHA` real; ensaia na cópia recém-feita da PRD; só então `migrate deploy` em PRD |

**DEV primeiro:** os scripts de release do DEV não aplicam migrations. Rodar `npm run db:migrate` (ou `prisma migrate deploy`) no DEV local e validar antes de aprovar o deploy de PRD.

**`known-drift.sql`:** constraints/índices criados só em SQL nas migrations antigas fazem `prisma migrate diff` não sair vazio. O CI compara com esse baseline; diferença nova = migration faltando (ou `schema.prisma` esquecido). Para regenerar, num Postgres vazio com as migrations aplicadas: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > prisma/known-drift.sql` (LF, sem BOM).

**Se o deploy falhar depois do `migrate deploy`:** o código volta sozinho; o log avisa que o schema ficou migrado. Conferir `docker compose --profile tools run --rm -T migrator npx --no-install prisma migrate status` no VPS. Migration com falha no meio: corrigir com nova migration ou `prisma migrate resolve`; em último caso restaurar o backup do início do deploy (perde escritas posteriores — decisão humana).

---

## 8. Restrições de produto (não negociáveis)

1. `PDV_CANONICAL_ALL=1` + production → `DATABASE_URL` host ∈ `{localhost,127.0.0.1,[::1]}`, porta 5432, DB `cervejaria`.
2. Cookies Secure apenas em HTTPS (`authCookiesShouldBeSecure` / `APP_URL`).
3. Deploy prod exige confirmação humana explícita (skills).
4. Migrations: sem rollback automático de schema — backup antes obrigatório; expand/contract (§7.1.G).
5. **Elasticsearch nunca** expor na internet pública (só `127.0.0.1:9200` + Tailscale). **Kibana** pode ser público **somente** em `https://kibana.quivercloud.com.br` atrás de **Cloudflare Access** (MFA/OTP + allowlist) + login nativo do Kibana; porta `:5601` permanece fechada na internet (nginx → localhost). Break-glass: Tailscale.
6. SSH admin **via Tailscale**; não reabrir `:22` “any” sem necessidade.
7. **Segregação Dev/PRD (§0.1):** app/DB/Elastic de DEV no PC; app/DB/Elastic de PRD no VPS. Clusters Elastic **não** são compartilhados. Não cruzar URLs nem credenciais entre mundos.
8. **Não** voltar a servir o Tap público a partir do PC (tunnel/watchdog de prod).

---

## 9. Inventário técnico do VPS (paths)

> Paths abaixo são para **ops autenticado** (SSH Tailscale). Em chat/resumo externo: diga “env e rclone só no VPS” — **não** espelhe a tabela inteira.

| Recurso | Detalhe |
|---|---|
| Código | `/opt/quiver-tap` |
| Compose app | `/opt/quiver-tap/deploy/tap-quiver/` |
| Env app | `/opt/quiver-tap/deploy/tap-quiver/.env.staging` (**600**; fora do git) |
| nginx site | `/etc/nginx/sites-available/tap.quivercloud.com.br` |
| Origin cert | `/etc/ssl/cloudflare/tap.pem` + `tap.key` |
| Backups Postgres | Dumps locais + cron 01:00 BRT + **off-site rclone OneDrive** (feito). Config/credencial **só no VPS** (`backup-postgres.env`, `rclone.conf` mode 600). Log: `…/backups/logs/`. Cada execução grava status JSON em `/var/log/quiver-backup-status.log` → collector (`logs-backup_status.otel-infra`) → regras `quiver-tap-backup-failed-prd` (falha nas últimas 26 h) e `quiver-tap-backup-missing-prd` (nenhum sucesso em 26 h) → Telegram. O backup do volume de uploads (`backup-uploads.sh`, cron `quiver-tap-backup-uploads`) grava no mesmo log com `job=uploads_backup` (regras `backup-uploads-failed/missing`) |
| Snapshots Elasticsearch | SLM `quiver-daily-prd` (`deploy/observability/slm-policy-prd.json`): diário 06:30 UTC no repositório `quiver-fs`, 14 dias (mín. 3, máx. 14); conferido no `diagnose-prd.ps1` (SLM-01). Mesmo disco do VPS: protege contra erro/corrupção de índice, não contra perda do VPS (dados de observabilidade, não de negócio) |
| DB | container `cervejaria-db` · project Banco de Dados |
| API | container `cervejaria-api` · host network · health `:3001` |
| ES/Kibana | `/docker/elasticsearch-kibana/` · ports `127.0.0.1:9200/5601` · `SERVER_PUBLICBASEURL=https://kibana.quivercloud.com.br` |
| nginx Kibana | `/etc/nginx/sites-available/kibana.quivercloud.com.br` (template no repo: `deploy/tap-quiver/nginx/`) · Origin CA `kibana.{pem,key}` |
| URL pública | App `https://tap.quivercloud.com.br` · Kibana `https://kibana.quivercloud.com.br` (Access) |
| Diffs cookie/HSTS | `security-config.ts`, `session.ts`, `cliente-session.ts`, `public.ts`, `app.ts` |

### Acesso ops (para humanos / agentes)

| Destino | Como |
|---|---|
| App | https://tap.quivercloud.com.br |
| Kibana (ops diário) | https://kibana.quivercloud.com.br — Cloudflare Access (OTP e-mail, grupo de acesso gerido no painel Ops) + login Kibana (usuário próprio ou `quiver-obs-admin`; `elastic` = break-glass) |
| SSH (humano) | chave GitHub `filipedsn@…` · Tailscale ligado · `ssh root@<IP Tailscale do VPS>` |
| SSH (Cursor/agente) | chave `~/.ssh/quiver-vps/cursor-agent` · alias `ssh quiver-vps` · Tailscale ligado |
| Elasticsearch | `http://<IP Tailscale do VPS>:9200` (credencial no `.env` do VPS) — **nunca** DNS/nginx público |
| Kibana (break-glass) | `http://<IP Tailscale do VPS>:5601` via Tailscale |

---

## 10. Acesso admin, chaves SSH e recuperação (explícito)

### 10.1 Modelo (o que cada peça faz)

| Peça | Função | Sem ela… |
|---|---|---|
| **Tailscale** | Rede privada PC ↔ VPS (`100.x`) | Não alcança SSH nem ES/Kibana (porta 22 pública está **fechada**) |
| **Chave SSH privada** | Prova identidade no `sshd` (senha SSH **desligada**) | Tailscale sozinho não basta para shell root |
| **Senha Elastic** | Auth HTTP no ES/Kibana | Agente pode estar na tailnet e ainda assim não ler índices |
| **Cloudflare / Hostinger login** | Site público + break-glass de infra | Independente das chaves do PC |

**Produção do Tap (clientes)** não depende de Tailscale nem de chaves SSH — só de Cloudflare → VPS `:443`.

**Elastic + admin do VPS** dependem de Tailscale + credenciais locais.

### 10.2 Duas chaves autorizadas no VPS (`/root/.ssh/authorized_keys`)

São **intencionais** (não lixo de migração):

| Comentário / papel | Arquivo no PC (privada) | Uso |
|---|---|---|
| `filipedsn@users.noreply.github.com` | `%USERPROFILE%\.ssh\id_ed25519_github` | Acesso humano |
| `cursor-agent-quiver-vps` | `%USERPROFILE%\.ssh\quiver-vps\cursor-agent` | Cursor / agente com admin no VPS |

Alias SSH no PC (`%USERPROFILE%\.ssh\config`):

```
Host quiver-vps
  HostName <IP Tailscale do VPS>
  User root
  IdentityFile ~/.ssh/quiver-vps/cursor-agent
  IdentitiesOnly yes
```

Fingerprints (conferência; não são segredo):

- GitHub: `SHA256:Vseg4l0rQPhmhrmdvfLRN4ONKJx7uIWGEhWsBZhn+5k`
- Cursor agent: `SHA256:ILPLxZIoq0V5FJSNV9lIq0gLAbQgN3SmfTO5WY5cuC0`

IPs Tailscale de referência (podem mudar — validar no admin Tailscale):

- PC `filipe`: `<IP Tailscale do PC>`
- VPS `srv2093568`: `<IP Tailscale do VPS>`

### 10.3 Backup cifrado das chaves (PC pode queimar)

| Item | Valor |
|---|---|
| Pasta | `OneDrive\Quiver\Tap Quiver\Backup chaves SSH\` |
| Arquivo | `quiver-ssh-keys-20261024-192018.zip.enc` (AES; método interno `QSSH0001` / PBKDF2) |
| Conteúdo do zip (após decrypt) | `cursor-agent` (+`.pub`), `id_ed25519_github` (+`.pub`), `ssh-config`, `LEIA-ME.txt`, `FINGERPRINTS.txt` |
| Senha do `.enc` | **Não** versionar neste doc · guardar no gerenciador de senhas / cofre · o arquivo `SENHA-LEIA-E-APAGUE-*.txt` na mesma pasta deve ser **apagado** do OneDrive depois de copiar a senha |

**Restaurar num PC novo**

1. Entrar no Tailscale com a mesma conta/tailnet.  
2. Descriptografar o `.enc` → extrair `keys/`.  
3. Colocar privadas em:
   - `%USERPROFILE%\.ssh\quiver-vps\cursor-agent`
   - `%USERPROFILE%\.ssh\id_ed25519_github`
4. Restaurar o bloco `Host quiver-vps` no `~\.ssh\config`.  
5. Testar: `ssh quiver-vps` e/ou `ssh -i …\cursor-agent root@<IP Tailscale do VPS>`.

### 10.4 Plano B (break-glass) — sem backup de chaves

Se o PC queimou **e** o OneDrive/senha do `.enc` também se perdeu:

1. **Hostinger** (login da conta) → VPS `2093568` → **SSH keys** → colar uma **nova** chave pública no root.  
2. Ou **console/VNC** da Hostinger → editar `/root/.ssh/authorized_keys`.  
3. Reinstalar Tailscale no PC novo e autorizar o device na tailnet.  
4. Site `https://tap.quivercloud.com.br` continua no ar nesse intervalo (não depende do PC).

Contas que são break-glass além das chaves: **Hostinger**, **Cloudflare**, **Tailscale**.

### 10.5 O que o agente Cursor precisa no dia a dia

| Necessidade | Requisito |
|---|---|
| Admin no VPS (Docker, nginx, `.env`, backups) | Tailscale **ligado** + chave `cursor-agent` |
| Elasticsearch | Tailscale **ligado** + credencial no `.env` do VPS (não no git) |
| Kibana (ops) | Browser → `https://kibana.quivercloud.com.br` → Cloudflare Access + login Kibana (`quiver-obs-admin`) |
| Kibana / ES break-glass | Tailscale **ligado** + senha `elastic` |
| Ver o Tap como cliente | Só browser → Cloudflare; sem Tailscale |

---

## 11. Pendências explícitas

### 11.0 Ainda abertas (checklist curto — preferir esta lista)

1. [x] **Restore drill** do Postgres (2026-10-26, TAP-129: `pg_dump` de PRD → `cervejaria_dev`; falta só ensaiar o arquivo do OneDrive)  
2. [x] **CD no VPS** — esteira ativa desde 2026-10-26 (TAP-126, §7.1); publicações aprovadas pelo painel Ops  
3. [x] **`releaseSha`** no container (`/api/health`) · [ ] **ensaiar rollback intencional** para uma versão anterior  
4. [x] Smoke automático no promote (`/api/health` com `releaseSha` = SHA publicado)  
5. [x] OTEL → ES **PRD** (collector + EDOT na API) 
6. [ ] Equalizar **API DEV** em Docker  
7. [ ] **Observabilidade TAP-209 — fechar em PRD** (cada passo com autorização): publicar o PR que força o Telegram ao vivo e instala os crons que faltam; confirmar no Telegram a mensagem "Alertas no ar — Telegram ligado"; atualizar os templates de PRD (`apply-retention.mjs --target prd --apply --confirm-prd`, campos `app.caixa.divergencia` e `app.pedido.tempo_preparo_min`); reaplicar `kibana-alerts-apply.ts prd --confirm-prd` depois que `logs-host_net.otel-infra*` existir (cria `rede-alta` e corrige `caixa-divergencia`); conferir o 1º `uploads_backup` no Elastic; reaplicar `kibana-dashboards-apply.ts prd --confirm-prd` (versiona as buscas do Discover) e ver a "Operação ao vivo — PRD" na tela  

**Já fechado (não reabrir como lacuna):** cutover; HTTPS; tunnel/watchdog PC; SSH Tailscale; Cloudflared off; CI Actions + protection; backup local **e** off-site OneDrive; segregação Dev/PRD/Elastic; ES healthy.

### 11.1 Histórico marcado (auditoria)

1. [x] Cutover `tap.quivercloud.com.br`  
2. [x] HTTPS + fechar `:3001` pública  
3. [x] Remover dependência do Tunnel para o Tap  
4. [x] Derrubar watchdog AtLogon/AtStartup  
5. [x] SSH só Tailscale + rotação de segredos  
6. [x] Cloudflared desinstalado no PC  
7. [x] Chaves SSH humanas + agente documentadas + backup cifrado no OneDrive  
8. [x] Workflows CI + esteira "Deploy PRD (VPS)" com aprovação, backup, rollback automático e smoke (TAP-126, §7.1); ativa desde 2026-10-26  
9. [x] Repo **público**; branch protection em `main` (PR obrigatório + check `build-and-unit`; sem push direto)  
10. [x] Backups Postgres agendados no VPS (01:00 BRT, 30 dumps)  
11. [x] Backup **off-site** OneDrive `…/Backup banco/PRD` via rclone (`OFFSITE_ENABLED=1`, comprovado 2026-10-24)  
12. [x] `releaseSha` no container (`/api/health`; conferido pelo smoke e pelo painel Ops)  
13. [x] Tarefa `QuiverTap-ProdBackup` no PC excluída  
14. [x] OTEL → ES **PRD** no VPS (cluster PRD ≠ cluster DEV local) 
15. [x] ES healthcheck alinhado à senha rotacionada → container **healthy**  
16. [x] Segregação física Dev (PC) × PRD (VPS) documentada — app, Postgres e **dois** clusters Elastic (§0.1)  
17. [ ] Equalizar arquitetura de **DEV**: API também em Docker (hoje só Node nativo; DB/ES local já são Docker)  
18. [x] Restore ensaiado (2026-10-26, TAP-129)
### 11.2 Branch protection (`main`) — como está

| Regra | Valor |
|---|---|
| Require a pull request before merging | **on** |
| Require status checks to pass | **on** → `build-and-unit` |
| Require branches to be up to date | **on** (quando suportado) |
| Restrict who can push | só via PR (sem push direto na `main`) |
| Repo visibility | **public** (necessário no plano Free para protection + Actions) |

Workflows: `.github/workflows/ci.yml`, `.github/workflows/deploy-vps.yml`.

---

## 12. Mensagem executiva (1 parágrafo)

O Quiver Tap **saiu do notebook**: **PRD** só no **VPS** (Cloudflare → nginx → Docker); **DEV** só no **PC**; Elastic **separado** (cluster local ≠ cluster VPS). Backup Postgres **local + off-site OneDrive já configurados e comprovados**; restore ensaiado em 2026-10-26 (TAP-129, PRD→`cervejaria_dev`), faltando só repetir com o arquivo do OneDrive. CI: Actions `build-and-unit` **obriga** merge em `main`; `npm run ci` local é **complementar** (não rivais). Cutover OK com PC desligado. Codex: checklist canônico no topo · Dev/PRD §0.1 · CD §7.1. Publicação: esteira com aprovação humana ativa desde 2026-10-26 (§7.1), operada pelo painel Ops. Outras lacunas: ensaiar rollback intencional; restaurar o arquivo do OneDrive; API DEV em Docker. Doc **interno** — não republicar paths/credenciais.

---

## 13. Histórico movido do super prompt (TAP-231)

Em 2026-12-06 o [super prompt](codex-super-prompt-arquitetura-vps.md) foi reduzido às regras invariantes. O que era estado, histórico, pendência datada, exemplo ou roteiro de missão veio para cá, sem mudar o sentido. As listas vivas continuam sendo o checklist do topo e o §11.0; as listas abaixo são o retrato do super prompt naquela data. O mapa regra a regra está em [`docs/qa/TAP-231-checklist-super-prompt.md`](qa/TAP-231-checklist-super-prompt.md).

### 13.1 Estado vigente no super prompt antigo (§1)

**Dois mundos físicos (tabela antiga §1.1):**

| | **DEV** | **PRD** |
|---|---|---|
| Máquina | PC Windows do Filipe | VPS Hostinger (KVM) |
| App Quiver Tap | Node **nativo** hoje | Docker `cervejaria-api` |
| Postgres | Docker no PC (`docker-compose.yml`) | Docker no VPS |
| Elasticsearch + Kibana | **Cluster Docker no PC** | **Outro cluster** no VPS; Kibana HTTPS público só com Access (`kibana.quivercloud.com.br`); ES nunca público |
| URL que cliente usa | Nenhuma (só local) | `https://tap.quivercloud.com.br` |
| Como chega o HTTPS | — | Cloudflare **proxy** → nginx VPS `:443` → app `127.0.0.1:3001` |
| SSH admin | — | **Só Tailscale**; porta 22 **fechada** na internet |

"PC desligado **não** derruba produção" foi provado no cutover (§0).

**O que JÁ está feito (NÃO tratar como pendência), antiga §1.2:**

- Cutover do Tap para o VPS + Cloudflare Full Strict
- Tunnel Cloudflare do hostname `tap` removido do path de produção
- Watchdog/tarefas de prod no PC (AtLogon/AtStartup) desativados/removidos para o Tap público
- SSH só Tailscale
- Repo **público** + GitHub Actions job **`build-and-unit`** + branch protection em `main`
- Backup Postgres no VPS: dumps locais (cron 01:00 BRT, 30) **E** cópia off-site OneDrive via rclone (`OFFSITE_ENABLED=1`, comprovado)
- Segregação Dev/PRD documentada neste handoff
- Esteira "Deploy PRD (VPS)" **ativa** desde 2026-10-26 (TAP-126): push na `main` → CI → build → aprovação humana → deploy via Tailscale → smoke público com `releaseSha`
- Painel Ops (`ops-panel/`, `http://127.0.0.1:3099`, TAP-127+): o usuário aceita PRs, autoriza publicações e troca a versão do DEV por ele (§7.1)

**O que AINDA era pendência real (só executar se a missão pedir explicitamente), antiga §1.3, conforme §11.0:**

1. ~~Restore drill do Postgres~~ feito em 2026-10-26 (TAP-129); falta só repetir com o arquivo do OneDrive
2. ~~Ativar a esteira de deploy PRD~~ ativa desde 2026-10-26 (TAP-126, §7.1)
3. ~~`releaseSha` no container~~ feito; falta **ensaiar um rollback intencional** para uma versão anterior
4. ~~Smoke automático no promote~~ feito (smoke público da esteira)
5. ~~OTEL → ES PRD~~ feito (collector + EDOT na API)
6. Equalizar API DEV em Docker
7. Observabilidade TAP-209 em PRD: confirmar a entrega no Telegram, `rede-alta` e o 1º backup de uploads (§11.0, item 7)

**NÃO é pendência:** "configurar backup OneDrive do banco". Já está feito.

### 13.2 Exemplo real do `gh` sem acesso (antiga §2.4)

A branch `fix/cozinha-tablet-ocupacao` foi entregue com o relatório-padrão do super prompt (§4, item 4: push + link compare, sem PR); outro ambiente abriu a PR [#121](https://github.com/filipedsn/cervejaria/pull/121).

### 13.3 Missão padrão de alinhamento de docs (antigas §3, §4 e §5)

Vale quando o usuário pedir para adequar o projeto / "super prompt de arquitetura".

**Objetivo:** atualizar docs/skills/rules/templates para a arquitetura vigente (super prompt §2 e §3; este handoff §0 e §0.1).

**Escopo:** `AGENTS.md`, `README.md`, `CONTRIBUTING.md`, `deploy/README.md`, `.github/pull_request_template.md`, `.cursor/skills/**`, `.cursor/rules/**`, e outros docs de processo que ainda ensinem prod-no-PC.

**Fora de escopo (nessa missão):** runtime da API, Dockerfile de prod, secrets Actions, SSH no VPS para "ajustar prod". Se `gh` quebrado → só push + link compare.

**Busca obrigatória:**

```text
GitHub Actions está desligado
TAP-116
Cloudflare Tunnel
cloudflared
tapdev.quivercloud.com.br
PC de produção
deploy.cmd -Confirmed
fonte de verdade
sem branch protection
QuiverTap-AtLogon
QuiverTap-AtStartup
watchdog
tunnel run
```

**Arquivos já flagrados (alinhar todos em missão de docs):**

1. `AGENTS.md`
2. `README.md`
3. `deploy/README.md`
4. `.github/pull_request_template.md`
5. `.cursor/skills/quiver-tap-deploy/SKILL.md`
6. `.cursor/skills/quiver-tap-deploy/reference.md`
7. `.cursor/skills/quiver-tap-environments/SKILL.md`
8. `.cursor/skills/quiver-tap-git-workflow/SKILL.md`
9. `.cursor/rules/quiver-tap-deploy.mdc`
10. `.cursor/rules/quiver-tap-dev-refresh.mdc`
11. Qualquer outro hit vigente da busca

**Padrão de reescrita:** PRD=VPS+Cloudflare+Docker; deploy oficial≠`deploy.cmd`; CI Actions obrigatório + `npm run ci` complementar; DEV=localhost; tunnel/watchdog=legado; link handoff; sem duplicar secrets.

**História única (teste mental):** qualquer agente lendo `AGENTS.md` + `CONTRIBUTING.md` + skill de deploy conclui: PRD=VPS; DEV=PC; merge exige `build-and-unit`; publish ≠ deploy.cmd; off-site backup feito; restore ensaiado (TAP-129); Elastic DEV≠PRD; detalhes→handoff.

**Commits, push e PR:**

```powershell
git add <arquivos>
git commit -m "docs: align agent guides to VPS production architecture"
git push -u origin HEAD
gh auth status
gh pr create --base main --head <branch> --title "..." --body-file pr-body.md
```

Se o `gh` falhar → relatório-padrão com o link compare (super prompt §4, item 4). Produção intocada. Merge: docs-only + PR sua + CI verde → squash ok; senão, regra de merge do super prompt (§4, item 6).

**Definition of Done:**

- [ ] Partiu de `origin/main`
- [ ] Leu o super prompt + este handoff (checklist, §0.1, §7.1, §11.0)
- [ ] Busca obsoleta limpa ou só sob Legado/histórico
- [ ] Lista de arquivos acima tratada
- [ ] Branch pushed
- [ ] PR criada **ou** compare URL com o modelo do super prompt §4, item 4
- [ ] Produção não alterada
- [ ] Relatório final

**Relatório final:**

```text
## Feito
- Branch: <nome> @ <sha>
- PR: <url>  OU  Compare: https://github.com/filipedsn/cervejaria/compare/main...<branch>?expand=1
- Motivo se sem PR: <403 / gh auth / browser>
- Arquivos tocados: <lista>
- npm run ci: <pass/fail/skip + sha>
- Produção alterada?: NÃO

## História única (5 linhas)
- ...

## Próximos passos (handoff §11.0)
- ensaio de rollback / restore do arquivo OneDrive / API DEV Docker

## O que NÃO fiz
- ...
```
