# Inventário de rotas da trilha funcional

> Gerado por `backend/scripts/obs/functional-route-coverage.ts`. Não edite à mão: rode o script.

Rotas: **250** · na trilha: **246** (12 de atualização automática, registradas 1× a cada 10 min por pessoa) · fora de propósito: **4** (técnicas).

Colunas: **Ação** = `app.action.name`; **Tela** = `ui.screen`; **Frase** = de onde sai o "O que aconteceu" (`app.summary`) quando a ação dá certo:
`catálogo` (describe), `fato da regra` (addActionFact / transação), `handler`, `genérica (leitura)` = tradução · tela · status · SQL. Recusas sempre saem como "Recusado: <ação> · <motivo>".

| Método | Rota | Ação | Tradução | Tela | Emissão | Frase |
|---|---|---|---|---|---|---|
| GET | `/api/admin/cervejarias` | `admin.listar_empresas` | Admin listou empresas | Admin | sempre | genérica (leitura) |
| POST | `/api/admin/cervejarias` | `admin.criar_empresa` | Admin criou empresa | Admin | sempre | catálogo |
| GET | `/api/admin/cervejarias/:id` | `admin.consultar_empresa` | Admin abriu os detalhes da empresa | Admin | sempre | genérica (leitura) |
| PATCH | `/api/admin/cervejarias/:id` | `admin.alterar_empresa` | Admin alterou empresa | Admin | sempre | catálogo |
| PATCH | `/api/admin/cervejarias/:id/ativo` | `admin.ativar_desativar_empresa` | Admin ativou ou desativou empresa | Admin | sempre | catálogo |
| POST | `/api/admin/cervejarias/:id/branding/reextract` | `admin.extrair_cores_empresa` | Admin extraiu de novo as cores da empresa | Admin | sempre | catálogo |
| GET | `/api/admin/cervejarias/:id/configuracao-operacional` | `admin.consultar_configuracao_empresa` | Admin consultou a configuração da empresa | Admin | sempre | genérica (leitura) |
| PATCH | `/api/admin/cervejarias/:id/configuracao-operacional` | `admin.alterar_configuracao_empresa` | Admin alterou a configuração da empresa | Admin | sempre | catálogo |
| POST | `/api/admin/cervejarias/provision` | `admin.provisionar_empresa` | Admin provisionou empresa | Admin | sempre | catálogo |
| GET | `/api/admin/metricas/meses` | `admin.consultar_metricas` | Admin consultou métricas mensais | Admin | sempre | genérica (leitura) |
| GET | `/api/admin/settings` | `admin.consultar_configuracoes` | Admin consultou configurações da plataforma | Admin | sempre | genérica (leitura) |
| PATCH | `/api/admin/settings` | `admin.alterar_configuracoes` | Admin alterou configurações da plataforma | Admin | sempre | catálogo |
| GET | `/api/admin/settings/backups` | `admin.listar_backups` | Admin listou backups | Admin | sempre | genérica (leitura) |
| GET | `/api/admin/settings/backups/:filename` | `admin.baixar_backup` | Admin baixou backup | Admin | sempre | genérica (leitura) |
| POST | `/api/admin/settings/backups/run` | `admin.gerar_backup` | Admin gerou backup | Admin | sempre | catálogo |
| POST | `/api/admin/settings/smtp/test` | `admin.testar_email` | Admin testou o envio de e-mail | Admin | sempre | catálogo |
| POST | `/api/audit/events` | — | — | — | fora da trilha: lote de eventos de tela; cada evento já vira registro próprio | — |
| POST | `/api/auth/forgot-password` | `senha.solicitar_redefinicao` | Pediu link para redefinir a senha | Esqueci a senha | sempre | fato da regra |
| POST | `/api/auth/login` | `sessao.login` | Entrou no sistema | Login | sempre | fato da regra |
| POST | `/api/auth/logout` | `sessao.logout` | Saiu do sistema | Sair | sempre | catálogo |
| GET | `/api/auth/me` | `sessao.consultar` | Conferiu a sessão (quem está logado) | Início | sempre | genérica (leitura) |
| POST | `/api/auth/reset-password` | `senha.redefinir` | Redefiniu a senha pelo link | Nova senha | sempre | fato da regra |
| GET | `/api/cardapios` | `cardapio.listar` | Listou cardápios | Cardápio | sempre | genérica (leitura) |
| POST | `/api/cardapios` | `cardapio.criar` | Criou cardápio | Cardápio | sempre | catálogo |
| DELETE | `/api/cardapios/:id` | `cardapio.excluir` | Excluiu cardápio | Cardápio | sempre | catálogo |
| GET | `/api/cardapios/:id` | `cardapio.consultar` | Abriu os detalhes do cardápio | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/cardapios/:id` | `cardapio.alterar` | Alterou cardápio | Cardápio | sempre | catálogo |
| PATCH | `/api/cardapios/:id/ativo` | `cardapio.ativar_desativar` | Ativou ou desativou cardápio | Cardápio | sempre | catálogo |
| GET | `/api/cardapios/catalogo` | `cardapio.consultar_catalogo` | Consultou o catálogo do cardápio | Cardápio | sempre | genérica (leitura) |
| GET | `/api/cervejaria/branding` | `configuracao.consultar_marca` | Consultou a marca (logo e cores) | Aparência | sempre | genérica (leitura) |
| PATCH | `/api/cervejaria/branding` | `configuracao.alterar_marca` | Alterou a marca (cores e textos) | Aparência | sempre | catálogo |
| POST | `/api/cervejaria/branding/logo` | `configuracao.enviar_logo` | Enviou logo | Aparência | sempre | catálogo |
| DELETE | `/api/cervejaria/branding/portal-background` | `configuracao.remover_fundo_portal` | Removeu fundo do portal | Aparência | sempre | catálogo |
| POST | `/api/cervejaria/branding/portal-background` | `configuracao.enviar_fundo_portal` | Enviou fundo do portal | Aparência | sempre | catálogo |
| POST | `/api/cervejaria/branding/reextract` | `configuracao.extrair_cores` | Extraiu as cores do logo | Aparência | sempre | catálogo |
| PATCH | `/api/cervejaria/chave-pix` | `configuracao.alterar_chave_pix` | Alterou a chave PIX | Configurações | sempre | catálogo |
| GET | `/api/cervejaria/configuracao-operacional` | `configuracao.consultar_operacao` | Consultou as configurações da operação | Configurações da operação | sempre | genérica (leitura) |
| PATCH | `/api/cervejaria/configuracao-operacional` | `configuracao.alterar_operacao` | Alterou as configurações da operação | Configurações da operação | sempre | fato da regra |
| GET | `/api/cervejaria/configuracao-portal-alerta-balcao` | `configuracao.consultar_alerta_balcao` | Consultou o alerta de balcão do portal | Configurações do portal | sempre | genérica (leitura) |
| PUT | `/api/cervejaria/configuracao-portal-alerta-balcao` | `configuracao.alterar_alerta_balcao` | Alterou o alerta de balcão do portal | Configurações do portal | sempre | catálogo |
| GET | `/api/cervejaria/configuracao-portal-categorias` | `configuracao.consultar_categorias_portal` | Consultou as categorias do portal | Configurações do portal | sempre | genérica (leitura) |
| PUT | `/api/cervejaria/configuracao-portal-categorias` | `configuracao.alterar_categorias_portal` | Alterou as categorias do portal | Configurações do portal | sempre | catálogo |
| GET | `/api/cervejaria/dashboard` | `dashboard.consultar_empresa` | Abriu o dashboard da empresa | Quadro | sempre | genérica (leitura) |
| PATCH | `/api/cervejaria/operacao` | `configuracao.alterar_modo_operacao` | Alterou as preferências da tela de comandas | Configurações da operação | sempre | catálogo |
| GET | `/api/clientes` | `cliente.listar` | Listou clientes | Clientes | sempre | genérica (leitura) |
| POST | `/api/clientes` | `cliente.criar` | Cadastrou cliente | Clientes | sempre | catálogo |
| DELETE | `/api/clientes/:id` | `cliente.excluir` | Excluiu cliente | Clientes | sempre | catálogo |
| GET | `/api/clientes/:id` | `cliente.consultar` | Abriu o cadastro do cliente | Clientes | sempre | genérica (leitura) |
| PATCH | `/api/clientes/:id` | `cliente.alterar` | Alterou cadastro do cliente | Clientes | sempre | catálogo |
| POST | `/api/clientes/:id/anonimizar` | `cliente.anonimizar` | Anonimizou cliente (LGPD) | Clientes | sempre | catálogo |
| GET | `/api/clientes/:id/historico` | `cliente.consultar_historico` | Consultou o histórico do cliente | Clientes | sempre | genérica (leitura) |
| POST | `/api/clientes/:id/unir` | `cliente.unir` | Uniu cadastros duplicados do cliente | Clientes | sempre | catálogo |
| POST | `/api/clientes/find-or-create` | `cliente.buscar_ou_criar` | Identificou cliente pelo telefone (cria se não existe) | Clientes | sempre | catálogo |
| POST | `/api/comandas` | `comanda_evento.abrir` | Abriu comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| GET | `/api/comandas/:id` | `comanda_evento.consultar` | Abriu os detalhes da comanda (modo evento) | Comanda do evento | sempre | genérica (leitura) |
| POST | `/api/comandas/:id/cancelar` | `comanda_evento.cancelar` | Cancelou a comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| PATCH | `/api/comandas/:id/desconto` | `comanda_evento.aplicar_desconto` | Aplicou desconto na comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| POST | `/api/comandas/:id/itens` | `comanda_evento.lancar_itens` | Lançou item na comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| DELETE | `/api/comandas/:id/itens/:itemId` | `comanda_evento.cancelar_item` | Cancelou item da comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| POST | `/api/comandas/:id/itens/lancar` | `comanda_evento.lancar_itens_lote` | Lançou itens na comanda (modo evento) | Comanda do evento | sempre | fato da regra |
| GET | `/api/comandas/evento/:eventoId` | `comanda_evento.listar` | Listou comandas do evento | Comanda do evento | sempre | genérica (leitura) |
| GET | `/api/eventos` | `evento.listar` | Listou eventos | Eventos | sempre | genérica (leitura) |
| POST | `/api/eventos` | `evento.criar` | Criou evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:eventoId/caixa` | `evento_caixa.consultar` | Consultou o caixa do evento | Caixa do evento | sempre | genérica (leitura) |
| POST | `/api/eventos/:eventoId/caixa/abrir` | `evento_caixa.abrir` | Abriu o caixa do evento | Caixa do evento | sempre | fato da regra |
| POST | `/api/eventos/:eventoId/caixa/fechar` | `evento_caixa.fechar` | Fechou o caixa do evento | Caixa do evento | sempre | fato da regra |
| POST | `/api/eventos/:eventoId/caixa/movimentos` | `evento_caixa.registrar_movimento` | Registrou sangria ou suprimento no caixa do evento | Caixa do evento | sempre | fato da regra |
| GET | `/api/eventos/:eventoId/contas-pendentes` | `evento_conta_pendente.listar` | Listou contas pendentes do evento | Eventos | sempre | genérica (leitura) |
| POST | `/api/eventos/:eventoId/contas-pendentes/:contaId/pagamentos` | `evento_conta_pendente.receber` | Recebeu pagamento de conta pendente do evento | Eventos | sempre | fato da regra |
| DELETE | `/api/eventos/:id` | `evento.excluir` | Excluiu evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id` | `evento.consultar` | Abriu os detalhes do evento | Eventos | sempre | genérica (leitura) |
| PATCH | `/api/eventos/:id` | `evento.alterar` | Alterou evento | Eventos | sempre | catálogo |
| POST | `/api/eventos/:id/cancelar-agendamento` | `evento.cancelar_agendamento` | Cancelou o agendamento do evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id/cardapio` | `evento.consultar_cardapio` | Consultou o cardápio do evento | Eventos | sempre | genérica (leitura) |
| PUT | `/api/eventos/:id/cardapio` | `evento.alterar_cardapio` | Alterou o cardápio do evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id/dashboard` | `evento.consultar_dashboard` | Abriu o dashboard do evento | Eventos | sempre | genérica (leitura) |
| PATCH | `/api/eventos/:id/fechar` | `evento.fechar` | Encerrou evento | Eventos | sempre | catálogo |
| POST | `/api/eventos/:id/iniciar` | `evento.iniciar` | Iniciou evento | Eventos | sempre | catálogo |
| PATCH | `/api/eventos/:id/reabrir` | `evento.reabrir` | Reabriu evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id/resumo-executivo` | `evento.consultar_resumo` | Consultou o resumo executivo do evento | Eventos | sempre | genérica (leitura) |
| POST | `/api/eventos/:id/reverter-para-agendado` | `evento.reverter_para_agendado` | Voltou o evento para agendado | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id/taps` | `evento.listar_taps` | Listou as torneiras do evento | Eventos | sempre | genérica (leitura) |
| PATCH | `/api/eventos/:id/taps/:tapId/ativo` | `evento.ativar_tap` | Ativou ou desativou torneira do evento | Eventos | sempre | catálogo |
| DELETE | `/api/eventos/:id/taps/:tapId/chope` | `evento.remover_chope` | Removeu o chope de uma torneira do evento | Eventos | sempre | catálogo |
| PUT | `/api/eventos/:id/taps/:tapId/chope` | `evento.trocar_chope` | Trocou o chope de uma torneira do evento | Eventos | sempre | catálogo |
| GET | `/api/eventos/:id/transacoes` | `evento.listar_transacoes` | Listou as transações do evento | Eventos | sempre | genérica (leitura) |
| GET | `/api/eventos/:id/transacoes/csv` | `evento.exportar_transacoes` | Exportou as transações do evento (CSV) | Eventos | sempre | genérica (leitura) |
| GET | `/api/eventos/ativo` | `evento.consultar_ativo` | Consultou o evento ativo | Eventos | sempre | genérica (leitura) |
| GET | `/api/eventos/ativos` | `evento.listar_ativos` | Listou eventos ativos | Eventos | sempre | genérica (leitura) |
| GET | `/api/health` | — | — | — | fora da trilha: verificação de saúde (monitoramento), sem ação de pessoa | — |
| POST | `/api/observability/kibana-alert` | — | — | — | fora da trilha: webhook do alerta do Kibana (integração técnica) | — |
| GET | `/api/onboarding/readiness` | `onboarding.consultar_pendencias` | Consultou as pendências de configuração inicial | Início | sempre | genérica (leitura) |
| POST | `/api/operacao/agenda/agendamentos` | `agenda.agendar` | Criou agendamento | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas` | `agenda.criar` | Criou agenda | Agenda | sempre | catálogo |
| PATCH | `/api/operacao/agenda/agendas/:agendaId` | `agenda.alterar` | Alterou agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas/:agendaId/gerar` | `agenda.gerar_ocorrencias` | Gerou os dias da agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas/:id/arquivar` | `agenda.arquivar` | Arquivou agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas/:id/interromper` | `agenda.interromper` | Interrompeu agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas/:id/retomar` | `agenda.retomar` | Retomou agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/agendas/:id/salvar-e-ativar` | `agenda.ativar` | Salvou e ativou agenda | Agenda | sempre | catálogo |
| GET | `/api/operacao/agenda/agendas/arquivadas` | `agenda.listar_arquivadas` | Listou agendas arquivadas | Agenda | sempre | genérica (leitura) |
| GET | `/api/operacao/agenda/ocorrencias` | `agenda.listar_ocorrencias` | Consultou a agenda | Agenda | sempre | genérica (leitura) |
| POST | `/api/operacao/agenda/ocorrencias` | `agenda.criar_ocorrencia` | Criou um dia avulso na agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/ocorrencias/:id/cancelar` | `agenda.cancelar_ocorrencia` | Cancelou um dia da agenda | Agenda | sempre | catálogo |
| POST | `/api/operacao/agenda/ocorrencias/:id/restaurar` | `agenda.restaurar_ocorrencia` | Restaurou um dia da agenda | Agenda | sempre | catálogo |
| GET | `/api/operacao/bar` | `bar.consultar_fila` | Consultou a fila do bar | Bar | sempre | genérica (leitura) |
| PATCH | `/api/operacao/bar/:id/status` | `bar.avancar_pedido` | Bar avançou o pedido | Bar | sempre | catálogo |
| PATCH | `/api/operacao/bar/:pedidoId/itens/:itemId/confirmar-cancelamento` | `bar.confirmar_cancelamento` | Bar confirmou cancelamento de item | Bar | sempre | fato da regra |
| GET | `/api/operacao/caixa` | `caixa.consultar` | Consultou o caixa | Caixa | sempre | genérica (leitura) |
| POST | `/api/operacao/caixa/abrir` | `caixa.abrir` | Abriu o caixa | Caixa | sempre | catálogo |
| GET | `/api/operacao/caixa/cardapio` | `caixa.consultar_cardapio` | Consultou o cardápio do caixa | Caixa | sempre | genérica (leitura) |
| PUT | `/api/operacao/caixa/cardapio` | `caixa.alterar_cardapio` | Alterou o cardápio do caixa | Caixa | sempre | fato da regra |
| PATCH | `/api/operacao/caixa/cardapio/preco` | `caixa.alterar_preco` | Alterou preço no cardápio | Caixa | sempre | fato da regra |
| POST | `/api/operacao/caixa/fechar` | `caixa.fechar` | Fechou o caixa | Caixa | sempre | fato da regra |
| POST | `/api/operacao/caixa/movimentos` | `caixa.registrar_movimento` | Registrou sangria ou suprimento | Caixa | sempre | fato da regra |
| POST | `/api/operacao/caixa/movimentos/:movimentoId/corrigir` | `caixa.corrigir_movimento` | Corrigiu sangria ou suprimento | Caixa | sempre | fato da regra |
| GET | `/api/operacao/caixa/sessoes/:sessaoId` | `caixa.consultar_sessao` | Consultou uma sessão de caixa | Caixa | sempre | genérica (leitura) |
| GET | `/api/operacao/caixa/sessoes/:sessaoId/comandas` | `caixa.listar_comandas` | Listou as comandas de uma sessão de caixa | Caixa | sempre | genérica (leitura) |
| POST | `/api/operacao/caixa/sessoes/:sessaoId/encerramento-administrativo` | `caixa.encerrar_administrativo` | Encerrou o caixa administrativamente | Caixa | sempre | fato da regra |
| GET | `/api/operacao/caixa/sessoes/:sessaoId/recebimentos-anteriores` | `caixa.consultar_recebimentos_anteriores` | Consultou recebimentos de turnos anteriores | Caixa | sempre | genérica (leitura) |
| GET | `/api/operacao/caixa/taps` | `caixa.listar_taps` | Listou as torneiras no caixa | Caixa | sempre | genérica (leitura) |
| DELETE | `/api/operacao/caixa/taps/:tapId/chope` | `caixa.remover_chope` | Removeu o chope de uma torneira | Caixa | sempre | fato da regra |
| PUT | `/api/operacao/caixa/taps/:tapId/chope` | `caixa.trocar_chope` | Trocou o chope de uma torneira | Caixa | sempre | fato da regra |
| PATCH | `/api/operacao/capacidades` | `configuracao.alterar_capacidades` | Alterou capacidades da operação (cozinha, bar, estoque…) | Configurações da operação | sempre | catálogo |
| GET | `/api/operacao/cardapios` | `cardapio.listar` | Listou cardápios | Cardápio | sempre | genérica (leitura) |
| POST | `/api/operacao/cardapios` | `cardapio.criar` | Criou cardápio | Cardápio | sempre | catálogo |
| DELETE | `/api/operacao/cardapios/:id` | `cardapio.excluir` | Excluiu cardápio | Cardápio | sempre | catálogo |
| GET | `/api/operacao/cardapios/:id` | `cardapio.consultar` | Abriu os detalhes do cardápio | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/operacao/cardapios/:id` | `cardapio.alterar` | Alterou cardápio | Cardápio | sempre | catálogo |
| PATCH | `/api/operacao/cardapios/:id/ativo` | `cardapio.ativar_desativar` | Ativou ou desativou cardápio | Cardápio | sempre | catálogo |
| GET | `/api/operacao/cardapios/catalogo` | `cardapio.consultar_catalogo` | Consultou o catálogo do cardápio | Cardápio | sempre | genérica (leitura) |
| GET | `/api/operacao/comandas` | `comanda.filtrar` | Listou comandas | Comandas | sempre | handler |
| POST | `/api/operacao/comandas` | `comanda.abrir` | Abriu comanda | Nova comanda | sempre | fato da regra |
| DELETE | `/api/operacao/comandas/:comandaId/itens/:itemId` | `comanda.cancelar_item` | Cancelou item da comanda | Comanda | sempre | fato da regra |
| PATCH | `/api/operacao/comandas/:comandaId/itens/:itemId` | `comanda.alterar_item` | Alterou item da comanda | Comanda | sempre | fato da regra |
| GET | `/api/operacao/comandas/:id` | `comanda.consultar` | Abriu os detalhes da comanda | Comanda | sempre | handler |
| POST | `/api/operacao/comandas/:id/atendimento-balcao` | `comanda.atender_balcao` | Atendeu no balcão | Comanda | sempre | catálogo |
| POST | `/api/operacao/comandas/:id/cancelar` | `comanda.cancelar` | Cancelou a comanda | Comanda | sempre | fato da regra |
| PATCH | `/api/operacao/comandas/:id/cliente` | `comanda.vincular_cliente` | Associou cliente à comanda | Comanda | sempre | fato da regra |
| PATCH | `/api/operacao/comandas/:id/desconto` | `comanda.aplicar_desconto` | Aplicou desconto na comanda | Comanda | sempre | fato da regra |
| GET | `/api/operacao/comandas/:id/espelho-turno` | `comanda.espelho_turno` | Consultou o espelho do turno da comanda | Comanda | sempre | genérica (leitura) |
| POST | `/api/operacao/comandas/:id/pagamentos` | `comanda.fechar` | Fechou a comanda (pagamento) | Pagamento | sempre | fato da regra |
| POST | `/api/operacao/comandas/:id/pedidos` | `comanda.lancar_itens` | Lançou itens na comanda | Adicionar itens | sempre | fato da regra |
| PATCH | `/api/operacao/comandas/:id/pedidos/:pedidoId/cliente-avisado` | `comanda.avisar_cliente` | Marcou que o cliente foi avisado | Comanda | sempre | fato da regra |
| DELETE | `/api/operacao/comandas/:id/solicitacao-pagamento` | `comanda.cancelar_solicitacao_pagamento` | Cancelou a solicitação de pagamento | Pagamento | sempre | fato da regra |
| POST | `/api/operacao/comandas/fechar-grupo` | `comanda.fechar_grupo` | Fechou comandas em grupo | Pagamento | sempre | fato da regra |
| PATCH | `/api/operacao/config` | `configuracao.alterar_modulos` | Alterou módulos da operação | Configurações da operação | sempre | catálogo |
| GET | `/api/operacao/contas-pendentes` | `conta_pendente.listar` | Listou contas pendentes | Contas pendentes | sempre | genérica (leitura) |
| POST | `/api/operacao/contas-pendentes/:id/pagamentos` | `conta_pendente.receber` | Recebeu pagamento de conta pendente | Contas pendentes | sempre | fato da regra |
| GET | `/api/operacao/contas-pendentes/resumo` | `conta_pendente.consultar_resumo` | Consultou o resumo de recebimentos de contas pendentes | Contas pendentes | sempre | genérica (leitura) |
| GET | `/api/operacao/contexto` | `configuracao.consultar_contexto` | Carregou a configuração da operação (ao abrir o sistema) | Início | sempre | genérica (leitura) |
| GET | `/api/operacao/cozinha` | `cozinha.consultar_fila` | Consultou a fila da cozinha | Cozinha | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| PATCH | `/api/operacao/cozinha/:id/status` | `cozinha.avancar_pedido` | Cozinha avançou o pedido | Cozinha | sempre | catálogo |
| PATCH | `/api/operacao/cozinha/:pedidoId/itens/:itemId/confirmar-cancelamento` | `cozinha.confirmar_cancelamento` | Cozinha confirmou cancelamento de item | Cozinha | sempre | fato da regra |
| GET | `/api/operacao/dashboard` | `dashboard.consultar` | Abriu o dashboard | Quadro do turno | sempre | genérica (leitura) |
| GET | `/api/operacao/dashboard/produtos` | `dashboard.consultar_produtos` | Consultou o ranking de produtos do dashboard | Quadro do turno | sempre | genérica (leitura) |
| GET | `/api/operacao/dashboard/produtos/:produtoId` | `dashboard.consultar_produto` | Consultou um produto no dashboard | Quadro do turno | sempre | genérica (leitura) |
| GET | `/api/operacao/estoque` | `estoque.consultar` | Consultou o estoque | Estoque | sempre | genérica (leitura) |
| POST | `/api/operacao/estoque/ajuste` | `estoque.ajuste` | Ajustou o estoque | Estoque | sempre | fato da regra |
| POST | `/api/operacao/estoque/entrada` | `estoque.entrada` | Deu entrada no estoque | Estoque | sempre | fato da regra |
| PUT | `/api/operacao/estoque/minimo` | `estoque.definir_minimo` | Definiu o estoque mínimo | Estoque | sempre | fato da regra |
| POST | `/api/operacao/estoque/saida` | `estoque.saida` | Deu saída no estoque | Estoque | sempre | fato da regra |
| GET | `/api/operacao/pontos-venda` | `ponto_venda.listar` | Listou pontos de venda | Pontos de venda | sempre | genérica (leitura) |
| POST | `/api/operacao/pontos-venda` | `ponto_venda.criar` | Criou ponto de venda | Pontos de venda | sempre | catálogo |
| GET | `/api/operacao/produtos` | `produto.listar` | Listou produtos | Cardápio | sempre | genérica (leitura) |
| POST | `/api/operacao/produtos` | `produto.criar` | Cadastrou produto | Cardápio | sempre | catálogo |
| DELETE | `/api/operacao/produtos/:id` | `produto.excluir` | Excluiu produto | Cardápio | sempre | catálogo |
| PUT | `/api/operacao/produtos/:id` | `produto.alterar` | Alterou produto | Cardápio | sempre | catálogo |
| GET | `/api/operacao/produtos/:id/combo` | `produto.consultar_combo` | Consultou a composição do combo | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/operacao/produtos/:id/combo` | `produto.definir_combo` | Alterou a composição do combo | Cardápio | sempre | catálogo |
| POST | `/api/operacao/produtos/:id/converter-combo` | `produto.converter_combo` | Converteu produto em combo | Cardápio | sempre | catálogo |
| GET | `/api/operacao/produtos/:id/opcionais` | `produto.consultar_opcionais` | Consultou os opcionais do produto | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/operacao/produtos/:id/opcionais` | `produto.definir_opcionais` | Definiu os opcionais do produto | Cardápio | sempre | catálogo |
| GET | `/api/operacao/produtos/categorias` | `produto.listar_categorias` | Listou categorias de produto | Cardápio | sempre | genérica (leitura) |
| POST | `/api/operacao/produtos/categorias` | `produto.criar_categoria` | Criou categoria de produto | Cardápio | sempre | catálogo |
| DELETE | `/api/operacao/produtos/categorias/:id` | `produto.excluir_categoria` | Excluiu categoria de produto | Cardápio | sempre | catálogo |
| PUT | `/api/operacao/produtos/categorias/:id` | `produto.alterar_categoria` | Alterou categoria de produto | Cardápio | sempre | catálogo |
| PUT | `/api/operacao/produtos/categorias/ordem` | `produto.ordenar_categorias` | Mudou a ordem das categorias | Cardápio | sempre | catálogo |
| GET | `/api/operacao/produtos/opcionais` | `opcional.listar` | Listou opcionais | Cardápio | sempre | genérica (leitura) |
| POST | `/api/operacao/produtos/opcionais` | `opcional.criar` | Criou opcional | Cardápio | sempre | catálogo |
| DELETE | `/api/operacao/produtos/opcionais/:id` | `opcional.excluir` | Excluiu opcional | Cardápio | sempre | catálogo |
| PUT | `/api/operacao/produtos/opcionais/:id` | `opcional.alterar` | Alterou opcional | Cardápio | sempre | catálogo |
| POST | `/api/operacao/vendas` | `venda_avulsa.registrar` | Registrou venda avulsa (sem comanda aberta) | Venda avulsa | sempre | fato da regra |
| GET | `/api/operacao/write-freeze-status` | `sistema.consultar_bloqueio_escrita` | Conferiu se o sistema está em manutenção (escrita bloqueada) | Início | sempre | genérica (leitura) |
| POST | `/api/pagamentos/comandas/:id/fechar` | `comanda_evento.fechar` | Fechou a comanda (modo evento, pagamento) | Pagamento do evento | sempre | fato da regra |
| POST | `/api/pagamentos/fechar-grupo` | `comanda_evento.fechar_grupo` | Fechou comandas em grupo (modo evento) | Pagamento do evento | sempre | fato da regra |
| POST | `/api/pedidos/:id/confirmar` | `pedido_portal.confirmar` | Confirmou pedido do portal (modo evento) | Pedidos do portal | sempre | catálogo |
| POST | `/api/pedidos/:id/recusar` | `pedido_portal.recusar` | Recusou pedido do portal do cliente (modo evento) | Pedidos do portal | sempre | catálogo |
| GET | `/api/pedidos/eventos/:eventoId/pedidos` | `pedido_portal.listar` | Listou pedidos do portal (modo evento) | Pedidos do portal | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/produtos` | `produto.listar` | Listou produtos | Cardápio | sempre | genérica (leitura) |
| POST | `/api/produtos` | `produto.criar` | Cadastrou produto | Cardápio | sempre | catálogo |
| DELETE | `/api/produtos/:id` | `produto.excluir` | Excluiu produto | Cardápio | sempre | catálogo |
| GET | `/api/produtos/:id` | `produto.consultar` | Abriu os detalhes do produto | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/produtos/:id` | `produto.alterar` | Alterou produto | Cardápio | sempre | catálogo |
| PATCH | `/api/produtos/:id/ativo` | `produto.ativar_desativar` | Ativou ou desativou produto | Cardápio | sempre | catálogo |
| GET | `/api/produtos/:id/opcionais` | `produto.consultar_opcionais` | Consultou os opcionais do produto | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/produtos/:id/opcionais` | `produto.definir_opcionais` | Definiu os opcionais do produto | Cardápio | sempre | catálogo |
| GET | `/api/produtos/categorias-comanda/ordem` | `produto.consultar_ordem_categorias` | Consultou a ordem das categorias | Cardápio | sempre | genérica (leitura) |
| PUT | `/api/produtos/categorias-comanda/ordem` | `produto.ordenar_categorias` | Mudou a ordem das categorias | Cardápio | sempre | catálogo |
| GET | `/api/produtos/opcionais` | `opcional.listar` | Listou opcionais | Cardápio | sempre | genérica (leitura) |
| POST | `/api/produtos/opcionais` | `opcional.criar` | Criou opcional | Cardápio | sempre | catálogo |
| DELETE | `/api/produtos/opcionais/:id` | `opcional.excluir` | Excluiu opcional | Cardápio | sempre | catálogo |
| PUT | `/api/produtos/opcionais/:id` | `opcional.alterar` | Alterou opcional | Cardápio | sempre | catálogo |
| GET | `/api/public/cervejarias/:slug/info` | `portal.consultar_empresa` | Cliente abriu o portal (dados da empresa) | Portal PDV | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cardapio` | `portal.consultar_cardapio` | Cliente consultou o cardápio no portal | Portal PDV | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cardapio/categorias` | `portal.consultar_categorias` | Cliente consultou as categorias no portal | Portal PDV | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cliente-por-telefone` | `portal.identificar_cliente` | Portal procurou o cliente pelo telefone | Portal PDV | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda` | `portal.consultar_comanda` | Cliente consultou a comanda no portal | Portal PDV | sempre | genérica (leitura) |
| POST | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/pedidos` | `portal.fazer_pedido` | Cliente fez pedido pelo portal | Cardápio do portal | sempre | fato da regra |
| POST | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/solicitar-pagamento` | `portal.solicitar_pagamento` | Cliente pediu a conta pelo portal | Pedir a conta | sempre | catálogo |
| POST | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comandas` | `portal.abrir_comanda` | Cliente abriu comanda pelo portal (QR code) | Portal PDV | sempre | catálogo |
| GET | `/api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/info` | `portal.consultar_ponto_venda` | Cliente abriu o portal do ponto de venda | Portal PDV | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/trailers/:trailerId/cliente-por-telefone` | `portal_evento.identificar_cliente` | Portal do evento procurou o cliente pelo telefone | Portal do evento | sempre | genérica (leitura) |
| GET | `/api/public/cervejarias/:slug/trailers/:trailerId/info` | `portal_evento.consultar_trailer` | Cliente abriu o portal do trailer (evento) | Portal do evento | sempre | genérica (leitura) |
| POST | `/api/public/cervejarias/:slug/trailers/:trailerId/sessao` | `portal_evento.entrar` | Cliente entrou no portal do evento | Portal do evento | sempre | catálogo |
| GET | `/api/public/cliente/cardapio` | `portal_evento.consultar_cardapio` | Cliente consultou o cardápio no portal do evento | Portal do evento | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/public/cliente/comanda` | `portal_evento.consultar_comanda` | Cliente consultou a comanda no portal do evento | Portal do evento | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| POST | `/api/public/cliente/logout` | `portal.sair` | Cliente saiu do portal | Portal do evento | sempre | catálogo |
| GET | `/api/public/cliente/pedidos` | `portal_evento.listar_pedidos` | Cliente listou os pedidos no portal do evento | Portal do evento | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| POST | `/api/public/cliente/pedidos` | `portal_evento.fazer_pedido` | Cliente fez pedido pelo portal do evento | Portal do evento | sempre | fato da regra |
| POST | `/api/public/cliente/pedidos/:id/cancelar` | `portal_evento.cancelar_pedido` | Cliente cancelou pedido no portal do evento | Portal do evento | sempre | catálogo |
| GET | `/api/public/dev/app-origin` | `sistema.consultar_origem_app` | Consultou o endereço do app (desenvolvimento) | Técnico (ambiente de desenvolvimento) | sempre | genérica (leitura) |
| DELETE | `/api/push/subscribe` | `notificacao.desativar` | Desativou notificações no aparelho | Notificações | sempre | catálogo |
| POST | `/api/push/subscribe` | `notificacao.ativar` | Ativou notificações no aparelho | Notificações | sempre | catálogo |
| GET | `/api/push/vapid-public-key` | `notificacao.consultar_chave` | Preparou notificações no aparelho | Notificações | sempre | genérica (leitura) |
| GET | `/api/ranking/evento/:eventoId` | `ranking.consultar_evento` | Consultou o ranking do evento | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/evento/:eventoId/periodo` | `ranking.consultar_evento_periodo` | Consultou o ranking do evento por período | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/pdv/:pontoVendaId` | `ranking.consultar_pdv` | Consultou o ranking do ponto de venda | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/pdv/:pontoVendaId/agendas/:agendaId` | `ranking.consultar_pdv_agenda` | Consultou o ranking de uma agenda | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/pdv/:pontoVendaId/ocorrencias` | `ranking.consultar_pdv_ocorrencias` | Consultou o ranking por dia da agenda | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/pdv/:pontoVendaId/periodo` | `ranking.consultar_pdv_periodo` | Consultou o ranking do ponto de venda por período | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ranking/serie/:serieId` | `ranking.consultar_serie` | Consultou o ranking de uma série de eventos | Ranking | 1× a cada 10 min por pessoa (polling) | genérica (leitura) |
| GET | `/api/ready` | — | — | — | fora da trilha: verificação de prontidão (deploy), sem ação de pessoa | — |
| GET | `/api/relatorios/evento/:eventoId` | `relatorio.consultar_evento` | Consultou o relatório do evento | Relatórios | sempre | genérica (leitura) |
| GET | `/api/relatorios/evento/:eventoId/csv` | `relatorio.exportar_evento` | Exportou o relatório do evento (CSV) | Relatórios | sempre | genérica (leitura) |
| GET | `/api/taps` | `tap.listar` | Listou torneiras | Torneiras | sempre | genérica (leitura) |
| POST | `/api/taps` | `tap.criar` | Cadastrou torneira | Torneiras | sempre | catálogo |
| DELETE | `/api/taps/:id` | `tap.excluir` | Excluiu torneira | Torneiras | sempre | catálogo |
| PUT | `/api/taps/:id` | `tap.alterar` | Alterou torneira | Torneiras | sempre | catálogo |
| PATCH | `/api/taps/:id/ativo` | `tap.ativar_desativar` | Ativou ou desativou torneira | Torneiras | sempre | catálogo |
| GET | `/api/trailers` | `trailer.listar` | Listou trailers | Trailers | sempre | genérica (leitura) |
| POST | `/api/trailers` | `trailer.criar` | Cadastrou trailer | Trailers | sempre | catálogo |
| DELETE | `/api/trailers/:id` | `trailer.excluir` | Excluiu trailer | Trailers | sempre | catálogo |
| PUT | `/api/trailers/:id` | `trailer.alterar` | Alterou trailer | Trailers | sempre | catálogo |
| PATCH | `/api/trailers/:id/ativo` | `trailer.ativar_desativar` | Ativou ou desativou trailer | Trailers | sempre | catálogo |
| GET | `/api/trailers/operacional` | `trailer.listar_operacao` | Listou trailers em operação | Selecionar trailer | sempre | genérica (leitura) |
| GET | `/api/usuarios` | `equipe.listar` | Listou a equipe | Equipe | sempre | genérica (leitura) |
| POST | `/api/usuarios` | `equipe.cadastrar` | Cadastrou membro da equipe | Equipe | sempre | catálogo |
| PATCH | `/api/usuarios/:id/permissoes-operacao` | `equipe.alterar_permissoes` | Alterou permissões de membro da equipe | Equipe | sempre | catálogo |
| POST | `/api/vendas-avulsas` | `venda_avulsa.registrar_evento` | Registrou venda avulsa (modo evento) | Venda avulsa | sempre | fato da regra |
