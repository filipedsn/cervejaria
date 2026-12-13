# E2E: modelo operacional atual

O guia de uso está em [`e2e/README.md`](../../e2e/README.md).

- `npm run test:e2e` roda tudo contra um servidor e um PostgreSQL descartáveis: os cenários reais de `e2e/release/` (computador e celular) e as telas com respostas simuladas de `e2e/current-model/`.
- Não usa contas fixas nem o banco do DEV, e não acessa produção.
- O resultado da rodada completa de 13/12/2026, cenário por cenário, está em [`docs/qa/telas/cenarios-testados.md`](../qa/telas/cenarios-testados.md).

Os comandos `test:e2e:current`, `test:e2e:compat` e `test:e2e:ui`, a pasta `e2e/rbac-live/` e as suítes antigas da raiz de `e2e/` foram removidos: testavam telas e contas que não existem mais, ou foram substituídos por cenários contra o servidor real. Documentos datados que os citam são registro histórico.
