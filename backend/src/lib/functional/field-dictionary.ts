/**
 * Dicionário de dados da trilha funcional (TAP-209) — fonte única.
 *
 * Daqui saem os rótulos e descrições do data view no Kibana e a página
 * docs/observability/DICIONARIO-TRILHA-FUNCIONAL.md
 * (scripts/obs/functional-dictionary.ts). Campo novo na trilha = linha nova aqui.
 */

export type FieldGroup = 'Ação' | 'Quem' | 'Onde' | 'Objetos do negócio' | 'Cliente' | 'Cancelamento' | 'Operação' | 'Login e senha' | 'Conteúdo' | 'Banco de dados' | 'Técnico';

export type FieldEntry = {
  field: string;
  /** Nome curto que aparece como coluna no Kibana. */
  label: string;
  group: FieldGroup;
  description: string;
  /** Quando o campo vem preenchido. */
  when: string;
  example?: string;
  /** Pode conter dado pessoal. */
  pii?: boolean;
};

export const FIELD_DICTIONARY: FieldEntry[] = [
  // Ação
  { field: '@timestamp', label: 'Quando', group: 'Ação', description: 'Data e hora em que a ação terminou.', when: 'Sempre.' },
  { field: 'attributes.app.summary', label: 'O que aconteceu', group: 'Ação', description: 'Frase de negócio da ação, com os dados principais.', when: 'Sempre.', example: 'Pedido nº 12 da comanda nº 4 pronto no bar' },
  { field: 'attributes.app.action.name', label: 'Ação', group: 'Ação', description: 'Código da ação no formato objeto.verbo. A tradução de cada código está na tabela de ações do dicionário.', when: 'Sempre.', example: 'comanda.lancar_itens' },
  { field: 'attributes.app.action.result', label: 'Resultado', group: 'Ação', description: 'accepted = deu certo; rejected = recusada por regra de negócio ou validação (HTTP 4xx); error = falha do sistema (HTTP 5xx).', when: 'Sempre.', example: 'accepted' },
  { field: 'attributes.app.action.duration_ms', label: 'Duração (ms)', group: 'Ação', description: 'Tempo da requisição em milissegundos.', when: 'Sempre.', example: '84' },
  { field: 'attributes.app.action.id', label: 'Id da ação', group: 'Ação', description: 'Identificador único da ação, gerado no servidor a cada requisição (requisição repetida pelo cliente ganha outro id). Para ligar aos logs técnicos e ao trace, use a Correlação.', when: 'Sempre.' },
  { field: 'attributes.ui.screen', label: 'Tela', group: 'Ação', description: 'Tela do sistema em que a ação foi feita.', when: 'Quando a rota tem tela conhecida.', example: 'Nova comanda' },

  // Quem
  { field: 'attributes.empresa.name', label: 'Empresa', group: 'Quem', description: 'Nome da empresa (cervejaria/estabelecimento) em que a ação aconteceu.', when: 'Ações de usuário logado ou do portal da empresa.' },
  { field: 'attributes.cervejaria.slug', label: 'Empresa (slug)', group: 'Quem', description: 'Identificador curto da empresa, o mesmo usado nas URLs.', when: 'Sempre (unknown quando não identificada).' },
  { field: 'attributes.cervejaria.id', label: 'Empresa (id)', group: 'Quem', description: 'Id interno da empresa.', when: 'Quando a empresa é identificada.' },
  { field: 'attributes.user.name', label: 'Usuário', group: 'Quem', description: 'Nome do funcionário que fez a ação.', when: 'Ações de funcionário logado.', pii: true },
  { field: 'attributes.user.email', label: 'E-mail do usuário', group: 'Quem', description: 'E-mail de login do funcionário.', when: 'Ações de funcionário logado.', pii: true },
  { field: 'attributes.user.id', label: 'Usuário (id)', group: 'Quem', description: 'Id interno do usuário.', when: 'Ações de usuário logado.' },
  { field: 'attributes.actor.type', label: 'Tipo de ator', group: 'Quem', description: 'usuario = funcionário; cliente / cliente-pdv = cliente no portal; system = rotina automática; anonymous = sem login.', when: 'Sempre.' },

  // Onde / objetos do negócio
  { field: 'attributes.app.entity.ponto_venda', label: 'Ponto de venda (id)', group: 'Onde', description: 'Id do ponto de venda (PDV) da ação.', when: 'Ações de caixa, comanda e estoque que informam o ponto de venda.' },
  { field: 'attributes.app.entity.caixa_sessao', label: 'Sessão de caixa (id)', group: 'Objetos do negócio', description: 'Id do caixa aberto (do abrir ao fechar). Filtre por ele para ver o turno inteiro.', when: 'Ações de caixa e toda ação ligada a uma comanda.' },
  { field: 'attributes.app.entity.comanda', label: 'Comanda (id)', group: 'Objetos do negócio', description: 'Id interno da comanda. Filtre por ele para ver a história da comanda. O número que o cliente vê está na frase.', when: 'Toda ação ligada a uma comanda (inclusive cozinha e bar).' },
  { field: 'attributes.app.entity.pedido', label: 'Pedido (id)', group: 'Objetos do negócio', description: 'Id do pedido enviado à cozinha/bar. Pode ser uma lista quando a ação gera vários pedidos.', when: 'Lançar itens, avançar pedido, fechar comanda.' },
  { field: 'attributes.app.entity.produto', label: 'Produto (id)', group: 'Objetos do negócio', description: 'Id do produto tocado pela ação.', when: 'Cadastro de produto e movimentos de estoque.' },
  { field: 'attributes.app.entity.item_comanda', label: 'Item da comanda (id)', group: 'Objetos do negócio', description: 'Id do item lançado na comanda.', when: 'Alterar ou cancelar item.' },
  { field: 'attributes.app.entity.caixa_movimento', label: 'Movimento de caixa (id)', group: 'Objetos do negócio', description: 'Id da sangria/suprimento.', when: 'Movimentos de caixa.' },
  { field: 'attributes.app.entity.evento', label: 'Evento (id)', group: 'Objetos do negócio', description: 'Id do evento (modo evento).', when: 'Ações do modo evento.' },
  { field: 'attributes.app.entity.conta_pendente', label: 'Conta pendente (id)', group: 'Objetos do negócio', description: 'Id da conta pendente (fiado) criada ao fechar a comanda deixando o saldo para depois.', when: 'Recebimento de conta pendente.' },
  { field: 'attributes.app.entity.agenda', label: 'Agenda (id)', group: 'Objetos do negócio', description: 'Id da agenda operacional (repetição de turnos/eventos).', when: 'Ações da agenda.' },
  { field: 'attributes.app.entity.agenda_ocorrencia', label: 'Ocorrência da agenda (id)', group: 'Objetos do negócio', description: 'Id de um dia gerado pela agenda.', when: 'Cancelar, restaurar ou criar ocorrência.' },
  { field: 'attributes.app.entity.cardapio', label: 'Cardápio (id)', group: 'Objetos do negócio', description: 'Id do cardápio.', when: 'Ações de cardápio.' },
  { field: 'attributes.app.entity.opcional', label: 'Opcional (id)', group: 'Objetos do negócio', description: 'Id do opcional (adicional) de produto.', when: 'Ações de opcionais.' },
  { field: 'attributes.app.entity.categoria', label: 'Categoria (id)', group: 'Objetos do negócio', description: 'Id da categoria de produto.', when: 'Ações de categoria.' },
  { field: 'attributes.app.entity.usuario', label: 'Membro da equipe (id)', group: 'Objetos do negócio', description: 'Id do usuário tocado pela ação (cadastro, permissões, login, redefinição de senha). Quem fez a ação está em Usuário.', when: 'Equipe, login e senha.' },
  { field: 'attributes.app.entity.tap', label: 'Torneira (id)', group: 'Objetos do negócio', description: 'Id da torneira de chope.', when: 'Trocar, remover ou ativar chope.' },
  { field: 'attributes.app.entity.trailer', label: 'Trailer (id)', group: 'Objetos do negócio', description: 'Id do trailer (ponto de venda do modo evento).', when: 'Cadastro de trailer e portal do evento.' },
  { field: 'attributes.app.entity.pedido_cliente', label: 'Pedido do portal (id)', group: 'Objetos do negócio', description: 'Id do pedido feito pelo cliente no portal (QR code), antes de virar pedido da comanda.', when: 'Pedidos e recusas do portal.' },
  { field: 'attributes.app.entity.configuracao_operacional', label: 'Configuração da operação (id)', group: 'Objetos do negócio', description: 'Id da configuração da operação da empresa (módulos e capacidades).', when: 'Alterações de configuração.' },
  { field: 'attributes.app.entity.configuracao_ponto_venda', label: 'Configuração do ponto de venda (id)', group: 'Objetos do negócio', description: 'Id da configuração de um ponto de venda.', when: 'Alterações de configuração do ponto de venda.' },

  // Cliente
  { field: 'attributes.app.entity.cliente', label: 'Cliente (id)', group: 'Cliente', description: 'Id do cliente da comanda ou do cliente tocado pela ação.', when: 'Comanda com cliente associado, ou ação sobre o cliente.' },
  { field: 'attributes.app.cliente.nome', label: 'Cliente', group: 'Cliente', description: 'Nome do cliente da comanda.', when: 'Comanda com cliente associado.', pii: true },
  { field: 'attributes.app.cliente.telefone', label: 'Telefone do cliente', group: 'Cliente', description: 'Telefone do cliente da comanda (só dígitos).', when: 'Comanda com cliente que tem telefone.', pii: true },

  // Cancelamento
  { field: 'attributes.app.cancelamento.tipo', label: 'Tipo de cancelamento', group: 'Cancelamento', description: 'imediato, pendente (aguarda cozinha/bar), confirmado (estação confirmou), entregue (já entregue), pedido_solicitado / pedido_confirmado (pedido inteiro), comanda (inteira), recusa_portal (equipe recusou), cancelado_pelo_cliente (no portal).', when: 'Ações de cancelamento.', example: 'pendente' },
  { field: 'attributes.app.cancelamento.motivo', label: 'Motivo do cancelamento', group: 'Cancelamento', description: 'Motivo digitado pelo operador. A tela só pede motivo para item já entregue e para recusa de pedido do portal.', when: 'Cancelamento de item entregue e recusa do portal.', pii: true },
  { field: 'attributes.app.cancelamento.quantidade', label: 'Qtd. cancelada', group: 'Cancelamento', description: 'Quantas unidades do item foram canceladas (cancelamento parcial cancela menos que o lançado).', when: 'Cancelamento de item.', example: '1' },
  { field: 'attributes.app.cancelamento.estacao', label: 'Estação do cancelamento', group: 'Cancelamento', description: 'cozinha ou bar: estação que precisa confirmar ou que confirmou.', when: 'Cancelamento de item ou pedido com preparo.' },
  { field: 'attributes.app.cancelamento.tratamento_estoque', label: 'Tratamento de estoque', group: 'Cancelamento', description: 'Escolha do operador ao cancelar item entregue: erro de lançamento (volta ao estoque) ou preparado/entregue/perdido (não volta).', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.estoque_estornado', label: 'Estoque devolvido', group: 'Cancelamento', description: 'true quando o cancelamento devolveu o produto ao estoque.', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.valor_retirado', label: 'Valor retirado (R$)', group: 'Cancelamento', description: 'Quanto saiu do total da comanda.', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.pedido_cancelado', label: 'Pedido cancelado junto', group: 'Cancelamento', description: 'true quando o item cancelado era o último ativo e o pedido inteiro virou CANCELADO.', when: 'Cancelamento de item.' },

  // Operação (valores que os alertas leem)
  { field: 'attributes.app.pedido.tempo_preparo_min', label: 'Tempo de preparo (min)', group: 'Operação', description: 'Minutos entre o pedido chegar na cozinha/bar e ficar pronto (ou ser entregue, quando a estação não marca pronto). Alimenta o alerta de cozinha/bar atrasado.', when: 'Avançar pedido para pronto ou entregue.', example: '18' },
  { field: 'attributes.app.caixa.divergencia', label: 'Diferença no fechamento (R$)', group: 'Operação', description: 'Soma das diferenças (sem sinal) entre o contado e o esperado em dinheiro, Pix, débito e crédito. Alimenta o alerta de caixa fechado com diferença.', when: 'Fechar caixa.', example: '2.5' },
  { field: 'attributes.app.caixa.esperado', label: 'Esperado no fechamento (R$)', group: 'Operação', description: 'Total que o sistema esperava no fechamento: dinheiro na gaveta (troco + vendas em dinheiro + suprimentos − sangrias) mais Pix, débito e crédito.', when: 'Fechar caixa.', example: '1480' },
  { field: 'attributes.app.caixa.contado', label: 'Contado no fechamento (R$)', group: 'Operação', description: 'Soma do que foi informado como contado em dinheiro, Pix, débito e crédito ao fechar o caixa.', when: 'Fechar caixa.', example: '1400' },
  { field: 'attributes.app.caixa.sem_contagem', label: 'Fechado sem contagem', group: 'Operação', description: 'true quando os quatro valores contados vieram zerados e havia valor esperado: ninguém contou o caixa. Nesse caso a diferença não é falta de dinheiro.', when: 'Fechar caixa.', example: 'true' },

  // Login e senha
  { field: 'attributes.app.login.resultado', label: 'Resultado do login', group: 'Login e senha', description: 'entrou ou recusado.', when: 'Login.', example: 'recusado' },
  { field: 'attributes.app.login.motivo', label: 'Motivo da recusa do login', group: 'Login e senha', description: 'e-mail ou senha não conferem, ou empresa inativa. A tela mostra a mesma mensagem genérica.', when: 'Login recusado.' },
  { field: 'attributes.app.login.email', label: 'E-mail digitado', group: 'Login e senha', description: 'E-mail digitado no esqueci a senha (pode não existir no cadastro). No login recusado não é gravado: veja E-mail mascarado e Hash do e-mail.', when: 'Esqueci a senha.', pii: true },
  { field: 'attributes.app.login.email_mascarado', label: 'E-mail mascarado', group: 'Login e senha', description: 'E-mail digitado no login recusado, mascarado (primeira letra do nome e do domínio). Pode ser de outra pessoa, por isso não vai inteiro.', when: 'Login recusado.', example: 'f***@e***.com' },
  { field: 'attributes.app.login.email_hash', label: 'Hash do e-mail', group: 'Login e senha', description: 'Hash curto (SHA-256, 12 caracteres) do e-mail digitado no login recusado, em minúsculas. Igual em tentativas com o mesmo e-mail: serve para ver tentativas repetidas.', when: 'Login recusado.', example: '3f2a9c0b1d4e' },
  { field: 'attributes.app.logout.sessao', label: 'Sessão no logout', group: 'Login e senha', description: 'ativa = saiu com a sessão válida; expirada = sessão já vencida, mas a assinatura confere e o autor foi identificado; ausente = sem sessão válida (autor desconhecido).', when: 'Sair do sistema.', example: 'expirada' },
  { field: 'attributes.app.senha.usuario_encontrado', label: 'E-mail cadastrado', group: 'Login e senha', description: 'true quando o e-mail do esqueci a senha pertence a um usuário. A tela responde igual nos dois casos.', when: 'Esqueci a senha.' },
  { field: 'attributes.app.senha.email_enviado', label: 'Link enviado', group: 'Login e senha', description: 'true quando o e-mail com o link de redefinição saiu; false quando o envio falhou.', when: 'Esqueci a senha com e-mail cadastrado.' },

  // Conteúdo
  { field: 'attributes.app.payload.input', label: 'Dados enviados', group: 'Conteúdo', description: 'O que a tela enviou (JSON), com senha, token, CPF, cartão, endereço e observação mascarados. Textos longos aparecem, mas não servem para busca.', when: 'Ações com corpo ou filtros.', pii: true },
  { field: 'attributes.app.payload.output', label: 'Resposta', group: 'Conteúdo', description: 'O que o sistema devolveu (JSON), com a mesma máscara. Respostas grandes aparecem só com o tamanho.', when: 'Ações com resposta JSON.', pii: true },

  // Banco
  { field: 'attributes.app.sql.text', label: 'SQL executado', group: 'Banco de dados', description: 'Roteiro do SQL que a ação executou, com os valores no lugar dos parâmetros, na ordem, com tempo e linhas de cada comando.', when: 'Ações que tocaram o banco.', pii: true },
  { field: 'attributes.app.database.query_count', label: 'Qtd. de SQL', group: 'Banco de dados', description: 'Quantos comandos SQL a ação executou.', when: 'Sempre.' },
  { field: 'attributes.app.database.distinct_statements', label: 'SQL distintos', group: 'Banco de dados', description: 'Quantos comandos diferentes (mesmo texto conta uma vez).', when: 'Sempre.' },
  { field: 'attributes.app.database.max_repeats', label: 'Maior repetição de SQL', group: 'Banco de dados', description: 'Quantas vezes o comando mais repetido rodou. Valor alto indica consulta em laço (N+1).', when: 'Sempre.' },
  { field: 'attributes.app.database.failed_count', label: 'SQL com erro', group: 'Banco de dados', description: 'Quantos comandos SQL falharam.', when: 'Sempre.' },
  { field: 'attributes.app.database.sem_detalhe', label: 'SQL sem detalhe', group: 'Banco de dados', description: 'Comandos além dos 300 primeiros da ação: sem parâmetros nem horário de cada um, mas contados por texto na lista de comandos (statements), na maior repetição e nas falhas.', when: 'Ações com mais de 300 comandos SQL.', example: '120' },
  { field: 'attributes.app.database.capture', label: 'Captura de SQL', group: 'Banco de dados', description: 'in_process = SQL capturado no driver do Postgres; none = captura desligada neste ambiente (sem SQL no documento).', when: 'Sempre.' },

  // Técnico
  { field: 'attributes.app.consulta.automatica', label: 'Atualização automática', group: 'Ação', description: 'true quando a ação é uma consulta que a tela repete sozinha (fila da cozinha, ranking, portal do cliente). Só a primeira de cada 10 min por pessoa e rota vira documento.', when: 'Consultas de atualização automática.', example: 'true' },
  { field: 'attributes.app.consulta.omitidas', label: 'Repetições omitidas', group: 'Ação', description: 'Quantas consultas automáticas iguais (mesma pessoa, empresa e rota) aconteceram desde o documento anterior e não foram registradas.', when: 'Consultas de atualização automática.', example: '19' },
  { field: 'attributes.app.erro.tipo', label: 'Tipo do erro', group: 'Ação', description: 'Por que não deu certo: validacao (dado inválido), código do banco (P2002 = duplicado), http_<status> na recusa de regra (http_409 conflito, http_403 sem permissão) ou a classe do erro. Detalhe no log, pelo correlationId.', when: 'Status 400 ou mais.', example: 'validacao' },
  { field: 'attributes.http.request.method', label: 'Método HTTP', group: 'Técnico', description: 'GET, POST, PUT, PATCH ou DELETE.', when: 'Sempre.' },
  { field: 'attributes.http.route', label: 'Rota', group: 'Técnico', description: 'Rota da API com parâmetros, por exemplo /api/operacao/comandas/:id/pedidos.', when: 'Sempre.' },
  { field: 'attributes.http.response.status_code', label: 'Status HTTP', group: 'Técnico', description: 'Código HTTP da resposta (200, 201, 400, 409, 500…).', when: 'Sempre.' },
  { field: 'attributes.correlationId', label: 'Correlação', group: 'Técnico', description: 'Id de correlação enviado pela tela (ou gerado no servidor) que liga este documento aos logs técnicos, ao trace e à auditoria. Requisição repetida com o mesmo id aparece em mais de uma ação.', when: 'Sempre.' },
  { field: 'attributes.trace_id', label: 'Trace', group: 'Técnico', description: 'Id do trace no APM, para abrir a requisição completa.', when: 'Quando há trace ativo.' },
  { field: 'attributes.event.id', label: 'Id do evento', group: 'Técnico', description: 'Identificador único do documento. Para ligar com logs e trace use o Id da ação.', when: 'Sempre.' },
  { field: 'attributes.event.action', label: 'Tipo de evento', group: 'Técnico', description: 'Sempre functional.action neste índice (padrão ECS).', when: 'Sempre.' },
  { field: 'attributes.event.outcome', label: 'Desfecho', group: 'Técnico', description: 'success quando a ação foi aceita; failure quando foi recusada ou deu erro.', when: 'Sempre.' },
  { field: 'attributes.data_stream.namespace', label: 'Ambiente', group: 'Técnico', description: 'dev ou prd (namespace do índice).', when: 'Sempre.' },
  { field: 'attributes.event.category', label: 'Categoria', group: 'Técnico', description: 'Sempre functional neste índice.', when: 'Sempre.' },
];

/** Tradução dos códigos de ação (app.action.name). */
export const ACTION_LABELS: Record<string, string> = {
  'sessao.login': 'Entrou no sistema',
  'sessao.logout': 'Saiu do sistema',
  'configuracao.consultar_operacao': 'Consultou as configurações da operação',
  'configuracao.alterar_operacao': 'Alterou as configurações da operação',

  'caixa.consultar': 'Consultou o caixa',
  'caixa.abrir': 'Abriu o caixa',
  'caixa.fechar': 'Fechou o caixa',
  'caixa.registrar_movimento': 'Registrou sangria ou suprimento',
  'caixa.corrigir_movimento': 'Corrigiu sangria ou suprimento',
  'caixa.encerrar_administrativo': 'Encerrou o caixa administrativamente',
  'caixa.consultar_sessao': 'Consultou uma sessão de caixa',
  'caixa.listar_comandas': 'Listou as comandas de uma sessão de caixa',
  'caixa.consultar_cardapio': 'Consultou o cardápio do caixa',
  'caixa.alterar_cardapio': 'Alterou o cardápio do caixa',
  'caixa.alterar_preco': 'Alterou preço no cardápio',
  'caixa.trocar_chope': 'Trocou o chope de uma torneira',
  'caixa.remover_chope': 'Removeu o chope de uma torneira',

  'estoque.consultar': 'Consultou o estoque',
  'estoque.entrada': 'Deu entrada no estoque',
  'estoque.saida': 'Deu saída no estoque',
  'estoque.ajuste': 'Ajustou o estoque',
  'estoque.definir_minimo': 'Definiu o estoque mínimo',

  'cozinha.consultar_fila': 'Consultou a fila da cozinha',
  'cozinha.avancar_pedido': 'Cozinha avançou o pedido',
  'cozinha.confirmar_cancelamento': 'Cozinha confirmou cancelamento de item',
  'cozinha.solicitar_cancelamento_pedido': 'Pediu o cancelamento de um pedido inteiro da cozinha',
  'cozinha.confirmar_cancelamento_pedido': 'Cozinha confirmou o cancelamento do pedido inteiro',
  'bar.consultar_fila': 'Consultou a fila do bar',
  'bar.avancar_pedido': 'Bar avançou o pedido',
  'bar.confirmar_cancelamento': 'Bar confirmou cancelamento de item',
  'bar.solicitar_cancelamento_pedido': 'Pediu o cancelamento de um pedido inteiro do bar',
  'bar.confirmar_cancelamento_pedido': 'Bar confirmou o cancelamento do pedido inteiro',

  'comanda.filtrar': 'Listou comandas',
  'comanda.consultar': 'Abriu os detalhes da comanda',
  'comanda.abrir': 'Abriu comanda',
  'comanda.lancar_itens': 'Lançou itens na comanda',
  'comanda.fechar': 'Fechou a comanda (pagamento)',
  'comanda.cancelar': 'Cancelou a comanda',
  'comanda.aplicar_desconto': 'Aplicou desconto na comanda',
  'comanda.vincular_cliente': 'Associou cliente à comanda',
  'comanda.cancelar_item': 'Cancelou item da comanda',
  'comanda.alterar_item': 'Alterou item da comanda',
  'comanda.fechar_grupo': 'Fechou comandas em grupo',
  'comanda.atender_balcao': 'Atendeu no balcão',
  'comanda.avisar_cliente': 'Marcou que o cliente foi avisado',
  'comanda.cancelar_solicitacao_pagamento': 'Cancelou a solicitação de pagamento',
  'comanda.espelho_turno': 'Consultou o espelho do turno da comanda',

  'comanda_evento.cancelar_item': 'Cancelou item da comanda (modo evento)',
  'comanda_evento.cancelar': 'Cancelou a comanda (modo evento)',
  'pedido_portal.recusar': 'Recusou pedido do portal do cliente (modo evento)',

  'produto.listar': 'Listou produtos',
  'produto.criar': 'Cadastrou produto',
  'produto.alterar': 'Alterou produto',
  'produto.excluir': 'Excluiu produto',
  'produto.listar_categorias': 'Listou categorias de produto',
  'produto.criar_categoria': 'Criou categoria de produto',
  'produto.alterar_categoria': 'Alterou categoria de produto',
  'produto.excluir_categoria': 'Excluiu categoria de produto',
  'produto.ordenar_categorias': 'Mudou a ordem das categorias',
  'produto.consultar_ordem_categorias': 'Consultou a ordem das categorias',
  'produto.consultar': 'Abriu os detalhes do produto',
  'produto.ativar_desativar': 'Ativou ou desativou produto',
  'produto.consultar_opcionais': 'Consultou os opcionais do produto',
  'produto.definir_opcionais': 'Definiu os opcionais do produto',
  'produto.consultar_combo': 'Consultou a composição do combo',
  'produto.definir_combo': 'Alterou a composição do combo',
  'produto.converter_combo': 'Converteu produto em combo',
  'opcional.listar': 'Listou opcionais',
  'opcional.criar': 'Criou opcional',
  'opcional.alterar': 'Alterou opcional',
  'opcional.excluir': 'Excluiu opcional',
  'cardapio.listar': 'Listou cardápios',
  'cardapio.consultar_catalogo': 'Consultou o catálogo do cardápio',
  'cardapio.consultar': 'Abriu os detalhes do cardápio',
  'cardapio.criar': 'Criou cardápio',
  'cardapio.alterar': 'Alterou cardápio',
  'cardapio.ativar_desativar': 'Ativou ou desativou cardápio',
  'cardapio.excluir': 'Excluiu cardápio',

  'sessao.consultar': 'Conferiu a sessão (quem está logado)',
  'senha.solicitar_redefinicao': 'Pediu link para redefinir a senha',
  'senha.redefinir': 'Redefiniu a senha pelo link',

  'conta_pendente.listar': 'Listou contas pendentes',
  'conta_pendente.consultar_resumo': 'Consultou o resumo de recebimentos de contas pendentes',
  'conta_pendente.receber': 'Recebeu pagamento de conta pendente',
  'venda_avulsa.registrar': 'Registrou venda avulsa (sem comanda aberta)',
  'venda_avulsa.registrar_evento': 'Registrou venda avulsa (modo evento)',

  'agenda.listar_ocorrencias': 'Consultou a agenda',
  'agenda.listar_arquivadas': 'Listou agendas arquivadas',
  'agenda.criar': 'Criou agenda',
  'agenda.alterar': 'Alterou agenda',
  'agenda.ativar': 'Salvou e ativou agenda',
  'agenda.interromper': 'Interrompeu agenda',
  'agenda.retomar': 'Retomou agenda',
  'agenda.arquivar': 'Arquivou agenda',
  'agenda.gerar_ocorrencias': 'Gerou os dias da agenda',
  'agenda.agendar': 'Criou agendamento',
  'agenda.criar_ocorrencia': 'Criou um dia avulso na agenda',
  'agenda.cancelar_ocorrencia': 'Cancelou um dia da agenda',
  'agenda.restaurar_ocorrencia': 'Restaurou um dia da agenda',

  'cliente.listar': 'Listou clientes',
  'cliente.consultar': 'Abriu o cadastro do cliente',
  'cliente.consultar_historico': 'Consultou o histórico do cliente',
  'cliente.criar': 'Cadastrou cliente',
  'cliente.buscar_ou_criar': 'Identificou cliente pelo telefone (cria se não existe)',
  'cliente.alterar': 'Alterou cadastro do cliente',
  'cliente.unir': 'Uniu cadastros duplicados do cliente',
  'cliente.excluir': 'Excluiu cliente',
  'cliente.anonimizar': 'Anonimizou cliente (LGPD)',

  'equipe.listar': 'Listou a equipe',
  'equipe.cadastrar': 'Cadastrou membro da equipe',
  'equipe.alterar_permissoes': 'Alterou permissões de membro da equipe',

  'dashboard.consultar': 'Abriu o dashboard',
  'dashboard.consultar_produtos': 'Consultou o ranking de produtos do dashboard',
  'dashboard.consultar_empresa': 'Abriu o dashboard da empresa',

  'configuracao.consultar_contexto': 'Carregou a configuração da operação (ao abrir o sistema)',
  'configuracao.alterar_modulos': 'Alterou módulos da operação',
  'configuracao.alterar_capacidades': 'Alterou capacidades da operação (cozinha, bar, estoque…)',
  'ponto_venda.listar': 'Listou pontos de venda',
  'ponto_venda.criar': 'Criou ponto de venda',
  'configuracao.consultar_marca': 'Consultou a marca (logo e cores)',
  'configuracao.alterar_marca': 'Alterou a marca (cores e textos)',
  'configuracao.extrair_cores': 'Extraiu as cores do logo',
  'configuracao.enviar_logo': 'Enviou logo',
  'configuracao.enviar_fundo_portal': 'Enviou fundo do portal',
  'configuracao.remover_fundo_portal': 'Removeu fundo do portal',
  'configuracao.alterar_chave_pix': 'Alterou a chave PIX',
  'configuracao.alterar_modo_operacao': 'Alterou as preferências da tela de comandas',
  'configuracao.consultar_categorias_portal': 'Consultou as categorias do portal',
  'configuracao.alterar_categorias_portal': 'Alterou as categorias do portal',
  'configuracao.consultar_alerta_balcao': 'Consultou o alerta de balcão do portal',
  'configuracao.alterar_alerta_balcao': 'Alterou o alerta de balcão do portal',

  'evento.listar': 'Listou eventos',
  'evento.listar_ativos': 'Listou eventos ativos',
  'evento.consultar_ativo': 'Consultou o evento ativo',
  'evento.consultar': 'Abriu os detalhes do evento',
  'evento.consultar_dashboard': 'Abriu o dashboard do evento',
  'evento.consultar_resumo': 'Consultou o resumo executivo do evento',
  'evento.listar_transacoes': 'Listou as transações do evento',
  'evento.exportar_transacoes': 'Exportou as transações do evento (CSV)',
  'evento.listar_taps': 'Listou as torneiras do evento',
  'evento.trocar_chope': 'Trocou o chope de uma torneira do evento',
  'evento.remover_chope': 'Removeu o chope de uma torneira do evento',
  'evento.ativar_tap': 'Ativou ou desativou torneira do evento',
  'evento.consultar_cardapio': 'Consultou o cardápio do evento',
  'evento.alterar_cardapio': 'Alterou o cardápio do evento',
  'evento.criar': 'Criou evento',
  'evento.alterar': 'Alterou evento',
  'evento.iniciar': 'Iniciou evento',
  'evento.fechar': 'Encerrou evento',
  'evento.reabrir': 'Reabriu evento',
  'evento.cancelar_agendamento': 'Cancelou o agendamento do evento',
  'evento.reverter_para_agendado': 'Voltou o evento para agendado',
  'evento.excluir': 'Excluiu evento',
  'evento_caixa.consultar': 'Consultou o caixa do evento',
  'evento_caixa.abrir': 'Abriu o caixa do evento',
  'evento_caixa.registrar_movimento': 'Registrou sangria ou suprimento no caixa do evento',
  'evento_caixa.fechar': 'Fechou o caixa do evento',
  'evento_conta_pendente.listar': 'Listou contas pendentes do evento',
  'evento_conta_pendente.receber': 'Recebeu pagamento de conta pendente do evento',

  'portal.consultar_empresa': 'Cliente abriu o portal (dados da empresa)',
  'portal.consultar_ponto_venda': 'Cliente abriu o portal do ponto de venda',
  'portal.identificar_cliente': 'Portal procurou o cliente pelo telefone',
  'portal.consultar_cardapio': 'Cliente consultou o cardápio no portal',
  'portal.consultar_categorias': 'Cliente consultou as categorias no portal',
  'portal.consultar_comanda': 'Cliente consultou a comanda no portal',
  'portal.abrir_comanda': 'Cliente abriu comanda pelo portal (QR code)',
  'portal.fazer_pedido': 'Cliente fez pedido pelo portal',
  'portal.solicitar_pagamento': 'Cliente pediu a conta pelo portal',
  'portal.sair': 'Cliente saiu do portal',
  'portal_evento.consultar_trailer': 'Cliente abriu o portal do trailer (evento)',
  'portal_evento.identificar_cliente': 'Portal do evento procurou o cliente pelo telefone',
  'portal_evento.entrar': 'Cliente entrou no portal do evento',
  'portal_evento.consultar_comanda': 'Cliente consultou a comanda no portal do evento',
  'portal_evento.consultar_cardapio': 'Cliente consultou o cardápio no portal do evento',
  'portal_evento.listar_pedidos': 'Cliente listou os pedidos no portal do evento',
  'portal_evento.fazer_pedido': 'Cliente fez pedido pelo portal do evento',
  'portal_evento.cancelar_pedido': 'Cliente cancelou pedido no portal do evento',
  'sistema.consultar_origem_app': 'Consultou o endereço do app (desenvolvimento)',
  'sistema.consultar_bloqueio_escrita': 'Conferiu se o sistema está em manutenção (escrita bloqueada)',

  'comanda_evento.abrir': 'Abriu comanda (modo evento)',
  'comanda_evento.listar': 'Listou comandas do evento',
  'comanda_evento.consultar': 'Abriu os detalhes da comanda (modo evento)',
  'comanda_evento.lancar_itens': 'Lançou item na comanda (modo evento)',
  'comanda_evento.lancar_itens_lote': 'Lançou itens na comanda (modo evento)',
  'comanda_evento.aplicar_desconto': 'Aplicou desconto na comanda (modo evento)',
  'comanda_evento.fechar': 'Fechou a comanda (modo evento, pagamento)',
  'comanda_evento.fechar_grupo': 'Fechou comandas em grupo (modo evento)',
  'pedido_portal.listar': 'Listou pedidos do portal (modo evento)',
  'pedido_portal.confirmar': 'Confirmou pedido do portal (modo evento)',

  'tap.listar': 'Listou torneiras',
  'tap.criar': 'Cadastrou torneira',
  'tap.alterar': 'Alterou torneira',
  'tap.excluir': 'Excluiu torneira',
  'tap.ativar_desativar': 'Ativou ou desativou torneira',
  'caixa.listar_taps': 'Listou as torneiras no caixa',
  'trailer.listar': 'Listou trailers',
  'trailer.listar_operacao': 'Listou trailers em operação',
  'trailer.criar': 'Cadastrou trailer',
  'trailer.alterar': 'Alterou trailer',
  'trailer.excluir': 'Excluiu trailer',
  'trailer.ativar_desativar': 'Ativou ou desativou trailer',

  'relatorio.consultar_evento': 'Consultou o relatório do evento',
  'relatorio.exportar_evento': 'Exportou o relatório do evento (CSV)',
  'ranking.consultar_pdv': 'Consultou o ranking do ponto de venda',
  'ranking.consultar_pdv_periodo': 'Consultou o ranking do ponto de venda por período',
  'ranking.consultar_pdv_ocorrencias': 'Consultou o ranking por dia da agenda',
  'ranking.consultar_pdv_agenda': 'Consultou o ranking de uma agenda',
  'ranking.consultar_evento': 'Consultou o ranking do evento',
  'ranking.consultar_evento_periodo': 'Consultou o ranking do evento por período',
  'ranking.consultar_serie': 'Consultou o ranking de uma série de eventos',
  'dashboard.consultar_produto': 'Consultou um produto no dashboard',
  'caixa.consultar_recebimentos_anteriores': 'Consultou recebimentos de turnos anteriores',
  'onboarding.consultar_pendencias': 'Consultou as pendências de configuração inicial',
  'notificacao.consultar_chave': 'Preparou notificações no aparelho',
  'notificacao.ativar': 'Ativou notificações no aparelho',
  'notificacao.desativar': 'Desativou notificações no aparelho',

  'admin.listar_empresas': 'Admin listou empresas',
  'admin.criar_empresa': 'Admin criou empresa',
  'admin.provisionar_empresa': 'Admin provisionou empresa',
  'admin.consultar_empresa': 'Admin abriu os detalhes da empresa',
  'admin.alterar_empresa': 'Admin alterou empresa',
  'admin.consultar_configuracao_empresa': 'Admin consultou a configuração da empresa',
  'admin.alterar_configuracao_empresa': 'Admin alterou a configuração da empresa',
  'admin.extrair_cores_empresa': 'Admin extraiu de novo as cores da empresa',
  'admin.ativar_desativar_empresa': 'Admin ativou ou desativou empresa',
  'admin.consultar_metricas': 'Admin consultou métricas mensais',
  'admin.consultar_configuracoes': 'Admin consultou configurações da plataforma',
  'admin.alterar_configuracoes': 'Admin alterou configurações da plataforma',
  'admin.testar_email': 'Admin testou o envio de e-mail',
  'admin.listar_backups': 'Admin listou backups',
  'admin.gerar_backup': 'Admin gerou backup',
  'admin.baixar_backup': 'Admin baixou backup',
};

/** Texto da descrição no Kibana (limite de 300 caracteres do data view). */
export const KIBANA_DESCRIPTION_MAX = 300;
export function kibanaDescription(f: FieldEntry): string {
  return `${f.description} Quando: ${f.when}${f.pii ? ' Pode conter dado pessoal.' : ''}`;
}

/** Casos de cancelamento: o que o suporte vê para cada um (página do dicionário). */
export type CancelScenario = {
  /** Valor de app.cancelamento.tipo (ou `recusado` para tentativa recusada). */
  tipo: string;
  cenario: string;
  quem: string;
  acoes: string[];
  exemplo: string;
  campos: string;
  proximo: string;
};

export const CANCEL_SCENARIOS: CancelScenario[] = [
  {
    tipo: 'imediato', cenario: 'Item sem preparo (ex.: água, lata) ainda não entregue', quem: 'Caixa/garçom, na tela da comanda',
    acoes: ['comanda.cancelar_item'], exemplo: 'Cancelado 1× Água da comanda nº 4',
    campos: 'Qtd. cancelada; Item, Produto e Pedido (id); Pedido cancelado junto quando era o último item',
    proximo: 'Nenhum: o item sai da comanda na hora.',
  },
  {
    tipo: 'pendente', cenario: 'Item com preparo (cozinha ou bar) ainda não entregue', quem: 'Caixa/garçom, na tela da comanda',
    acoes: ['comanda.cancelar_item'], exemplo: 'Solicitado cancelamento de 1× Porção da comanda nº 4; aguardando confirmação da cozinha',
    campos: 'Qtd. cancelada; Estação; Item, Produto e Pedido (id)',
    proximo: 'A estação precisa confirmar (tipo confirmado). Até lá o item fica "em cancelamento".',
  },
  {
    tipo: 'confirmado', cenario: 'Cozinha ou bar confirma o cancelamento pendente de um item', quem: 'Cozinha/bar, no painel da estação',
    acoes: ['cozinha.confirmar_cancelamento', 'bar.confirmar_cancelamento'],
    exemplo: 'Cozinha confirmou o cancelamento de 1× Porção da comanda nº 4 · Pedido nº 12 da comanda nº 4 cancelado: nenhum item ativo',
    campos: 'Qtd. cancelada; Estação; Pedido cancelado junto (true quando o pedido ficou sem itens)',
    proximo: 'Fim do cancelamento do item. Filtre pelo mesmo Item da comanda (id) para ver o pedido (pendente) e a confirmação.',
  },
  {
    tipo: 'entregue', cenario: 'Item já entregue ao cliente (inclusive chope servido)', quem: 'Caixa com permissão "Cancelar item já entregue"',
    acoes: ['comanda.cancelar_item'],
    exemplo: 'Cancelado 1× Drink já entregue da comanda nº 4 (R$ 28,50 retirados) · motivo: Cliente desistiu · estoque devolvido',
    campos: 'Motivo; Tratamento de estoque; Estoque devolvido; Valor retirado; Qtd. cancelada; Estação',
    proximo: 'Nenhum. Só é aceito em comanda sem pagamento. Clique repetido gera "Repetição sem nova alteração".',
  },
  {
    tipo: 'pedido_solicitado', cenario: 'Pedido inteiro marcado para cancelar no painel da estação', quem: 'Dono',
    acoes: ['cozinha.solicitar_cancelamento_pedido', 'bar.solicitar_cancelamento_pedido'],
    exemplo: 'Pedido nº 12 da comanda nº 4 com cancelamento solicitado na cozinha',
    campos: 'Estação; Pedido e Comanda (id)',
    proximo: 'A estação confirma (tipo pedido_confirmado).',
  },
  {
    tipo: 'pedido_confirmado', cenario: 'Estação confirma o cancelamento de um pedido inteiro', quem: 'Cozinha/bar, no painel da estação',
    acoes: ['cozinha.confirmar_cancelamento_pedido', 'bar.confirmar_cancelamento_pedido'],
    exemplo: 'Pedido nº 12 da comanda nº 4 cancelado na cozinha',
    campos: 'Estação; Pedido e Comanda (id)',
    proximo: 'Fim. Acontece depois de pedido_solicitado ou do cancelamento da comanda inteira com pedido na fila.',
  },
  {
    tipo: 'comanda', cenario: 'Comanda inteira cancelada', quem: 'Caixa com permissão de cancelar comanda, ou dono',
    acoes: ['comanda.cancelar', 'comanda_evento.cancelar'],
    exemplo: 'Cancelada a comanda nº 3; 1 pedido(s) aguardando a cozinha/bar confirmar o cancelamento',
    campos: 'Tipo de cancelamento; Comanda e Sessão de caixa (id)',
    proximo: 'Cada pedido que estava na fila precisa ser confirmado pela estação (pedido_confirmado). Recusado se a comanda tem pagamento.',
  },
  {
    tipo: 'recusa_portal', cenario: 'Pedido feito pelo cliente no portal recusado (modo evento)', quem: 'Operador do evento',
    acoes: ['pedido_portal.recusar'], exemplo: 'Pedido do portal recusado · motivo: sem estoque',
    campos: 'Motivo; Tipo de cancelamento',
    proximo: 'Nenhum.',
  },
  {
    tipo: 'recusado', cenario: 'Tentativa de cancelar recusada pelo sistema', quem: 'Qualquer um',
    acoes: ['comanda.cancelar_item', 'comanda.cancelar', 'cozinha.confirmar_cancelamento', 'bar.confirmar_cancelamento'],
    exemplo: 'Recusado: Cancelou item da comanda · Este item já está em cancelamento',
    campos: 'Resultado = rejected; o motivo da recusa está na frase e em Resposta. Não tem Tipo de cancelamento.',
    proximo: 'Nada mudou. Veja a lista de recusas comuns abaixo.',
  },
  {
    tipo: 'cancelado_pelo_cliente', cenario: 'Cliente cancela o próprio pedido no portal do evento antes de a equipe confirmar', quem: 'Cliente, no celular (portal do evento)',
    acoes: ['portal_evento.cancelar_pedido'], exemplo: 'Cliente cancelou o pedido pelo portal',
    campos: 'Tipo de cancelamento; Pedido do portal (id) quando a rota o informa',
    proximo: 'Nenhum: o pedido some da fila da equipe.',
  },
];

/** Mensagens de recusa mais comuns nos cancelamentos e o que significam. */
export const CANCEL_REJECTIONS: Array<{ mensagem: string; significado: string }> = [
  { mensagem: 'Este item já está em cancelamento', significado: 'Já existe um cancelamento pendente para o item; falta a estação confirmar.' },
  { mensagem: 'Este pedido já foi cancelado', significado: 'O pedido do item já foi cancelado (ou está com cancelamento pendente).' },
  { mensagem: 'Este item não possui cancelamento pendente', significado: 'A estação tentou confirmar um item que ninguém pediu para cancelar (ou já confirmado).' },
  { mensagem: 'Comanda não encontrada ou fechada', significado: 'A comanda já foi fechada ou cancelada.' },
  { mensagem: 'Esta comanda possui pagamentos. Use o fluxo próprio de correção ou estorno.', significado: 'Item entregue não pode ser cancelado depois de pagamento registrado.' },
  { mensagem: 'Comanda com pagamento registrado não pode ser cancelada', significado: 'A comanda inteira não pode ser cancelada com pagamento registrado.' },
  { mensagem: 'A quantidade disponível mudou em outra sessão. Atualize a comanda e tente novamente.', significado: 'Outra pessoa alterou o item ao mesmo tempo.' },
  { mensagem: 'Quantidade inválida para cancelamento', significado: 'Quantidade maior que a lançada ou menor que 1.' },
  { mensagem: 'Só o dono pode cancelar um pedido', significado: 'Pedido inteiro só pode ser marcado para cancelar pelo dono.' },
];
