# Acessos ao Kibana no painel Ops (TAP-209)

O cartão **Acessos ao Kibana** do painel Ops libera, muda e remove quem entra no Kibana de produção. Uma pessoa precisa de dois cadastros com o mesmo e-mail, e o painel cuida dos dois:

| Porta | O que controla | Onde fica |
|---|---|---|
| Cloudflare Access | quem chega à página (código por e-mail) | grupo de acesso na Cloudflare |
| Login do Kibana | o que a pessoa vê e altera | usuário nativo do Elasticsearch de PRD |

O login continua em duas etapas: a licença `basic` do Kibana não aceita login único.

## O que cada ação faz

| Ação | Cloudflare | Kibana |
|---|---|---|
| Liberar acesso / Completar | põe o e-mail no grupo | cria ou reativa o usuário com senha provisória, mostrada uma única vez |
| Mudar papel | nada | troca entre `viewer` (só leitura) e `editor` (edição); a senha continua a mesma |
| Trocar senha | nada | gera outra senha provisória |
| Remover | tira o e-mail e encerra a sessão aberta | desativa o usuário (não apaga) |

Se um lado falhar, o painel diz o que ficou pendente e a linha aparece como "falta no Kibana" ou "falta na Cloudflare", com o botão para completar.

Os dois papéis veem nome e telefone dos clientes de todos os bares, que não são mascarados na trilha.

## Travas

- `superuser` não existe na tela. `elastic`, `quiver-obs-admin` e qualquer conta criada fora do painel só aparecem na lista. O painel altera apenas usuários com a marca `metadata.quiver_ops_panel`.
- O servidor recusa tirar o último e-mail do grupo da Cloudflare.
- As outras regras do grupo são preservadas. Se houver regra que não seja de e-mail, o cartão avisa que mais gente pode passar do que aparece na lista.
- As chaves da Cloudflare e do Elastic ficam só no VPS. O PC tem uma chave SSH que aceita apenas os cinco comandos abaixo.
- O histórico do painel e o `logger` do VPS registram a ação e o e-mail, nunca a senha.
- Quem tem acesso a este PC e ao painel pode liberar acessos: trate a chave SSH como credencial de administração.

## Peças

| Peça | Onde |
|---|---|
| Comando restrito | `deploy/tap-quiver/kibana-access.py` → `/usr/local/sbin/quiver-tap-kibana-access` |
| Configuração e chaves | `/etc/quiver-tap/kibana-access.env` (root, 600), só no VPS |
| Painel | `ops-panel/src/access.mjs`, `OPS_ACCESS_SSH_HOST` no `ops-panel/.env` |

Comandos aceitos pela chave: `list`, `grant <email> <viewer|editor>`, `role <email> <viewer|editor>`, `reset-password <email>`, `revoke <email>`.

## Instalação (uma vez, com autorização)

Feita em PRD em 2026-12-21. Os passos ficam aqui para refazer ou trocar a chave.

### 1. Na Cloudflare (dono da conta)

1. Em Zero Trust, criar um grupo de acesso só para o Kibana de PRD, com os e-mails que hoje têm acesso.
2. Na aplicação `kibana.quivercloud.com.br`, fazer a política **Allow** incluir esse grupo no lugar dos e-mails soltos. Enquanto houver e-mail direto na política, remover pelo painel não fecha a porta para ele.
3. Criar um token de API restrito a essa conta, com restrição aos IPs públicos do VPS (IPv4 **e** IPv6, porque a saída pode usar qualquer um) e só estas permissões:
   - `Access: Groups` → **Edit** (ler e gravar grupos);
   - `Access: Organizations` → **Revoke** (encerrar sessões).
4. Anotar o ID da conta e o ID do grupo.

O token atual vence em 2027-12-21. Vencido, o cartão mostra "a Cloudflare recusou a chave do servidor" e não altera mais nada, mas quem já tem acesso continua entrando. Para trocar, criar outro com as mesmas permissões, gravar no VPS (passo 2) e apagar o antigo.

Encerrar a sessão vale para todas as aplicações do Access da conta, não só para o Kibana. A lista de quem entra nas outras aplicações não muda.

A Cloudflare não limita o token a um único grupo: ele alcança todos os grupos de acesso da conta. Por isso fica só no VPS e com restrição de IP.

### 2. No VPS

Requer `python3` do sistema (sem pacotes extras). Com a `main` já sincronizada em `/opt/quiver-tap`:

```bash
python3 --version
install -o root -g root -m 755 /opt/quiver-tap/deploy/tap-quiver/kibana-access.py /usr/local/sbin/quiver-tap-kibana-access
install -d -o root -g root -m 700 /etc/quiver-tap
install -o root -g root -m 600 /dev/null /etc/quiver-tap/kibana-access.env
```

Preencher `/etc/quiver-tap/kibana-access.env` com um editor:

```env
CF_ACCOUNT_ID=
CF_GROUP_ID=
CF_API_TOKEN=
```

Para gravar ou trocar só o token a partir do PC, sem que ele apareça na tela nem no histórico (PowerShell):

```powershell
ssh -t quiver-vps 'umask 077; F=/etc/quiver-tap/kibana-access.env; read -rsp ''Cole a chave da Cloudflare e tecle Enter: '' T; T=${T//[^A-Za-z0-9_-]/}; grep -v ^CF_API_TOKEN= $F > $F.new; echo CF_API_TOKEN=$T >> $F.new; cat $F.new > $F; rm $F.new; echo; echo Gravada, ${#T} caracteres'
```

A senha do `elastic` é lida de `/docker/elasticsearch-kibana/.env`, que já existe. Para usar outra conta com `manage_security`, definir `ES_USER` e `ES_PASSWORD` no mesmo arquivo.

Gerar uma chave só para este comando no PC do operador e acrescentar em `/root/.ssh/authorized_keys`:

```text
restrict,from="100.64.0.0/10",command="/usr/local/sbin/quiver-tap-kibana-access" ssh-ed25519 AAAA... quiver-tap-kibana-access
```

### 3. No PC

Criar no `~/.ssh/config` um alias para essa chave (exemplo `quiver-vps-acessos`), definir `OPS_ACCESS_SSH_HOST=quiver-vps-acessos` no `ops-panel/.env` e reiniciar o painel.

### 4. Conferir

1. `ssh quiver-vps-acessos list` responde JSON com `cloudflare.ok` e `kibana.ok` verdadeiros.
2. `ssh quiver-vps-acessos sh` é recusado.
3. Liberar um e-mail de teste pelo painel, entrar no Kibana com ele, remover e confirmar que não entra mais.

O script instalado não se atualiza com o deploy: depois de mudar o arquivo no repositório, repetir o `install`.

## Desfazer

Remover a linha `quiver-tap-kibana-access` do `authorized_keys`, apagar o token na Cloudflare e o arquivo `/etc/quiver-tap/kibana-access.env`. Os acessos já liberados continuam valendo.
