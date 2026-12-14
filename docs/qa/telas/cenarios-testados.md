# Cenários testados

Resultado da rodada completa de 13/12/2026, já com a proteção contra resposta perdida, contagem em branco e telefone incompleto: **558 execuções passaram e 1 foi pulada**, em 368 cenários. Na rodada completa, 3 execuções (DSH-S10 no computador e no celular, ADM-X03 no celular) reprovaram por lentidão da máquina; os dois testes foram ajustados e passaram ao repetir. Os cenários de tela rodam no computador e no celular; os que só conversam com o servidor rodam uma vez.

Legenda: ✔ passou · – não se aplica · pulado = desligado no próprio teste.

Este é o retrato desta data. A lista viva é `e2e/release/support/catalog.ts`, e como rodar está em [e2e/README.md](../../../e2e/README.md).


## Administração das empresas (8)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| ADM-S01 | listar, ativar e desativar empresa | ✔ | – | `adm.spec.ts` |
| ADM-S02 | empresa provisionada pelo Admin nasce canônica | ✔ | – | `adm.spec.ts` |
| ADM-S03 | teste de e-mail sem SMTP configurado explica o que falta | ✔ | – | `adm.spec.ts` |
| ADM-S04 | lista de backups é só do administrador | ✔ | – | `adm.spec.ts` |
| ADM-S05 | reextrair branding | ✔ | – | `adm.spec.ts` |
| ADM-X01 | atendente e dono em /api/admin dão 403 | ✔ | – | `adm.spec.ts` |
| ADM-X02 | slug duplicado não quebra o provisionamento | ✔ | – | `adm.spec.ts` |
| ADM-X03 | textos admin sem acentuação corrompida | ✔ | ✔ | `adm.spec.ts` |

## Agenda (7)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| AGD-S01 | criar, editar, arquivar, interromper e gerar ocorrências | ✔ | – | `agd.spec.ts` |
| AGD-S02 | cancelar e restaurar ocorrência | ✔ | – | `agd.spec.ts` |
| AGD-S03 | ocorrência associada aparece no caixa | ✔ | – | `agd.spec.ts` |
| AGD-X01 | conflito de horário dá 409 AGENDA_HORARIO_CONFLITO | ✔ | – | `agd.spec.ts` |
| AGD-X02 | intervalo atravessando a meia-noite dá 400 | ✔ | – | `agd.spec.ts` |
| AGD-X03 | agenda arquivada não gera novas datas | ✔ | – | `agd.spec.ts` |
| AGD-X04 | sem agenda.manage dá 403 com controle positivo | ✔ | – | `agd.spec.ts` |

## Entrar, sair e senha (10)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| AUT-S01 | login e logout | ✔ | ✔ | `aut.spec.ts` |
| AUT-S02 | esqueci a senha e redefinição | ✔ | – | `aut.spec.ts` |
| AUT-S03 | /me reflete papel e permissões | ✔ | – | `aut.spec.ts` |
| AUT-S04 | troca de usuário no mesmo dispositivo | ✔ | ✔ | `aut.spec.ts` |
| AUT-X01 | credencial inválida dá 401 com mensagem genérica | ✔ | – | `aut.spec.ts` |
| AUT-X02 | empresa inativa dá 403 | ✔ | – | `aut.spec.ts` |
| AUT-X03 | rate limit de login | ✔ | – | `aut.spec.ts` |
| AUT-X04 | token adulterado leva ao login | ✔ | ✔ | `aut.spec.ts` |
| AUT-X05 | ADMIN em rota de empresa dá 404 e front manda para /admin | ✔ | ✔ | `aut.spec.ts` |
| AUT-X06 | rota inexistente cai no CatchAll | ✔ | ✔ | `aut.spec.ts` |

## Produtos e cardápios (8)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| CAT-S01 | CRUD de produto, opcional e categoria | ✔ | – | `cat.spec.ts` |
| CAT-S02 | cardápio salvo criar e ativar | ✔ | – | `cat.spec.ts` |
| CAT-S03 | desativar produto tira do PDV e do portal | ✔ | – | `cat.spec.ts` |
| CAT-S04 | preço no escopo TURNO com catalog.shift.manage | ✔ | – | `cat.spec.ts` |
| CAT-S05 | preço TEMPLATE com catalog.manage | ✔ | – | `cat.spec.ts` |
| CAT-X01 | sem catalog.manage: escritas 403, tela redireciona, GET liberado | ✔ | ✔ | `cat.spec.ts` |
| CAT-X02 | TURNO sem catalog.shift.manage dá 403 | ✔ | – | `cat.spec.ts` |
| CAT-X03 | produto inativo não pode ser vendido | ✔ | – | `cat.spec.ts` |

## Ajustes do ponto de venda (12)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| CFG-S01 | grupos do PDV persistem e afetam a operação | ✔ | – | `cfg.spec.ts` |
| CFG-S02 | aparência aceita cor válida | ✔ | – | `cfg.spec.ts` |
| CFG-S03 | quantidade de mesas | ✔ | – | `cfg.spec.ts` |
| CFG-S04 | torneiras do PDV | ✔ | – | `cfg.spec.ts` |
| CFG-S05 | perfil visual da cozinha salva preferência local | ✔ | ✔ | `cfg.spec.ts` |
| CFG-X01 | atendente não acessa configurações | ✔ | ✔ | `cfg.spec.ts` |
| CFG-X02 | tentar EVENTO dá 409 CANONICAL_PDV_MODE_CHANGE_UNSUPPORTED | ✔ | – | `cfg.spec.ts` |
| CFG-X03 | cadastro de trailer do modelo antigo não existe mais | ✔ | – | `cfg.spec.ts` |
| CFG-X04 | fechar com pedido pendente sem cobrar no lançamento dá 400 | ✔ | – | `cfg.spec.ts` |
| CFG-X05 | upload com tipo inválido dá 400 | ✔ | – | `cfg.spec.ts` |
| CFG-X06 | desligar cozinha com pedidos ativos dá 409 | ✔ | – | `cfg.spec.ts` |
| CFG-X07 | abas trailers e operacao legadas não ficam no canônico | ✔ | ✔ | `cfg.spec.ts` |

