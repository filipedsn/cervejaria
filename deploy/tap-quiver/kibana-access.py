#!/usr/bin/python3 -I
"""Forced command da chave SSH de acessos ao Kibana de PRD, usada só pelo painel Ops.

Instalado no VPS em /usr/local/sbin/quiver-tap-kibana-access e referenciado em
/root/.ssh/authorized_keys como:
  restrict,from="100.64.0.0/10",command="/usr/local/sbin/quiver-tap-kibana-access" ssh-ed25519 AAAA... quiver-tap-kibana-access

Um acesso são dois cadastros com o mesmo e-mail: o grupo do Cloudflare Access (quem chega ao
Kibana) e o usuário nativo do Kibana (o que a pessoa vê). Aceita só:
  list
  grant <email> <viewer|editor>
  role <email> <viewer|editor>
  reset-password <email>
  revoke <email>

As chaves ficam no VPS (arquivo ENV_FILE, root 600) e nunca saem na resposta. No Kibana só mexe em
usuários criados por aqui (metadata quiver_ops_panel); `elastic`, `quiver-obs-admin` e as demais
contas aparecem na lista, mas são intocáveis. Responde JSON; a senha provisória sai uma única vez.
"""
import base64
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

try:
    import fcntl
except ImportError:  # testes no Windows
    fcntl = None

ENV_FILE = os.environ.get("KIBANA_ACCESS_ENV", "/etc/quiver-tap/kibana-access.env")
EMAIL_RE = re.compile(r"[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}")
ROLES = ("viewer", "editor")
MARK = "quiver_ops_panel"
# Sem 0/O, 1/l/I: a senha é ditada ou copiada à mão.
ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
USAGE = "comando não permitido (use: list | grant <email> <papel> | role <email> <papel> | reset-password <email> | revoke <email>)"


class Failure(Exception):
    """Erro que pode ser mostrado a quem opera; nunca leva chave nem senha."""


def stop(message, code):
    print(message, file=sys.stderr)
    sys.exit(code)


def read_env(path):
    values = {}
    try:
        with open(path, encoding="utf-8") as handle:
            for line in handle:
                match = re.match(r"\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$", line)
                if match:
                    values[match[1]] = match[2].strip("\"'")
    except OSError:
        pass
    return values


def request(who, method, url, headers, body=None):
    data = None if body is None else json.dumps(body).encode()
    # A Cloudflare recusa o User-Agent padrão do urllib.
    headers = {"Content-Type": "application/json", "User-Agent": "quiver-tap-ops/1", **headers}
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return 404, {}
        if error.code in (401, 403):
            raise Failure(f"{who} recusou a chave do servidor (HTTP {error.code})") from None
        raise Failure(f"{who} respondeu com erro (HTTP {error.code})") from None
    except (OSError, ValueError):
        raise Failure(f"{who} não respondeu") from None


