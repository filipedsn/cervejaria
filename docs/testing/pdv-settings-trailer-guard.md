# PDV único: configurações e bloqueio da gestão legada

Correção vinculada ao TAP-76 em 09/10/2026. Título preservado:
`[DEV/OPERAÇÃO] Certificar fluxos CAIXA/EVENTO após convergência de setembro`.
Estado mantido em **In Progress**, prioridade **high**, labels **Quality/Product**.

## Contrato entregue

Em `CANONICAL_PDV`, Configurações apresenta Equipe, PDV, Operação e Aparência.
A aba PDV usa exclusivamente o único ponto ativo do contexto validado pelo
backend. Ela não cria, exclui nem desativa unidades. Contexto indisponível,
sem fonte explícita, vazio, ambíguo ou inativo não autoriza montar gestão legada
ou provisionar uma unidade.

`PdvTapsSection` fica somente na aba PDV quando fonte canônica e PDV único
ativo estão validados, o usuário é proprietário e o parâmetro efetivo
`contexto.tapsEnabled` retornado pelo backend está ligado. Desligar o parâmetro
oculta a seção e impede suas consultas de TAPs/produtos; dados e histórico não
são alterados. Salvar o parâmetro invalida configuração e contexto somente
após a confirmação do servidor, permitindo refletir a mudança na aplicação.
A montagem do turno continua no fluxo da sessão. `PdvPortalQrButton` recebe
`pontoVendaId`, formando `/c/:slug/p/:id` e permanecendo disponível com TAPs
ligados ou desligados.
Evento é contexto opcional da sessão Por Caixa; TAPs e portal pertencem ao PDV.
As configurações e o cadastro de TAP continuam restritos ao proprietário.

`/operacao/configuracoes/trailers` e `/configuracoes/trailers`, inclusive os
aliases `carretos` e `clientes`, redirecionam para `/operacao/configuracoes/pdv`.
O acesso direto `/trailer` segue para as comandas canônicas. O provider de
Evento e as demais consultas de Trailer aguardam confirmação explícita de
LEGACY, inclusive durante o carregamento inicial.

POST, PUT, PATCH de ativo e DELETE de `/api/trailers` mantêm autenticação e
`requireDono`, depois recusam tenants canônicos com HTTP 409 e código
`CANONICAL_PDV_TRAILER_MUTATION_BLOCKED`, antes de validar payload ou escrever.
O bloqueio usa `canonicalPdvQaActivationEnabled(process.env, cervejariaId)`,
que consulta o seletor existente `tenantPdvActivation` e sua configuração
persistida `PDV_CANONICAL_TENANTS`; não depende de haver PDV/configuração válidos
nem aceita tenant ou fonte de ativação enviados no corpo da requisição.

LEGACY preserva CRUD, consultas e vínculos históricos. GETs backend e rotas
públicas de QR não foram removidos. **Esta correção retira a gestão legada da
interface canônica; não representa remoção física completa do legado.**
Nenhuma tabela, registro, vínculo histórico ou link QR antigo foi apagado.

## Arquivos do ajuste

- `backend/src/routes/trailers.ts`: guardas das quatro mutações.
- `frontend/src/pages/operacao/OperacaoConfiguracoesPage.tsx`: aba PDV, TAPs, QR, redirecionamento e contexto validado.
- `frontend/src/pages/ConfiguracoesPage.tsx`: encaminhamento da superfície antiga.
- `frontend/src/pages/TrailersPage.tsx`: barreira antes de montar CRUD LEGACY.
- `frontend/src/pages/SelecionarTrailerPage.tsx`: acesso direto canônico.
- `frontend/src/hooks/useOperacaoContexto.ts`: resolução/erro explícitos.
- `frontend/src/contexts/EventoContext.tsx`: consulta de legado somente com fonte confirmada.
- `frontend/src/App.tsx`: erro de contexto nas rotas de Operação.
- `frontend/src/components/operacao/PdvTapsSection.tsx`: ações responsivas.
- `frontend/src/components/operacao/PainelCaixaOperacao.tsx`: sem dependência de Trailer na sessão canônica.
- `frontend/src/components/OperationalSetupWizard.tsx`: orientação de TAPs pelo PDV canônico.
- `frontend/src/pages/DashboardPage.tsx` e `EventoPage.tsx`: consultas de Trailer somente em LEGACY.
- `e2e/pdv-settings.spec.ts` e `e2e/config/playwright.pdv-settings.config.ts`: UI com APIs simuladas.
- `backend/scripts/run-pdv-settings-disposable-qa.mjs` e `pdv-settings-trailer.isolated.test.mjs`: API com PostgreSQL descartável.
- Este documento: evidência e roteiro DEV.

## Validação focada

Executar na raiz, sem carregar ambiente PROD:

