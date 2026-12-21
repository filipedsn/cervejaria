# Tap Quiver Ops

Painel local para saber em que pé está a entrega e agir sem abrir GitHub, terminal ou VPS.
Roda no PC em `http://127.0.0.1:3099` e só atende o navegador desta máquina.

```powershell
npm run ops:open      # sobe o painel se estiver parado e abre o navegador
npm run ops:status    # rodando, parado, painel antigo na porta ou porta ocupada
npm run ops:stop
npm run ops:restart
npm run ops:autostart         # liga o painel sozinho ao entrar no Windows (tarefa QuiverTap-OpsPanel)
npm run ops:autostart:remove  # desfaz
```

Requisitos: Node, `git` e o `gh` logado (`gh auth status`) com acesso ao repositório.

## O que a tela mostra

Cinco abas; um número ao lado do nome avisa que há algo para olhar nela. No topo ficam os atalhos (Tap local, Kibana DEV, Kibana PRD e Plane) e o tema claro ou escuro, lembrado neste navegador.

1. **Agora**: a situação numa frase com a próxima ação ao lado; o caminho da mudança em 6 passos, com as etapas da esteira; os PRs; as versões (esteira e publicações numa lista só); o site dos clientes; o ambiente de testes.
2. **Servidor**: com o relatório do VPS, uso de CPU, memória e disco, contêineres, backups do banco e agendamentos.
3. **Acessos**: quem entra no Kibana de produção, com liberar, mudar papel, trocar senha e remover.
4. **Agente local**: situação, permissões e casos do agente deste PC.
5. **Histórico**: ações feitas pelo painel, registradas em `deploy/logs/ops-panel.log` (JSONL).

Dois casos não contam como pendência:

- **Versão que só mudou documentos**: a esteira não roda para ela (`paths-ignore` do `deploy-vps.yml`), então o site segue como atualizado e publicar é opcional. A lista fica em `DOCS_ONLY_PATHS` (`src/collectors/git.mjs`) e um teste confere se é igual à da esteira.
- **Pastas de ferramentas** (`.omc/` e `.archify/`) ainda não versionadas: não contam como arquivos alterados.

O estado vem de `src/state.mjs`, uma função pura testada em `src/state.test.mjs` (`npm run ops:test`).

## Ações

Lista fechada em `src/actions.mjs`; o servidor revalida os parâmetros e executa uma ação por vez.

| Ação | Confirmação | O que roda |
|---|---|---|
| Ligar / Desligar / Reiniciar DEV | desligar e reiniciar pedem confirmação | `scripts/dev/supervisor.ps1`, `scripts/dev/stop-dev.ps1` |
| Testar PR no DEV | modal com commits e migrations; só PR com `build-and-unit` verde | `scripts/dev/switch-dev-code.ps1 -Kind pr` com o head do PR |
| Igualar DEV ao site | escolhe só a versão ou versão + banco (digitar COPIAR) | `switch-dev-code.ps1 -Kind prd` com a versão de `/api/health` do site; com banco, `copy-prd-to-dev.ps1` |
| Trazer a versão oficial | confirmação simples | `scripts/dev/sync-dev-main.ps1` (origin/main via `switch-dev-code.ps1`) |
| Copiar o banco do site | digitar COPIAR | `scripts/dev/copy-prd-to-dev.ps1` |
| Mergear PR | modal com commits e migrations | `gh pr merge --squash`, só com `build-and-unit` verde, mergeável e fora de rascunho |
| Aprovar / Rejeitar deploy | modal com o que muda em produção | `pending_deployments` do run que aguarda o environment `production` |
| Publicar / rollback | escolhe um commit da main e vê o que entra ou sai | `gh workflow run deploy-vps.yml` (com `sha` quando não é o HEAD); o run para aguardando aprovação |
| Liberar / mudar papel / trocar senha / remover acesso ao Kibana | modal; remover pede para digitar o e-mail | comando restrito `deploy/tap-quiver/kibana-access.py` no VPS |