## Clientes (4)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| CLI-S01 | CRUD de cliente e histórico | ✔ | – | `cli.spec.ts` |
| CLI-S02 | dono une clientes | ✔ | – | `cli.spec.ts` |
| CLI-X01 | atendente não une nem exclui clientes | ✔ | – | `cli.spec.ts` |
| CLI-X02 | telefone duplicado dá 409 | ✔ | – | `cli.spec.ts` |

## Comandas (35)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| CMD-S21 | propagates a corrected client name to open commands and preserves custom aliases | ✔ | pulado | `client-name-propagation.spec.ts` |
| CMD-S01 | abre comanda de mesa com cliente, chope por volume e porção com opcional | ✔ | – | `cmd.spec.ts` |
| CMD-S02 | altera a quantidade de item não enviado à cozinha | ✔ | – | `cmd.spec.ts` |
| CMD-S03 | cancela item não entregue e devolve ao estoque | ✔ | – | `cmd.spec.ts` |
| CMD-S04 | dono cancela item já entregue com motivo e tratamento de estoque | ✔ | – | `cmd.spec.ts` |
| CMD-S16 | atendente cancela parcialmente e totalmente item entregue pela comanda autenticada | ✔ | ✔ | `cmd.spec.ts` |
| CMD-S05 | aplica desconto na comanda | ✔ | – | `cmd.spec.ts` |
| CMD-S06 | pagamento dividido em dinheiro com troco, PIX, débito e crédito | ✔ | – | `cmd.spec.ts` |
| CMD-S07 | fecha comandas em grupo com um pagamento | ✔ | – | `cmd.spec.ts` |
| CMD-S08 | deixa conta pendente e recebe depois em parcelas | ✔ | – | `cmd.spec.ts` |
| CMD-S09 | venda avulsa e estorno pela cozinha | ✔ | – | `cmd.spec.ts` |
| CMD-S10 | links de WhatsApp da comanda abrem wa.me com número e resumo | ✔ | ✔ | `cmd.spec.ts` |
| CMD-S11 | dois navegadores veem a comanda atualizar em tempo real | ✔ | ✔ | `cmd.spec.ts` |
| RT-17 | handshake autenticado, room tenant-bound, negação e reconexão | ✔ | – | `cmd.spec.ts` |
| CMD-S12 | tela de comandas não transborda horizontalmente | ✔ | ✔ | `cmd.spec.ts` |
| CMD-X01 | cobrar comanda sem itens é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X02 | soma dos pagamentos diferente do total é recusada | ✔ | – | `cmd.spec.ts` |
| CMD-X03 | valor recebido menor que o devido é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X04 | troco fora do dinheiro é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X05 | desconto maior que o subtotal é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X06 | venda avulsa não aceita desconto posterior | ✔ | – | `cmd.spec.ts` |
| CMD-X07 | desconto sem permissão é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X08 | fechar com cozinha pendente é bloqueado e passa com as duas flags | ✔ | – | `cmd.spec.ts` |
| CMD-X09 | item já pago com a comanda aberta não pode ser cancelado; o que falta pagar pode | ✔ | – | `cmd.spec.ts` |
| CMD-X16 | cancelamento entregue recusa comanda fechada e acesso de outro tenant | ✔ | – | `cmd.spec.ts` |
| CMD-X10 | chave de idempotência reutilizada em outro item é recusada | ✔ | – | `cmd.spec.ts` |
| CMD-X11 | comanda com pagamento não pode ser cancelada | ✔ | – | `cmd.spec.ts` |
| CMD-X12 | conta pendente exige cliente com telefone | ✔ | – | `cmd.spec.ts` |
| CMD-X13 | fechamento em grupo com IDs duplicados é recusado | ✔ | – | `cmd.spec.ts` |
| CMD-X14 | dois atendentes cancelando o mesmo item entregue: só um vence | ✔ | – | `cmd.spec.ts` |
| CMD-X17 | quantidade esperada obsoleta recusa cancelamento entregue sem efeitos | ✔ | – | `cmd.spec.ts` |
| CMD-X18 | operação deixa de cancelar ao existir PDV concorrente fora do canônico | ✔ | – | `cmd.spec.ts` |
| CMD-X19 | repetição com a mesma chave idempotente não duplica cancelamento nem estoque | ✔ | – | `cmd.spec.ts` |
| CMD-X20 | troca autenticada de tenant não conserva a comanda anterior no navegador | ✔ | ✔ | `cmd.spec.ts` |
| CMD-X15 | produto fora do cardápio do turno não pode ser lançado | ✔ | – | `cmd.spec.ts` |