```powershell
npm.cmd run build --prefix backend
npm.cmd run build --prefix frontend
npx.cmd playwright test --config e2e/config/playwright.pdv-settings.config.ts
Push-Location backend
node --import ../scripts/node24-tsx-host.mjs --import tsx --test src/lib/canonical-pdv-operational-config.test.ts src/lib/pdv-tenant-activation.test.ts
node --import ../scripts/node24-tsx-host.mjs scripts/run-pdv-settings-disposable-qa.mjs
Pop-Location
```

Resultado do ajuste focado de parâmetro: build frontend aprovado; 12 cenários
de UI aprovados. Os 10 cenários abaixo vieram da correção anterior; o ajuste
acrescenta estados ligados/desligados e atualização após salvar. Resultado da
correção anterior: builds backend/frontend aprovados; 6 testes de configuração e
seletor aprovados; QA de API com 26 verificações aprovadas. A UI cobre 390px e
768px, redirecionamentos, PDV/TAP/QR corretos, ausência de chamadas a
`/api/trailers`, ausência de manutenção duplicada, carregamento, contexto
inválido/erro, LEGACY e restrição de funcionário. O teste de parâmetro confere
ausência de consultas de TAP/produto desligado, carregamento pelo ID do PDV
quando ligado, QR visível nos dois estados e persistência visual apenas após
resposta do PATCH e revalidação do contexto. Screenshots ficam em
`test-results/pdv-settings/` e foram inspecionados visualmente.

O QA de API usa Fastify.inject com as rotas reais e Prisma real. Identidades
de proprietário/funcionário são fornecidas pelo harness; não é certificação
de login/JWT. O PostgreSQL é um container de propriedade do runner, publicado
apenas em loopback na faixa 55439–55449, com armazenamento tmpfs e remoção
verificada por labels. A fixture contém somente Trailer, Evento e seu enum;
não executa migrations nem cutover. Ausência deliberada das tabelas de PDV
comprova que contexto inválido não enfraquece a guarda de mutação.

Cada recusa verifica todos os registros/timestamps e uma sequência incrementada
por trigger BEFORE INSERT/UPDATE/DELETE. A sequência detecta tentativas de
escrita mesmo que uma transação faça rollback. O CRUD LEGACY e payloads com
tenant falsificado são testados; IDs de outro tenant retornam 404. Funcionário
continua recebendo 403. Catálogo e permissões reais não são modificados.

## Conferência em DEV já migrado

1. Usar o processo DEV existente (:3002/:5202), autenticado como proprietário
   de um tenant já ativado. Não executar migrations/cutover ou alterar o seletor.
2. Em 390px e 768px, abrir `/operacao/configuracoes/trailers`: verificar destino
   `/operacao/configuracoes/pdv`, subtítulo e nome do PDV. Conferir também
   `/configuracoes/trailers` e aliases. Não deve haver CRUD de Trailer/unidade.
3. Com Network preservado desde o reload, filtrar `/api/trailers`: zero chamadas.
   A consulta de TAP deve usar o ID da única unidade em `/api/operacao/contexto`.
4. Abrir QR e conferir `/c/:slug/p/:pontoVendaId`; não enviar mensagens nem
   criar comandas para essa inspeção. Conferir que Operação não repete cadastro
   de TAPs. Funcionário não acessa as configurações.
5. Na aba Operação, alterar “Torneiras de chope” e aguardar o salvamento. Voltar
   à aba PDV: a manutenção de TAPs deve aparecer/desaparecer sem reiniciar a
   aplicação. Identificação do PDV e QR devem permanecer nos dois estados.
6. Simular contexto ausente/ambíguo apenas no teste de UI acima; não adulterar
   DEV nem provisionar uma unidade. Testar mutações recusadas apenas no QA
   descartável acima, evitando editar catálogo, permissões e estruturas reais.

Alterações locais e stashes preservados. Sem worktrees, sem acesso a PROD,
sem bateria integral de migração. Aceite manual DEV permanece pendente deste
roteiro; TAP-76 continua In Progress. `PROD_DEPLOY_REQUIRED: Yes` para uma
eventual entrega desta correção em PROD; nenhum deploy foi executado.

## Ajuste de modo no CANONICAL_PDV (09/10/2026)

O endpoint `GET /api/cervejaria/configuracao-operacional` agora retorna
`configurationSource` no nível superior, derivado do seletor persistido de
ativação: `CANONICAL_PDV` ou `LEGACY`. A interface só apresenta controles do
modo quando recebe `LEGACY` explicitamente; carregamento, erro e resposta sem
fonte confirmada não exibem controles legados. Em canônico, o painel mostra
somente “O PDV opera por caixa. Você pode associar uma ocorrência ao abrir o
caixa.” e não oferece criação de PDV.

O setup canônico pula a escolha de modo e envia apenas os recursos e a
conclusão do setup. O backend aceita essa conclusão sem `operationMode` no
caminho canônico, preservando a exigência de modo para setup LEGACY. Os
parâmetros de TAPs, estoque, cozinha e WhatsApp continuam salvando e
revalidando configuração/contexto. Nenhuma flag histórica foi limpa e APIs de
agenda não foram alteradas.