class Cloudflare:
    def __init__(self, env):
        self.account = env.get("CF_ACCOUNT_ID", "")
        self.group = env.get("CF_GROUP_ID", "")
        self.token = env.get("CF_API_TOKEN", "")
        self.base = env.get("CF_API_BASE", "https://api.cloudflare.com/client/v4")

    def call(self, method, path, body=None):
        if not (self.account and self.group and self.token):
            raise Failure("a Cloudflare ainda não foi configurada no servidor")
        url = f"{self.base}/accounts/{self.account}/access/{path}"
        status, data = request("a Cloudflare", method, url, {"Authorization": f"Bearer {self.token}"}, body)
        if status == 404 or not data.get("success"):
            raise Failure("a Cloudflare não encontrou o grupo de acesso" if status == 404 else "a Cloudflare recusou a operação")
        return data.get("result")

    @staticmethod
    def email_of(rule):
        return str((rule.get("email") or {}).get("email", "")).lower()

    def read(self):
        group = self.call("GET", f"groups/{self.group}")
        include = group.get("include") or []
        emails = sorted({self.email_of(rule) for rule in include} - {""})
        others = sum(1 for rule in include if not self.email_of(rule))
        return group, emails, others

    def write(self, group, include, expected):
        body = {key: group[key] for key in ("name", "exclude", "require", "is_default") if group.get(key) is not None}
        self.call("PUT", f"groups/{self.group}", {**body, "include": include})
        # Confere o que ficou gravado em vez de confiar no 200; a leitura pode atrasar um instante.
        for wait in (0, 1, 2):
            time.sleep(wait)
            if self.read()[1] == sorted(expected):
                return
        raise Failure("a Cloudflare não gravou a lista de e-mails como esperado; confira o grupo no painel dela")

    def add(self, email):
        group, emails, _ = self.read()
        if email in emails:
            return "already"
        self.write(group, [*(group.get("include") or []), {"email": {"email": email}}], [*emails, email])
        return "added"

    def remove(self, email):
        group, emails, others = self.read()
        if email not in emails:
            return "absent"
        if len(emails) == 1 and not others:
            raise Failure("este é o último e-mail liberado na Cloudflare; libere outro antes de remover")
        include = [rule for rule in group["include"] if self.email_of(rule) != email]
        self.write(group, include, [item for item in emails if item != email])
        return "removed"

    def end_sessions(self, email):
        self.call("POST", "organizations/revoke_user", {"email": email})


class Kibana:
    """Usuários nativos do Elasticsearch, os mesmos do login do Kibana."""

    def __init__(self, env):
        stack = read_env(env.get("ES_STACK_ENV", "/docker/elasticsearch-kibana/.env"))
        self.base = env.get("ES_URL", "http://127.0.0.1:9200")
        self.user = env.get("ES_USER", "elastic")
        self.password = env.get("ES_PASSWORD") or stack.get("ELASTIC_PASSWORD", "")

    def call(self, method, path, body=None):
        if not self.password:
            raise Failure("o servidor não tem a senha de administração do Kibana")
        basic = base64.b64encode(f"{self.user}:{self.password}".encode()).decode()
        return request("o Kibana", method, f"{self.base}/_security/user{path}", {"Authorization": f"Basic {basic}"}, body)

    @staticmethod
    def managed(user):
        return (user.get("metadata") or {}).get(MARK) is True

    def users(self):
        _, data = self.call("GET", "")
        return [
            {"username": name, "roles": user.get("roles", []), "enabled": bool(user.get("enabled")), "managed": self.managed(user)}
            for name, user in sorted(data.items())
            if not (user.get("metadata") or {}).get("_reserved")
        ]

    def find(self, email):
        """O usuário criado por aqui, ou None. Uma conta de outra origem com o mesmo nome trava a ação."""
        _, data = self.call("GET", "/" + urllib.parse.quote(email, safe=""))
        user = data.get(email)
        if user and not self.managed(user):
            raise Failure("já existe um usuário com esse nome que não foi criado pelo painel; ajuste no próprio Kibana")
        return user

    def save(self, email, role, password=None):
        body = {"roles": [role], "email": email, "enabled": True, "metadata": {MARK: True}}
        if password:
            body["password"] = password
        self.call("PUT", "/" + urllib.parse.quote(email, safe=""), body)

    def disable(self, email):
        self.call("PUT", "/" + urllib.parse.quote(email, safe="") + "/_disable")


def new_password():
    return "-".join("".join(secrets.choice(ALPHABET) for _ in range(5)) for _ in range(4))


def attempt(fn):
    try:
        return {"ok": True, "detail": fn()}
    except Failure as error:
        return {"ok": False, "error": str(error)}


def do_list(cloudflare, kibana):
    def read_cloudflare():
        _, emails, others = cloudflare.read()
        return {"emails": emails, "otherRules": others}

    return {"cloudflare": attempt(read_cloudflare), "kibana": attempt(kibana.users)}