O DEV roda da pasta do projeto; não existe outra pasta. Testar PR e Igualar ao site põem a pasta em `detached HEAD` naquela versão.
Trazer a versão oficial volta para a `main` atualizada. As três exigem a pasta sem alterações em arquivos versionados.
A troca grava `deploy/runtime/dev-code.json` com a versão e o motivo (`main`, `prd` ou `pr`), que o painel mostra.

O painel não faz deploy sozinho: todo caminho até produção passa pela esteira e por uma aprovação humana.
Migration destrutiva continua bloqueada pela esteira (`allow_destructive` só pelo GitHub).

## Segurança

- Escuta só em `127.0.0.1`; recusa Host e Origin que não sejam desta porta.
- POST exige o header `x-ops-panel: 1`, que uma página de outra origem não consegue enviar sem preflight CORS.
- Usa as credenciais do `gh` já logado no PC; o painel não guarda token.

## Relatório do VPS (opcional)

Sem configuração, o painel usa só `https://tap.quivercloud.com.br/api/health` e `/api/ready`.
Para ver container, banco, disco, backup e histórico de deploy:

1. No VPS (com autorização), instale `deploy/tap-quiver/ops-report.sh` em `/usr/local/sbin/quiver-tap-ops-report`
   e cadastre uma chave exclusiva do painel em `authorized_keys` com
   `restrict,command="/usr/local/sbin/quiver-tap-ops-report"`. A chave não abre shell e o script não altera nada.
2. No PC, crie um host no `~/.ssh/config` que use essa chave pela Tailscale e informe o nome em
   `OPS_VPS_SSH_HOST` no `ops-panel/.env`.

Com o relatório, a aba Servidor lista os backups do banco e os agendamentos do servidor. Para baixar (para a pasta
Downloads, com o sha256 conferido) ou apagar backups, instale `deploy/tap-quiver/backup-files.sh` em
`/usr/local/sbin/quiver-tap-backup-files`, cadastre outra chave exclusiva com
`restrict,from="100.64.0.0/10",command="/usr/local/sbin/quiver-tap-backup-files"` e informe o host em
`OPS_BACKUP_SSH_HOST`. O servidor recusa apagar o backup mais recente, ficar com menos de 3 ou apagar
durante uma publicação. Para ligar/desligar ou alterar horário dos crons, veja
[docs/ops/cron-manage-ops.md](../docs/ops/cron-manage-ops.md) (`OPS_CRON_SSH_HOST`). Para gerir os acessos ao
Kibana, veja [docs/ops/kibana-access-ops.md](../docs/ops/kibana-access-ops.md) (`OPS_ACCESS_SSH_HOST`).

## Configuração

`ops-panel/.env` (copiado de `.env.example` no primeiro `ops:start`):

| Variável | Padrão | Uso |
|---|---|---|
| `OPS_PANEL_PORT` | `3099` | porta do painel; não há fallback para outra porta |
| `GITHUB_REPO` | `filipedsn/cervejaria` | repositório consultado pelo `gh` |
| `OPS_VPS_SSH_HOST` | vazio | host SSH da chave só leitura; vazio = só dados públicos |
| `OPS_BACKUP_SSH_HOST` | vazio | host SSH da chave de baixar/apagar backups; vazio = só a lista |
| `OPS_BACKUP_DOWNLOAD_DIR` | `~/Downloads` | onde os backups baixados são gravados |
| `OPS_CRON_SSH_HOST` | vazio | host SSH da chave de schedules; vazio = só a lista |
| `OPS_ACCESS_SSH_HOST` | vazio | host SSH da chave de acessos ao Kibana; vazio = a aba só explica como ligar |
| `OPS_PANEL_AUDIT_LOG` | `deploy/logs/ops-panel.log` | registro das ações |

## Desenvolvimento

```powershell
cd ops-panel
npm run dev                                      # node --watch
npm run test:unit
$env:OPS_PANEL_PORT='3096'; node src/server.mjs  # segunda instância sem tocar na 3099
```