## Caixa (24)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| CXA-S09 | real browser confirmation persists the selected occurrence and new command | ✔ | ✔ | `cash-suggestion.spec.ts` |
| CXA-S09 | real browser permits no occurrence and persists null | ✔ | ✔ | `cash-suggestion.spec.ts` |
| CXA-S09 | explicit no occurrence survives refetch with a single suggestion | ✔ | ✔ | `cash-suggestion.spec.ts` |
| CXA-S09 | multiple choices require explicit selection and cancelled pending confirmation closes | ✔ | ✔ | `cash-suggestion.spec.ts` |
| CXA-S09 | real API rejects wrong date tenant status and concurrent duplicate opening | ✔ | ✔ | `cash-suggestion.spec.ts` |
| CXA-S01 | abre o caixa com troco e cardápio salvo | ✔ | – | `cxa.spec.ts` |
| CXA-S02 | registra sangria e suprimento na gaveta | ✔ | – | `cxa.spec.ts` |
| CXA-S03 | corrige movimento com credencial do dono (estorno + substituição) | ✔ | – | `cxa.spec.ts` |
| CXA-S04 | fecha o caixa com contagem que confere | ✔ | – | `cxa.spec.ts` |
| CXA-S05 | fecha o caixa registrando divergência | ✔ | – | `cxa.spec.ts` |
| CXA-S06 | vendas do turno ficam no dia operacional da abertura | ✔ | – | `cxa.spec.ts` |
| CXA-S07 | encerramento administrativo é idempotente | ✔ | – | `cxa.spec.ts` |
| CXA-S08 | resumo do turno fechado confere item a item | ✔ | – | `cxa.spec.ts` |
| CXA-S09 | abre o caixa associado a uma ocorrência da agenda | ✔ | – | `cxa.spec.ts` |
| CXA-X01 | abrir sem cardápio é recusado | ✔ | – | `cxa.spec.ts` |
| CXA-X02 | troco inicial negativo é recusado em português | ✔ | – | `cxa.spec.ts` |
| CXA-X03 | segundo caixa aberto no mesmo ponto é recusado | ✔ | – | `cxa.spec.ts` |
| CXA-X04 | tap sem mapeamento de PDV bloqueia a abertura | ✔ | – | `cxa.spec.ts` |
| CXA-X05 | fechar com comanda aberta informa a quantidade | ✔ | – | `cxa.spec.ts` |
| CXA-X06 | venda sem caixa aberto é recusada | ✔ | – | `cxa.spec.ts` |
| CXA-X07 | correção com credencial do dono inválida é recusada | ✔ | – | `cxa.spec.ts` |
| CXA-X08 | o mesmo movimento não pode ser corrigido duas vezes | ✔ | – | `cxa.spec.ts` |
| CXA-X09 | encerramento administrativo exige motivo com 8 caracteres | ✔ | – | `cxa.spec.ts` |
| CXA-X10 | sem cash.values.read os valores ficam mascarados na API e na tela | ✔ | ✔ | `cxa.spec.ts` |

## Quadro e turnos (11)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| DSH-S10 | espelho de comanda preserva histórico, pagamentos e contexto do turno | ✔ | ✔ | `comanda-espelho.spec.ts` |
| DSH-S01 | dashboard operacional mostra KPIs exatos da massa conhecida | ✔ | ✔ | `dsh.spec.ts` |
| DSH-S02 | filtros de mês e de ponto de venda | ✔ | ✔ | `dsh.spec.ts` |
| DSH-S03 | dashboard leva ao resumo do turno com os mesmos números | ✔ | ✔ | `dsh.spec.ts` |
| DSH-S04 | endereço antigo /dashboard abre o dashboard atual com os mesmos números | ✔ | ✔ | `dsh.spec.ts` |
| DSH-S05 | ranking acessível por PDV e ocorrência, com regras e isolamento empresarial | ✔ | ✔ | `dsh.spec.ts` |
| DSH-S06 | ocorrência ao abrir caixa e montagem de chope compacta com permissões | ✔ | ✔ | `dsh.spec.ts` |
| DSH-X01 | sem dashboard.read a API recusa e a tela redireciona | ✔ | ✔ | `dsh.spec.ts` |
| DSH-X02 | mês futuro é recusado pela API | ✔ | – | `dsh.spec.ts` |
| DSH-X03 | resumo executivo e CSV dependem de evento no modelo canônico | ✔ | – | `dsh.spec.ts` |
| DSH-S11 | lista paginada reconcilia 99 vendas e separa dívidas anteriores | ✔ | ✔ | `turno-comandas-paginadas.spec.ts` |

## Estoque (11)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| EST-S01 | entrada, saída e ajuste atualizam o saldo | ✔ | – | `est.spec.ts` |
| EST-S02 | venda baixa unidades e litros do chope por volume | ✔ | – | `est.spec.ts` |
| EST-S03 | cancelamento de item devolve ao estoque | ✔ | – | `est.spec.ts` |
| EST-S04 | tela de estoque alerta estoque baixo e esgotado | ✔ | ✔ | `est.spec.ts` |
| EST-S05 | dono define o estoque mínimo | ✔ | – | `est.spec.ts` |
| EST-X01 | saldo insuficiente bloqueia a venda | ✔ | – | `est.spec.ts` |
| EST-X02 | litros com mais de três casas decimais são recusados | ✔ | – | `est.spec.ts` |
| EST-X03 | produto por unidade não aceita quantidade fracionada | ✔ | – | `est.spec.ts` |
| EST-X04 | quantidade zero ou negativa é recusada | ✔ | – | `est.spec.ts` |
| EST-X05 | atendente não define estoque mínimo | ✔ | – | `est.spec.ts` |
| EST-X06 | com o estoque desligado a API devolve 404 e a rota some | ✔ | ✔ | `est.spec.ts` |