Arquivos adicionais deste ajuste: `backend/src/routes/cervejaria.ts`,
`backend/src/lib/operational-config.ts`,
`backend/src/lib/operational-config.test.ts`,
`frontend/src/components/OperationalCapabilitiesPanel.tsx`,
`frontend/src/components/OperationalSetupWizard.tsx` e
`e2e/pdv-settings.spec.ts`.

Validação executada: builds backend e frontend aprovados; 18 testes de
`operational-config.test.ts` aprovados; 17 testes Playwright focados aprovados
com `npx.cmd playwright test --config e2e/config/playwright.pdv-settings.config.ts`.
Os casos novos verificam seletor canônico ausente, LEGACY preservado, estados
de carregamento/erro, payload de setup sem campos legados e conclusão do setup.

Para conferir em DEV, publicar o commit no fluxo DEV existente e autenticar
como proprietário. Em `/operacao/configuracoes/operacao`, confirmar a
orientação por caixa e a ausência de seletor/criação de PDV; inspecionar o
PATCH de recursos/setup e confirmar que não contém `operationMode` nem
`plannedOperationsEnabled`. No setup inicial canônico, concluir e confirmar
que os recursos persistem. Em tenant LEGACY, confirmar que o seletor permanece
visível e que setup envia `operationMode`. Repetir no carregamento/erro
simulado apenas pela suíte Playwright. Nenhuma alteração em banco ou PROD foi
feita.

## Reorganização das configurações canônicas do PDV (09/10/2026)

No CANONICAL_PDV, Configurações agora apresenta Equipe | PDV | Aparência. A aba
Operação e o endereço `/operacao/configuracoes/operacao` redirecionam para PDV;
os aliases de Trailer e operações nas configurações da cervejaria também levam
à aba canônica. LEGACY mantém as abas Trailers e Operação e os controles de modo.

A aba PDV mantém a identificação da unidade e organiza os componentes atuais
em grupos nativos recolhíveis: Recursos do PDV; Atendimento e comandas; Tela de
comandas; Catálogo; Pagamentos e notificações; Portal do cliente; e Torneiras.
Os campos permanecem montados ao recolher os grupos, então rascunhos não são
perdidos. TAPs só monta com o parâmetro ativo e proprietário autorizado. PIX,
KPIs, layout, mesas, regras de cozinha, categorias, WhatsApp, portal e agenda
continuam usando seus componentes e contratos existentes. A Agenda permanece
no menu `/operacao/agenda`, sem cópia nas configurações. “Como começar a vender”
continua como ajuda secundária e seu fluxo não mostra seleção de modo.

Nenhuma API, schema, valor persistido, permissão ou regra de negócio foi
alterada. Os testes usam APIs simuladas e um diretório temporário próprio, sem
alterar dados reais: `test-results/pdv-settings-reorganization-20261009/`.

Validação executada: `npm.cmd run build --prefix frontend` aprovado e
`npx.cmd playwright test --config e2e/config/playwright.pdv-settings-reorg.config.ts`
aprovado (6 testes), em larguras 390px e 768px. Cobertura: abas e grupos,
parâmetros únicos e posicionados, orientação por caixa, aliases/redirecionamento,
rascunho ao recolher, endpoints de mesas/KPIs/layout/categorias/PIX/WhatsApp,
erros de salvamento, TAPs ligados/desligados, QR e URL do PDV, acesso à Agenda
pelo menu, ajuda sem modo e navegação LEGACY.

## Conferência em DEV

1. Usar o ambiente DEV já existente e autenticar como proprietário de tenant
   CANONICAL_PDV. Não alterar a ativação ou os parâmetros persistidos para testar.
2. Abrir `/operacao/configuracoes/pdv` em celular (390px) e tablet (768px).
   Conferir Equipe | PDV | Aparência, unidade única, grupos recolhíveis, ausência
   da aba Operação/Trailers e ausência de rolagem horizontal.
3. Abrir `/operacao/configuracoes/operacao` e `/configuracoes/operacao`;
   ambos devem terminar em `/operacao/configuracoes/pdv`. Conferir também
   `/configuracoes/trailers`, `/configuracoes/carretos` e
   `/configuracoes/clientes` redirecionando para PDV.
4. Recolher e reabrir Pagamentos e notificações com texto digitado no PIX;
   o rascunho deve permanecer. Para validar salvamento em DEV, usar tenant de QA
   expressamente reservado a testes; não alterar parâmetros de clientes reais.
   A suíte Playwright cobre PATCH e erro sem tocar em dados reais.
5. Conferir o grupo Torneiras conforme estado efetivo do parâmetro e usar o QR
   para confirmar que o link termina em `/p/<id-do-PDV>`. Agenda continua acessível
   no item próprio do menu `/operacao/agenda`.
6. Em tenant LEGACY, confirmar que Trailers e Operação continuam disponíveis.
   Não executar migrations, cutover, QA integral ou qualquer ação em PROD.