def do_grant(cloudflare, kibana, email, role):
    """Cloudflare primeiro: se o Kibana falhar depois, a pessoa ainda não entra e nenhuma senha se perde."""
    out = {}

    def create():
        user = kibana.find(email)
        if user and user.get("enabled"):
            if user.get("roles") != [role]:
                kibana.save(email, role)
                return "role"
            return "already"
        password = new_password()
        kibana.save(email, role, password)
        out["password"] = password
        return "reactivated" if user else "created"

    # Conta de outra origem com o mesmo nome: para antes de liberar o e-mail.
    try:
        kibana.find(email)
    except Failure as error:
        return {"kibana": {"ok": False, "error": str(error)}}
    out["cloudflare"] = attempt(lambda: cloudflare.add(email))
    if out["cloudflare"]["ok"]:
        out["kibana"] = attempt(create)
    return out


def active(kibana, email):
    user = kibana.find(email)
    if not user or not user.get("enabled"):
        raise Failure("essa pessoa não tem usuário ativo no Kibana")
    return user


def do_role(kibana, email, role):
    def change():
        active(kibana, email)
        kibana.save(email, role)
        return "role"

    return {"kibana": attempt(change)}


def do_reset(kibana, email):
    out = {}

    def change():
        user = active(kibana, email)
        role = (user.get("roles") or [""])[0]
        if role not in ROLES:
            raise Failure("o papel dessa pessoa foi alterado fora do painel; ajuste no próprio Kibana")
        password = new_password()
        kibana.save(email, role, password)
        out["password"] = password
        return "password"

    out["kibana"] = attempt(change)
    return out


def do_revoke(cloudflare, kibana, email):
    """Cada passo é tentado mesmo se outro falhar: fechar uma das portas já ajuda."""

    def disable():
        user = kibana.find(email)
        if not user:
            return "absent"
        kibana.disable(email)
        return "disabled"

    out = {"cloudflare": attempt(lambda: cloudflare.remove(email)), "kibana": attempt(disable)}
    if out["cloudflare"]["ok"]:
        out["session"] = attempt(lambda: cloudflare.end_sessions(email))
    return out


def main():
    sys.stderr.reconfigure(encoding="utf-8")  # o painel lê UTF-8 qualquer que seja o locale do SSH
    words = os.environ.get("SSH_ORIGINAL_COMMAND", "").split()
    verb, args = (words[0], words[1:]) if words else ("", [])
    if {"list": 0, "grant": 2, "role": 2, "reset-password": 1, "revoke": 1}.get(verb) != len(args):
        stop(USAGE, 64)
    if args and (len(args[0]) > 120 or not EMAIL_RE.fullmatch(args[0])):
        stop("e-mail inválido (use minúsculas, sem espaços)", 64)
    if len(args) == 2 and args[1] not in ROLES:
        stop("papel não permitido (use viewer ou editor)", 64)

    env = read_env(ENV_FILE)
    cloudflare, kibana = Cloudflare(env), Kibana(env)
    if verb == "list":
        out = do_list(cloudflare, kibana)
    else:
        lock = None
        if fcntl:
            # O grupo da Cloudflare é lido, alterado e regravado inteiro: uma alteração por vez.
            lock = open(env.get("LOCK_FILE", "/var/lock/quiver-tap-kibana-access.lock"), "a")
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                stop("outra alteração de acesso está em andamento; tente de novo", 75)
        out = {
            "grant": lambda: do_grant(cloudflare, kibana, *args),
            "role": lambda: do_role(kibana, *args),
            "reset-password": lambda: do_reset(kibana, *args),
            "revoke": lambda: do_revoke(cloudflare, kibana, *args),
        }[verb]()
        steps = " ".join(f"{k}={'ok' if v['ok'] else 'falhou'}" for k, v in out.items() if isinstance(v, dict))
        client = (os.environ.get("SSH_CLIENT") or "?").split(" ")[0]
        try:
            subprocess.run(["logger", "-t", "quiver-tap-kibana-access", f"{' '.join(words)}: {steps} ({client})"], check=False)
        except OSError:
            pass
        if lock:
            lock.close()
    print(json.dumps(out))


if __name__ == "__main__":
    main()