## Cozinha e bar (10)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| KDS-S01 | fluxo recebido, em preparo, pronto, entregue e volta de etapa | ✔ | – | `kds.spec.ts` |
| KDS-S02 | cancelamento pendente confirmado pela Cozinha-Líder devolve estoque | ✔ | – | `kds.spec.ts` |
| KDS-S03 | TV da cozinha mostra a fila completa com scroll | ✔ | ✔ | `kds.spec.ts` |
| KDS-S04 | TV da cozinha e modo demonstração renderizam | ✔ | ✔ | `kds.spec.ts` |
| KDS-S05 | pedido novo aparece na cozinha sem recarregar | ✔ | ✔ | `kds.spec.ts` |
| KDS-S06 | cozinha avisa pedido pronto pelo WhatsApp | ✔ | ✔ | `kds.spec.ts` |
| KDS-X01 | transição inválida é recusada com código | ✔ | – | `kds.spec.ts` |
| KDS-X02 | dois tablets mudando o mesmo pedido: o atrasado recebe conflito | ✔ | – | `kds.spec.ts` |
| KDS-X03 | cancelar pedido exige kitchen.cancel e sale.refund | ✔ | – | `kds.spec.ts` |
| KDS-X04 | com a cozinha desligada a API devolve 404 e a rota some | ✔ | ✔ | `kds.spec.ts` |

## Configuração inicial (3)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| ONB-S01 | readiness reflete o progresso real | ✔ | – | `onb.spec.ts` |
| ONB-S02 | wizard não mostra escolha de modo | ✔ | ✔ | `onb.spec.ts` |
| ONB-X01 | cada passo do "Como começar" aponta para um botão que existe na tela | ✔ | ✔ | `onb.spec.ts` |

## Portal do cliente (14)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| POR-S01 | cliente abre a comanda no QR do PDV com telefone e nome | ✔ | ✔ | `por.spec.ts` |
| POR-S02 | cliente escolhe itens, limpa o carrinho e envia o pedido | ✔ | ✔ | `por.spec.ts` |
| POR-S03 | o status do pedido muda no portal sem recarregar | ✔ | ✔ | `por.spec.ts` |
| POR-S04 | resumo do portal bate com a comanda da equipe | ✔ | – | `por.spec.ts` |
| POR-S05 | pedido do portal entra no caixa e no fechamento | ✔ | – | `por.spec.ts` |
| POR-S06 | equipe recebe e fecha: o portal avisa, para de consultar e não aceita pedido na comanda antiga | ✔ | ✔ | `comanda-encerrada.spec.ts` |
| POR-S07 | equipe cancela: o pedido recusado mostra o aviso na hora e recarregar não traz a comanda de volta | ✔ | ✔ | `comanda-encerrada.spec.ts` |
| POR-S08 | sessão expira com a comanda aberta: o cliente se identifica e volta para a mesma comanda | ✔ | ✔ | `comanda-encerrada.spec.ts` |
| POR-S09 | queda de rede: o portal continua tentando, não diz que a comanda foi encerrada e se atualiza na volta | ✔ | ✔ | `comanda-encerrada.spec.ts` |
| POR-X01 | slug, PDV ou empresa inválidos não abrem o portal | ✔ | ✔ | `por.spec.ts` |
| POR-X02 | cliente inativo não abre comanda nem envia pedidos pelo portal | ✔ | ✔ | `por.spec.ts` |
| POR-X03 | sessão ausente, adulterada ou de comanda encerrada é recusada | ✔ | – | `por.spec.ts` |
| POR-X04 | link de trailer descontinuado não abre portal de evento | ✔ | ✔ | `por.spec.ts` |
| POR-X05 | link de cadastro mostra a página de link descontinuado | ✔ | ✔ | `por.spec.ts` |

## Instalação e uso sem internet (5)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| PWA-S01 | manifest publicado contém nome e ícones | ✔ | – | `pwa.spec.ts` |
| PWA-S02 | barra Sem conexão aparece offline | ✔ | ✔ | `pwa.spec.ts` |
| PWA-S03 | logout e troca de usuário com sessão limpa | ✔ | ✔ | `pwa.spec.ts` |
| PWA-S04 | inscrição de push é gravada e removida | ✔ | – | `pwa.spec.ts` |
|  | com o service worker ligado › PWA-S06 sem internet o app abre pelo atalho com o que está guardado no aparelho | ✔ | ✔ | `pwa.spec.ts` |

