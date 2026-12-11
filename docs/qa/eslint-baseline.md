# Baseline do ESLint (TAP-228)

Medida em 2026-12-06, na branch `chore/tap-228-eslint` (base `origin/main` em `c7edf5cd`).

## O que roda

| Pacote | Arquivos | Config | Comando |
|---|---|---|---|
| `backend` | `src/**/*.ts` (320 arquivos) | `backend/eslint.config.js` | `npm run lint --prefix backend` |
| `frontend` | `src/**/*.{ts,tsx}` (239 arquivos) | `frontend/eslint.config.js` | `npm run lint --prefix frontend` |

Na raiz, `npm run lint` roda os dois.

As versões são ESLint 10.16 (flat config), typescript-eslint 8.74 e eslint-plugin-react-hooks 7.1.

O lint é **tipado**. Ele usa `parserOptions.projectService`, com o mesmo `tsconfig.json` do `tsc --noEmit`, e leva cerca de 30 s por pacote no PC de DEV. O custo é aceitável, por isso ficou `no-floating-promises` de verdade, sem a troca por `no-misused-promises` + `require-await`.

Na CI, o passo **"Lint (ESLint, não barra o merge)"** do job `build-and-unit` tem `continue-on-error: true`. Ele mostra os avisos no log e nunca derruba o check obrigatório.

## Regras ligadas

Só regras de alto valor. Não há preset `recommended`.

| Regra | Pacote | Nível | Por quê |
|---|---|---|---|
| `@typescript-eslint/no-floating-promises` | backend, frontend | aviso | Uma Promise solta é um erro que some sem log. No backend, `test`/`describe`/`it`/`suite` do `node:test` são liberados (`allowForKnownSafeCalls`), porque o runner já espera por eles. |
| `@typescript-eslint/no-unused-vars` | backend, frontend | aviso | Pega variável ou import sem uso. Nome com `_` no começo é ignorado. |
| `react-hooks/rules-of-hooks` | frontend | **erro** | O código já está limpo (0 ocorrências). Um hook fora de ordem quebra o estado do componente. |
| `react-hooks/exhaustive-deps` | frontend | aviso | Muitos casos são intencionais (a dependência é o `id`, não o objeto). |

## Baseline (avisos)

| Regra | backend | frontend | Total |
|---|---:|---:|---:|
| `@typescript-eslint/no-floating-promises` | 10 | 149 | 159 |
| `@typescript-eslint/no-unused-vars` | 17 | 0 ¹ | 17 |
| `react-hooks/exhaustive-deps` | — | 31 | 31 |
| `react-hooks/rules-of-hooks` (erro) | — | 0 | 0 |
| **Total** | **27** | **180** | **207** |

¹ O `tsconfig` do frontend já tem `noUnusedLocals`/`noUnusedParameters`, então o `tsc` pega isso antes.

### backend: `no-floating-promises` (10)

- `src/lib/socket-auth.ts` (8): são `socket.join(...)` e `socket.leave(...)` do socket.io, que devolvem `void | Promise<void>`. Com o adapter em memória que usamos, a chamada é síncrona e não rejeita. Por isso não é defeito hoje. Passa a ser se o adapter mudar (Redis, por exemplo).
- `src/lib/functional/functional-trail.test.ts` (2): é `trackActionWork(new Promise(...))` dentro do teste, e isso é intencional.

### backend: `no-unused-vars` (17)

São imports ou funções mortas e parâmetros sem uso. Nenhum muda comportamento.

- `src/lib/audit-hooks.ts`: `redactObject`, parâmetro `method` de `shouldInitializeTelemetry` e `reply`
- `src/lib/operacao/caixa.ts`: `SessaoCaixaOperacao` e `pedidoContaNaComanda`
- `src/lib/operacao/comanda-adapter.ts`: `toNumber`
- `src/lib/operacao/dashboard.ts`: `pedidoContaNaComanda`
- `src/lib/operacao/estoque.ts`: função `deveControlar`
- `src/lib/operational-config.ts`: `diaOperacional`
- `src/lib/tap-montagem.ts`: `isBebidaChopeOperacao`
- `src/routes/operacao/produtos.ts`: `reply`
- `src/routes/pagamentos.ts`: `comandaFechadaInclude`
- `src/routes/pedidos.ts`: `isBebidaChope`
- `src/routes/public.ts`: `const dia = diaOperacional()`, calculado e não usado. A sessão de caixa é resolvida sem ele, então a chamada sobra.
- Testes: `evento-fluxo-intervalo.test.ts` (`pedidoEm`), `operacao/caixa.property.test.ts` (`centavos`) e `pdv-client-session.test.ts` (`dependencies`)

### frontend: `no-floating-promises` (149)

| Origem | Avisos |
|---|---:|
| `queryClient.invalidateQueries(...)` sem `await`/`void` | 104 |
| `navigate(...)` do react-router 7 (devolve `void \| Promise<void>`) | 39 |
| `refetch()` | 3 |
| `refreshEvento()` (`EncerrarEventoButton`, `ReabrirEventoButton`) | 2 |
| `self.skipWaiting()` no service worker | 1 |

Os arquivos com mais avisos são `ComandaDetailPage` (17), `OperacaoComandaDetailPage` (12), `EventoPage` (9), `EncerrarEventoButton` (7), `ClienteDetailPage` (7) e `OperacaoVendaAvulsaPage` (6).

Nenhum desses casos perde erro do usuário: o `invalidateQueries` só rejeita por cancelamento, e o `navigate` não rejeita. A correção é mecânica (`void` explícito ou `await`) e fica para quando as telas forem mexidas. As telas do modelo por evento (`ComandaDetailPage`, `EventoPage`, `ComandasPage`, botões de evento) estão saindo nas PRs #243/#245.

### frontend: `react-hooks/exhaustive-deps` (31)

- `pages/operacao/OperacaoComandasPage.tsx` (7)
- `components/FilaPedidosPanel.tsx` (4)
- `pages/operacao/OperacaoComandaDetailPage.tsx` (3)
- `hooks/useOperacaoCozinha.ts` (3)
- `pages/ComandaDetailPage.tsx` (2)
- `components/operacao/CategoriasGestaoPanel.tsx` (2)
- Um aviso em cada um destes: `OperacaoContasPendentesPage`, `RankingPdvPage`, `PortalPdvPage`, `ComandasPage`, `usePedidoAlertSound`, `EventoContext`, `AdicionarItensOperacaoModal`, `PedidoElapsedTimer`, `OnboardingSurface` e `AdicionarItemComandaModal`

São dois tipos de caso:

- **Dependência faltando.** Quase sempre é proposital: o efeito depende do `id`, não do objeto inteiro. Precisa de revisão caso a caso, porque mexer nas dependências pode disparar efeitos a mais (socket, som de alerta).
- **Array recriado a cada render** (`abertasTurno`, `categories`, `contas`). Custa desempenho, não causa erro.

## Erros reais corrigidos neste PR

Nenhum. Nenhum aviso é defeito que o operador veja hoje, e o único candidato a erro (`rules-of-hooks`) está zerado. Como o brief pede para não sair corrigindo o código inteiro, todos os avisos ficaram nesta lista.

## Como atualizar

```bash
npm run lint --prefix backend
npm run lint --prefix frontend
```

Para transformar uma regra em erro, zere a contagem dela e troque `'warn'` por `'error'` no `eslint.config.js` do pacote. Depois, atualize esta tabela.

## Plano de volta

Troque a regra para `'off'` no `eslint.config.js`, ou tire o passo "Lint" de `.github/workflows/ci.yml`.
