/**
 * Dicionário de dados da trilha funcional (TAP-209) — fonte única.
 *
 * Daqui saem os rótulos e descrições do data view no Kibana e a página
 * docs/observability/DICIONARIO-TRILHA-FUNCIONAL.md
 * (scripts/obs/functional-dictionary.ts). Campo novo na trilha = linha nova aqui.
 */

export type FieldGroup = 'Ação' | 'Quem' | 'Onde' | 'Objetos do negócio' | 'Cliente' | 'Cancelamento' | 'Conteúdo' | 'Banco de dados' | 'Técnico';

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
  { field: 'attributes.app.action.id', label: 'Id da ação', group: 'Ação', description: 'Identificador único da ação (correlation id). Liga o documento aos logs técnicos e ao trace.', when: 'Sempre.' },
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

  // Cliente
  { field: 'attributes.app.entity.cliente', label: 'Cliente (id)', group: 'Cliente', description: 'Id do cliente da comanda ou do cliente tocado pela ação.', when: 'Comanda com cliente associado, ou ação sobre o cliente.' },
  { field: 'attributes.app.cliente.nome', label: 'Cliente', group: 'Cliente', description: 'Nome do cliente da comanda.', when: 'Comanda com cliente associado.', pii: true },
  { field: 'attributes.app.cliente.telefone', label: 'Telefone do cliente', group: 'Cliente', description: 'Telefone do cliente da comanda (só dígitos).', when: 'Comanda com cliente que tem telefone.', pii: true },

  // Cancelamento
  { field: 'attributes.app.cancelamento.tipo', label: 'Tipo de cancelamento', group: 'Cancelamento', description: 'imediato (saiu na hora), pendente (aguarda cozinha/bar), confirmado (estação confirmou), entregue (item já entregue), pedido_solicitado / pedido_confirmado (pedido inteiro), comanda (comanda inteira), recusa_portal.', when: 'Ações de cancelamento.', example: 'pendente' },
  { field: 'attributes.app.cancelamento.motivo', label: 'Motivo do cancelamento', group: 'Cancelamento', description: 'Motivo digitado pelo operador. A tela só pede motivo para item já entregue e para recusa de pedido do portal.', when: 'Cancelamento de item entregue e recusa do portal.', pii: true },
  { field: 'attributes.app.cancelamento.quantidade', label: 'Qtd. cancelada', group: 'Cancelamento', description: 'Quantas unidades do item foram canceladas (cancelamento parcial cancela menos que o lançado).', when: 'Cancelamento de item.', example: '1' },
  { field: 'attributes.app.cancelamento.estacao', label: 'Estação do cancelamento', group: 'Cancelamento', description: 'cozinha ou bar: estação que precisa confirmar ou que confirmou.', when: 'Cancelamento de item ou pedido com preparo.' },
  { field: 'attributes.app.cancelamento.tratamento_estoque', label: 'Tratamento de estoque', group: 'Cancelamento', description: 'Escolha do operador ao cancelar item entregue: erro de lançamento (volta ao estoque) ou preparado/entregue/perdido (não volta).', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.estoque_estornado', label: 'Estoque devolvido', group: 'Cancelamento', description: 'true quando o cancelamento devolveu o produto ao estoque.', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.valor_retirado', label: 'Valor retirado (R$)', group: 'Cancelamento', description: 'Quanto saiu do total da comanda.', when: 'Cancelamento de item entregue.' },
  { field: 'attributes.app.cancelamento.pedido_cancelado', label: 'Pedido cancelado junto', group: 'Cancelamento', description: 'true quando o item cancelado era o último ativo e o pedido inteiro virou CANCELADO.', when: 'Cancelamento de item.' },

  // Conteúdo
  { field: 'attributes.app.payload.input', label: 'Dados enviados', group: 'Conteúdo', description: 'O que a tela enviou (JSON), com senha, token, CPF, cartão, endereço e observação mascarados. Textos longos aparecem, mas não servem para busca.', when: 'Ações com corpo ou filtros.', pii: true },
  { field: 'attributes.app.payload.output', label: 'Resposta', group: 'Conteúdo', description: 'O que o sistema devolveu (JSON), com a mesma máscara. Respostas grandes aparecem só com o tamanho.', when: 'Ações com resposta JSON.', pii: true },

  // Banco
  { field: 'attributes.app.sql.text', label: 'SQL executado', group: 'Banco de dados', description: 'Roteiro do SQL que a ação executou, com os valores no lugar dos parâmetros, na ordem, com tempo e linhas de cada comando.', when: 'Ações que tocaram o banco.', pii: true },
  { field: 'attributes.app.database.query_count', label: 'Qtd. de SQL', group: 'Banco de dados', description: 'Quantos comandos SQL a ação executou.', when: 'Sempre.' },
  { field: 'attributes.app.database.distinct_statements', label: 'SQL distintos', group: 'Banco de dados', description: 'Quantos comandos diferentes (mesmo texto conta uma vez).', when: 'Sempre.' },
  { field: 'attributes.app.database.max_repeats', label: 'Maior repetição de SQL', group: 'Banco de dados', description: 'Quantas vezes o comando mais repetido rodou. Valor alto indica consulta em laço (N+1).', when: 'Sempre.' },
  { field: 'attributes.app.database.failed_count', label: 'SQL com erro', group: 'Banco de dados', description: 'Quantos comandos SQL falharam.', when: 'Sempre.' },
  { field: 'attributes.app.database.capture', label: 'Captura de SQL', group: 'Banco de dados', description: 'in_process = SQL capturado no driver do Postgres; none = captura desligada neste ambiente (sem SQL no documento).', when: 'Sempre.' },

  // Técnico
  { field: 'attributes.http.request.method', label: 'Método HTTP', group: 'Técnico', description: 'GET, POST, PUT, PATCH ou DELETE.', when: 'Sempre.' },
  { field: 'attributes.http.route', label: 'Rota', group: 'Técnico', description: 'Rota da API com parâmetros, por exemplo /api/operacao/comandas/:id/pedidos.', when: 'Sempre.' },
  { field: 'attributes.http.response.status_code', label: 'Status HTTP', group: 'Técnico', description: 'Código HTTP da resposta (200, 201, 400, 409, 500…).', when: 'Sempre.' },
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