## Permissões (32)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| RBAC-S10 | lançar itens: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S11 | receber só alguns itens: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S12 | fechar a comanda: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S13 | retirar item lançado: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S14 | encerrar comanda vazia: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S15 | preparar pedidos na cozinha: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S16 | cancelar pedido na cozinha: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S17 | registrar entrada e saída do caixa: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S18 | encerrar o turno do caixa: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S19 | mudar a quantidade do estoque: só com a permissão, dada e retirada com o app aberto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S20 | desconto só aparece para quem pode dar desconto | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S21 | a Equipe mostra e grava a permissão de cancelar item entregue | ✔ | ✔ | `ciclo-de-permissao.spec.ts` |
| RBAC-S01 | concede e revoga cada permissão do sistema sem novo login | ✔ | – | `rbac.spec.ts` |
| RBAC-S02 | dono acessa o contexto operacional completo | ✔ | – | `rbac.spec.ts` |
| RBAC-S03 | cadastro pelo dono cria sempre ATENDENTE sem acesso inicial | ✔ | – | `rbac.spec.ts` |
| RBAC-X01 | sem permissões recebe 403 e não vê menu | ✔ | ✔ | `rbac.spec.ts` |
| RBAC-X02 | atendente com ambas as permissões pode cancelar item entregue | ✔ | – | `rbac.spec.ts` |
| RBAC-X03 | e-mail duplicado retorna 409 | ✔ | – | `rbac.spec.ts` |
| RBAC-X04 | atendente não edita permissões | ✔ | – | `rbac.spec.ts` |
| RBAC-X05 | dono A não altera permissões da empresa B | ✔ | – | `rbac.spec.ts` |
| RBAC-X06 | dono não edita alvo não-atendente | ✔ | – | `rbac.spec.ts` |
| RBAC-X07 | chaves de evento no canônico | ✔ | ✔ | `rbac.spec.ts` |
| RBAC-S04 | quem cuida do turno muda o preço só no turno | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-S05 | quem cuida do catálogo muda o preço no cardápio salvo | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-X08 | quem só consulta o caixa não muda cardápio nem preço | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-S06 | quem cuida da agenda agenda pela tela e não entra na equipe | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-X09 | quem só consulta a cozinha vê a fila sem preparar nem cancelar | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-X10 | quem só consulta o estoque vê os saldos sem ajustar | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-S07 | vendedor sem acesso ao catálogo conclui a venda avulsa sem editar preço | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-S08 | quem cuida do catálogo muda o preço do produto pela tela | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-S09 | o menu só mostra as telas que a pessoa pode abrir | ✔ | ✔ | `telas-por-permissao.spec.ts` |
| RBAC-X11 | vender sem acesso ao estoque: só o que acabou aparece esgotado, sem pedido recusado | ✔ | ✔ | `telas-por-permissao.spec.ts` |

## Segurança e separação entre empresas (6)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| SEC-X01 | dono B não lê nem escreve dados da A | ✔ | – | `sec-iso.spec.ts` |
| SEC-X02 | escritas de evento do modelo antigo não existem mais | ✔ | – | `sec-iso.spec.ts` |
| SEC-X03 | rotas de front legadas redirecionam no canônico | ✔ | ✔ | `sec-iso.spec.ts` |
| SEC-X04 | write freeze dá 503 em escritas, exceto encerramento administrativo | ✔ | – | `sec-iso.spec.ts` |
| SEC-X05 | cookie da sessão é HttpOnly | ✔ | ✔ | `sec-iso.spec.ts` |
| SEC-X06 | nenhuma credencial fixa no código E2E | ✔ | ✔ | `sec-iso.spec.ts` |

## smoke (5)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| SMK-S01 | health informa o commit da execução | ✔ | – | `smk.spec.ts` |
| SMK-S02 | readiness responde 200 | ✔ | – | `smk.spec.ts` |
| SMK-S03 | guard recusa alvo de produção | ✔ | ✔ | `smk.spec.ts` |
| SMK-S04 | login leva cada persona à tela operacional correta | ✔ | ✔ | `smk.spec.ts` |
| SMK-X01 | login inválido e tenant inativo são distinguidos sem alterar o banco | ✔ | – | `smk.spec.ts` |

## Regras das telas (108)

| Código | Cenário | Computador | Celular | Arquivo |
|---|---|---|---|---|
| TAD-S01 | administrador cadastra a empresa pela tela, edita o nome e a desativa | ✔ | ✔ | `admin-e-tv.spec.ts` |
| TTV-S01 | ranking na TV mostra o consumo do turno, atualiza sozinho e entra em tela cheia | ✔ | ✔ | `admin-e-tv.spec.ts` |
| TAG-S01 | agendar pela tela: rascunho protegido, conflito mantém o que foi digitado, envio único | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S02 | sair da página com rascunho pergunta antes; recusar mantém tudo | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S03 | cancelar e restaurar o mesmo agendamento pela tela | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S04 | repetição: com alteração não salva não deixa pausar; pausar mantém as datas | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S05 | mês e lista, navegação e falha de consulta não gravam nada | ✔ | ✔ | `agenda.spec.ts` |
| TAG-X01 | Esc com rascunho pergunta se quer descartar | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S07 | repetição sem data no período explica o motivo com acentos | ✔ | ✔ | `agenda.spec.ts` |
| TAG-S06 | data já usada por um caixa mostra o motivo e não deixa editar nem cancelar | ✔ | ✔ | `agenda.spec.ts` |
| TAJ-S01 | rascunho dos ajustes resiste a fechar o grupo, e o erro ao salvar aparece | ✔ | ✔ | `ajustes.spec.ts` |
| TAJ-S02 | cada recurso grava só a própria chave, e desligar Taps esconde as torneiras | ✔ | ✔ | `ajustes.spec.ts` |
| TAJ-S03 | cobrança ao lançar e fechamento com pendência: regras separadas por estação | ✔ | ✔ | `ajustes.spec.ts` |
| TAJ-S04 | fundo do portal: envia, aparece inteiro para o cliente e pode ser removido | ✔ | ✔ | `ajustes.spec.ts` |
| TAJ-S05 | prévia do portal: celular ou tablet, em pé ou deitado | ✔ | ✔ | `ajustes.spec.ts` |
| TAJ-S06 | link do portal pelo WhatsApp abre uma conversa por toque | ✔ | ✔ | `ajustes.spec.ts` |
| TAT-S01 | comandas só são consultadas com o caixa aberto e se renovam a cada 30 segundos | ✔ | ✔ | `atualizacao.spec.ts` |
| TAT-S02 | caixa e contas pendentes se renovam a cada 30 segundos | ✔ | ✔ | `atualizacao.spec.ts` |
| TAT-S03 | durante a renovação do caixa os valores somem e o que foi digitado fica | ✔ | ✔ | `atualizacao.spec.ts` |
| TCX-S01 | abrir o caixa pela tela: cardápio obrigatório, confirmação e lista atualizada | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S02 | falha ao consultar nunca vira "caixa fechado", e falha na agenda barra a abertura | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S03 | fechar: contagem começa em branco, branco só vale zero onde nada era esperado, pendente não entra | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S04 | sangria, suprimento e correção pela tela chegam à gaveta | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S05 | contas pendentes e valores do caixa seguem a permissão | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S06 | cardápio do turno: salvar só com mudança, preços travados até salvar | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S07 | encerramento administrativo exige motivo e o resumo volta ao quadro com o filtro | ✔ | ✔ | `caixa.spec.ts` |
| TCX-X01 | caixa fora do ar ao abrir Comandas mostra o aviso em vez de carregar para sempre | ✔ | ✔ | `caixa.spec.ts` |
| TCX-S08 | rede que cai no meio do uso avisa sem dizer que o caixa fechou | ✔ | ✔ | `caixa.spec.ts` |
| TCT-S01 | selos, preço por volume e ações seguem o produto e a permissão | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-S02 | não mostra o cardápio sem saber a configuração do PDV | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-S03 | produto novo: valida, avisa erro e grava pela tela; fechar descarta (comportamento de hoje) | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-S04 | combo novo abre a composição em seguida e só grava completo | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-S05 | categorias: rascunho pergunta antes de sair, ordem única e exclusão protegida | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-S06 | a ordem das categorias é a mesma na comanda e no portal | ✔ | ✔ | `cardapio.spec.ts` |
| TCT-X01 | funcionário sem acesso ao cardápio não vê manutenção | ✔ | ✔ | `cardapio.spec.ts` |
| TCL-S01 | tocar no cliente abre a ficha; o lápis abre já em edição | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TCL-S02 | unir clientes: telefone diferente barra; depois informa quantas comandas mudaram | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TCL-S03 | telefone incompleto é recusado com explicação e o número salvo continua | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TQD-S01 | o quadro atualiza na hora quando uma comanda é paga | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TQD-S02 | "mês a mês" só no modo mês; período só vale depois de aplicar | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TQD-S03 | turno aberto e fechado sem movimento não conta no quadro | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TQD-S04 | espelho da comanda: só leitura e cancelado fora do total | ✔ | ✔ | `clientes-e-quadro.spec.ts` |
| TCM-S01 | a lista mostra indicadores, abas e contagens iguais ao movimento do turno | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S02 | a busca ignora acento e maiúscula e acha por nome ou número | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S03 | textos de lista vazia mudam conforme a aba e o caixa | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S04 | o cartão inteiro abre a comanda, e o botão de avisar não | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S05 | uma ou duas colunas conforme a configuração | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S06 | pagar juntas começa pela comanda, soma o que falta e envia uma vez só | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S07 | comanda com apelido é contada mas não aparece na lista quando há mesas (comportamento de hoje) | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S08 | o som de atendimento repete no intervalo e pode ser desligado | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S09 | nova comanda pela tela reconhece o cliente e não apaga o nome digitado | ✔ | ✔ | `comandas.spec.ts` |
| TCM-S10 | mudança feita em outro aparelho aparece na lista sem recarregar | ✔ | ✔ | `comandas.spec.ts` |
| TDV-S01 | contas pendentes: agrupa por cliente, filtra, busca e cobra com a chave Pix | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TDV-S02 | recebe uma parte, avisa o saldo e o dinheiro entra no turno aberto | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TDV-S03 | conta com três dias aparece em Atrasadas | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TDV-S04 | falha ao carregar avisa que não foi possível | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TDV-X01 | recebimento recusado explica o motivo na própria janela | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TES-S01 | estoque: ordem por urgência, busca com sugestões e teclado | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TES-S02 | repor, dar saída e ajustar pela tela; o botão trava durante o envio | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TES-S03 | o mínimo é do dono; sem produtos com estoque há texto próprio | ✔ | ✔ | `contas-e-estoque.spec.ts` |
| TCZ-S01 | pedido anda pelas etapas na tela e some da fila ao ser entregue | ✔ | ✔ | `cozinha.spec.ts` |
| TCZ-S02 | som por aparelho e estação: um aviso por pedido novo, nenhum para os que já estavam | ✔ | ✔ | `cozinha.spec.ts` |
| TCZ-S03 | som travado pelo navegador mostra "Liberar som" | ✔ | ✔ | `cozinha.spec.ts` |
| TCZ-S04 | na TV, pedido novo e cancelamento pedido se distinguem dos demais | ✔ | ✔ | `cozinha.spec.ts` |
| TCZ-S05 | mudança na cozinha chega ao estoque e à comanda sem recarregar | ✔ | ✔ | `cozinha.spec.ts` |
| TCZ-S06 | no tablet deitado, o máximo de colunas escolhido no aparelho vale na TV da cozinha | ✔ | ✔ | `cozinha.spec.ts` |
| TDR-S01 | cliente pede a conta no portal: selo na lista, aviso na comanda e resolver | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S02 | conta pendente do cliente aparece na comanda e pode ser cobrada junto | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S03 | combo com escolha: só lança completo, respeita o limite e envia as opções certas | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S04 | pagamento que falha mantém o desconto e repete com a mesma chave | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S05 | mesa ou cliente com comanda aberta leva à comanda que já existe | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S06 | pagar juntas: preparo pendente barra e comanda vazia é encerrada | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S07 | formulário do produto: chope, destino do preparo, estoque, opcionais e virar combo | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S08 | cliente: resumo na lista e na ficha; atendente edita só nome e telefone | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S09 | conta pendente mostra original, recebido, saldo e os itens do turno | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S10 | cozinha: cartão completo e cancelamento em dois passos, com aviso de devolução | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S11 | cliente antigo sem telefone recebe o número digitado, e o telefone pode ser apagado | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S12 | alarme entre 5 e 120 segundos; categoria própria pergunta o tipo do produto | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S13 | versão nova: aplica sozinha em tela livre e nunca no meio de uma venda | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S14 | comanda: valores pagos e pendentes, pedidos por senha, situação de cada item e resumo | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S15 | ordem da lista: a servir primeiro, depois a mais recente; com mesas, a ordem do salão | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S16 | a linha única acompanha o desconto; a dividida não muda sozinha | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-S17 | as abas de itens seguem a ordem que a empresa salvou | ✔ | ✔ | `demais-regras.spec.ts` |
| TDR-X01 | pagar juntas recusado explica o motivo na própria janela | ✔ | ✔ | `demais-regras.spec.ts` |
| TEA-S01 | o menu marca a tela certa, inclusive nas telas de dentro | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S02 | atalhos do topo de Comandas: cada um com a sua regra | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S03 | o aviso "Servir" chega mesmo com outra tela aberta | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S04 | convite de instalação: só no iPhone e uma vez por sessão | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S05 | lista de seleção pelo teclado: abre, anda, busca por letra, escolhe e cancela | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S06 | tela que não carrega mostra o aviso com Recarregar, que recupera | ✔ | ✔ | `estrutura.spec.ts` |
| TEA-S07 | tema claro ou escuro fica no aparelho e não grava no servidor | ✔ | ✔ | `estrutura.spec.ts` |
| TPG-S01 | lança itens em sequência pela tela, com opcional, observação e aviso que some | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S02 | na comanda o chope é lançado na hora, com novo total e litros disponíveis | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S03 | dividir em até três formas, revisar, voltar e receber | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S04 | a janela de pagamento não fecha ao tocar fora nem durante o envio | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S05 | cortesia: desconto total dispensa forma de pagamento | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S06 | deixar pendente confirma cliente, telefone e valor | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S07 | pagar itens cobra só o escolhido e a comanda segue aberta | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S08 | comanda: pedidos, resumo, quantidade, encerrar vazia e abrir outra | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S09 | item já entregue só sai com motivo e tratamento de estoque | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S10 | venda avulsa: lista, desconto, recibo com senha e estoque que limita | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S11 | sem produtos a venda avulsa leva ao catálogo | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S12 | janela prende o foco, fecha com Esc e devolve o foco | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S13 | resposta perdida ao lançar: tentar de novo não lança em dobro, e a rodada seguinte igual é lançada | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S14 | resposta perdida ao pagar itens: outra escolha é registrada e a mesma não cobra de novo | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-S15 | resposta perdida ao deixar pendente: pagar em seguida não finge que recebeu | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-X01 | mudar a quantidade de uma linha não mexe na outra do mesmo produto | ✔ | ✔ | `pagamento.spec.ts` |
| TPG-X02 | venda avulsa: remover uma linha não tira a outra do mesmo produto | ✔ | ✔ | `pagamento.spec.ts` |

## Telas com respostas simuladas (55)

| Cenário | Resultado | Arquivo |
|---|---|---|
| TV do bar mostra só a fila do bar e avança o pedido pela rota do bar | ✔ | `bar-station.spec.ts` |
| TV da cozinha continua só com a cozinha quando o bar está ligado | ✔ | `bar-station.spec.ts` |
| tela do bar está no menu e leva à TV do bar | ✔ | `bar-station.spec.ts` |
| quem só trabalha na cozinha não entra na tela do bar | ✔ | `bar-station.spec.ts` |
| simulação da TV do bar é identificada como simulação | ✔ | `bar-station.spec.ts` |
| cadastro do produto aceita uma estação só: Balcão, Cozinha ou Bar | ✔ | `bar-station.spec.ts` |
| depois da meia-noite o turno aberto continua com suas comandas em 390px | ✔ | `cash-overnight-ui.spec.ts` |
| depois da meia-noite o turno aberto continua com suas comandas em 768px | ✔ | `cash-overnight-ui.spec.ts` |
| quando outro turno abre, as listas passam a ser as dele | ✔ | `cash-overnight-ui.spec.ts` |
| falha ao consultar as comandas aparece como falha, nunca como lista vazia | ✔ | `cash-overnight-ui.spec.ts` |
| busca automaticamente nomes além da página inicial, mantém foco e restaura a lista ao limpar | ✔ | `clientes-live-search.spec.ts` |
| digitação rápida deixa visível apenas o resultado do último termo | ✔ | `clientes-live-search.spec.ts` |
| reinicia em página um e mantém ordenação e paginação no filtro | ✔ | `clientes-live-search.spec.ts` |
| separa vazio, carregamento e erro de consulta | ✔ | `clientes-live-search.spec.ts` |
| layout responsivo de busca › 768px mantém campo utilizável e focado | ✔ | `clientes-live-search.spec.ts` |
| layout responsivo de busca › 390px mantém campo utilizável e focado | ✔ | `clientes-live-search.spec.ts` |
| 390px › lista compacta, todos os grupos e cancelamento sem PATCH | ✔ | `individual-permissions-ui.spec.ts` |
| 390px › salva uma vez na pessoa certa, mantém o que já tinha e reabre confirmado | ✔ | `individual-permissions-ui.spec.ts` |
| 390px › erro mantem rascunho e permite retry; fechar e Escape confirmam descarte | ✔ | `individual-permissions-ui.spec.ts` |
| 390px › cadastro reutiliza grupos sem concessoes iniciais e acoes fixas | ✔ | `individual-permissions-ui.spec.ts` |
| 390px › cadastro descarta selecoes locais e reabre vazio | ✔ | `individual-permissions-ui.spec.ts` |
| 768px › lista compacta, todos os grupos e cancelamento sem PATCH | ✔ | `individual-permissions-ui.spec.ts` |
| 768px › salva uma vez na pessoa certa, mantém o que já tinha e reabre confirmado | ✔ | `individual-permissions-ui.spec.ts` |
| 768px › erro mantem rascunho e permite retry; fechar e Escape confirmam descarte | ✔ | `individual-permissions-ui.spec.ts` |
| 768px › cadastro reutiliza grupos sem concessoes iniciais e acoes fixas | ✔ | `individual-permissions-ui.spec.ts` |
| 768px › cadastro descarta selecoes locais e reabre vazio | ✔ | `individual-permissions-ui.spec.ts` |
| confirmação feita em outro aparelho sincroniza a fila sem erro e sem segunda chamada | ✔ | `kitchen-cancellation-feedback.spec.ts` |
| recusa do servidor (falha) avisa o motivo e o pedido continua pendente | ✔ | `kitchen-cancellation-feedback.spec.ts` |
| recusa do servidor (nao-encontrado) avisa o motivo e o pedido continua pendente | ✔ | `kitchen-cancellation-feedback.spec.ts` |
| duplo toque confirma uma vez só | ✔ | `kitchen-cancellation-feedback.spec.ts` |
| remover item que está na fila da cozinha marca o selo na comanda e ignora o segundo toque | ✔ | `kitchen-cancellation-feedback.spec.ts` |
| um cartão alto e cinco curtos não se sobrepõem nem saem da grade | ✔ | `kitchen-pagination-regressions.spec.ts` |
| o cartão mostra itens, observações e complementos sem cortar | ✔ | `kitchen-pagination-regressions.spec.ts` |
| pedido com 30 itens fica em um cartão só e o botão continua no pedido | ✔ | `kitchen-pagination-regressions.spec.ts` |
| aviso de pedido novo e reconexão atualizam a fila sem mexer na rolagem nem duplicar | ✔ | `kitchen-pagination-regressions.spec.ts` |
| a fila volta a atualizar quando a aba reaparece no meio de um toque | ✔ | `kitchen-pagination-regressions.spec.ts` |
| duplo toque envia um comando só, preso ao pedido tocado | ✔ | `kitchen-pagination-regressions.spec.ts` |
| a fila completa cabe na rolagem da grade: tablet deitado | ✔ | `kitchen-pagination.spec.ts` |
| a fila completa cabe na rolagem da grade: tablet em pé | ✔ | `kitchen-pagination.spec.ts` |
| a fila completa cabe na rolagem da grade: TV | ✔ | `kitchen-pagination.spec.ts` |
| a fila não troca de página sozinha, mesmo com intervalo antigo salvo no aparelho | ✔ | `kitchen-pagination.spec.ts` |
| ao entregar um pedido, a contagem cai e o cartão some da fila | ✔ | `kitchen-pagination.spec.ts` |
| pedido que chega durante uma ação entra no fim e não desloca a fila | ✔ | `kitchen-pagination.spec.ts` |
| o painel salva o perfil visual por empresa, usuário e aparelho | ✔ | `kitchen-pagination.spec.ts` |
| comanda cheia cabe em 390px e o rodapé não cobre os itens | ✔ | `operacao-comanda-compact.spec.ts` |
| comanda cheia cabe em 768px e o rodapé não cobre os itens | ✔ | `operacao-comanda-compact.spec.ts` |
| sem a configuração da operação a comanda não pode ser fechada | ✔ | `operacao-comanda-compact.spec.ts` |
| cada torneira lança o próprio chope, volume, preço e quantidade em 1280px | ✔ | `tap-modal-canonical.spec.ts` |
| cada torneira lança o próprio chope, volume, preço e quantidade em 390px | ✔ | `tap-modal-canonical.spec.ts` |
| sem torneira e sem chope montado têm avisos diferentes e não mostram atalho a quem não pode montar | ✔ | `tap-modal-canonical.spec.ts` |
| quem opera as torneiras recebe o atalho para montar | ✔ | `tap-modal-canonical.spec.ts` |
| falha ao consultar as torneiras avisa, permite tentar de novo e não mostra preço | ✔ | `tap-modal-canonical.spec.ts` |
| chope inativo, fora do cardápio ou sem preço não pode ser lançado | ✔ | `tap-modal-canonical.spec.ts` |
| trocar de torneira limpa o volume, mesmo com o mesmo chope nas duas | ✔ | `tap-modal-canonical.spec.ts` |
| se a montagem muda com a janela aberta, a escolha anterior é desfeita | ✔ | `tap-modal-canonical.spec.ts` |
