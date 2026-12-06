import type { ActionSpec } from './action-catalog.js';
import { fraseOperacaoComandas } from './frases-operacao.js';

/**
 * Catálogo das áreas fora do PDV de balcão (TAP-209): contas pendentes, venda avulsa,
 * agenda, clientes, equipe, eventos, catálogo (cardápios/produtos/opcionais),
 * dashboard, configurações e login/senha. Mesmas regras do action-catalog.ts.
 *
 * Frase: quando a ação não gera frase de transação, "<o que foi feito>: <nome do objeto>"
 * (nome do produto, cliente, evento, agenda…). Nunca e-mail, senha ou token.
 */

type Objects = { input?: unknown; output?: unknown; filters?: unknown };
type EntityRule = NonNullable<ActionSpec['entities']>[number];

const out = (type: string, path: string): EntityRule => ({ type, from: 'output', path });
const inp = (type: string, path: string): EntityRule => ({ type, from: 'input', path });

const get = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>)[key] : undefined;

/** Nome do objeto da ação: resposta primeiro (o que ficou salvo), depois o que foi enviado. */
export function nomeDoObjeto({ input, output }: Objects, embrulho?: string): string | undefined {
  const candidatos = [
    embrulho ? get(get(output, embrulho), 'nome') : undefined,
    get(output, 'nome'),
    embrulho ? get(get(input, embrulho), 'nome') : undefined,
    get(input, 'nome'),
  ];
  const nome = candidatos.find((v): v is string => typeof v === 'string' && v.trim() !== '');
  return nome?.trim().slice(0, 120);
}

/** "Produto cadastrado: Chope IPA" ou só "Produto excluído" quando não há nome. */
const nomeado = (frase: string, embrulho?: string) => (objects: Objects) => {
  const nome = nomeDoObjeto(objects, embrulho);
  return nome ? `${frase}: ${nome}` : frase;
};
const fixo = (frase: string) => () => frase;
/** "Torneira 1 cadastrada com Pilsen". Número e chope vêm da resposta (a tap salva). */
const fraseTorneira = (verbo: string) => ({ output, input }: Objects) => {
  const numero = get(output, 'numero') ?? get(input, 'numero');
  const chope = get(get(output, 'produto'), 'nome');
  return `Torneira${typeof numero === 'number' ? ` ${numero}` : ''} ${verbo}${typeof chope === 'string' && chope ? ` com ${chope}` : ''}`;
};

/** "Cliente anonimizado; 3 venda(s) mantida(s)". Só números: nome e telefone nunca entram. */
const fraseAnonimizacao = ({ output }: Objects) => {
  const resultado = get(output, 'anonimizacao');
  if (get(resultado, 'jaAnonimizado') === true) return 'Cliente já estava anonimizado (nada mudou)';
  const vendas = get(resultado, 'comandasMantidas');
  return typeof vendas === 'number' ? `Cliente anonimizado; ${vendas} venda(s) mantida(s)` : 'Cliente anonimizado';
};

const ativo = (objects: Objects, objeto: string) => {
  const valor = get(objects.input, 'ativo');
  const nome = nomeDoObjeto(objects);
  const verbo = valor === false ? 'desativado' : valor === true ? 'ativado' : 'ativado/desativado';
  return `${objeto} ${verbo}${nome ? `: ${nome}` : ''}`;
};

/** Cardápios e catálogo de produtos: mesmas ações no PDV (/api/operacao) e no modo evento (/api). */
function catalogoSpecs(base: string): Record<string, ActionSpec> {
  return {
    [`GET ${base}/cardapios`]: { name: 'cardapio.listar' },
    [`GET ${base}/cardapios/catalogo`]: { name: 'cardapio.consultar_catalogo' },
    [`GET ${base}/cardapios/:id`]: { name: 'cardapio.consultar' },
    [`POST ${base}/cardapios`]: { name: 'cardapio.criar', entities: [out('cardapio', 'id')], describe: nomeado('Cardápio criado') },
    [`PUT ${base}/cardapios/:id`]: { name: 'cardapio.alterar', describe: nomeado('Cardápio alterado') },
    [`PATCH ${base}/cardapios/:id/ativo`]: { name: 'cardapio.ativar_desativar', describe: (o) => ativo(o, 'Cardápio') },
    [`DELETE ${base}/cardapios/:id`]: { name: 'cardapio.excluir', describe: fixo('Cardápio excluído') },

    [`GET ${base}/produtos/opcionais`]: { name: 'opcional.listar' },
    [`POST ${base}/produtos/opcionais`]: { name: 'opcional.criar', entities: [out('opcional', 'id')], describe: nomeado('Opcional criado') },
    [`PUT ${base}/produtos/opcionais/:id`]: { name: 'opcional.alterar', describe: nomeado('Opcional alterado') },
    [`DELETE ${base}/produtos/opcionais/:id`]: { name: 'opcional.excluir', describe: fixo('Opcional excluído') },
    [`GET ${base}/produtos/:id/opcionais`]: { name: 'produto.consultar_opcionais' },
    [`PUT ${base}/produtos/:id/opcionais`]: { name: 'produto.definir_opcionais', describe: fixo('Opcionais do produto alterados') },
  };
}

export const AREA_CATALOG: Record<string, ActionSpec> = {
  // Login e senha. A frase vem de auth-trail.ts (o handler sabe o que de fato aconteceu).
  'POST /api/auth/forgot-password': { frase: 'fato', name: 'senha.solicitar_redefinicao' },
  'POST /api/auth/reset-password': { frase: 'fato', name: 'senha.redefinir' },
  'GET /api/auth/me': { name: 'sessao.consultar' },

  // Contas pendentes (fiado): a frase vem da transação SALE_PAYMENT_RECORDED.
  'GET /api/operacao/contas-pendentes': { name: 'conta_pendente.listar' },
  'GET /api/operacao/contas-pendentes/resumo': { name: 'conta_pendente.consultar_resumo' },
  'POST /api/operacao/contas-pendentes/:id/pagamentos': { frase: 'fato',
    name: 'conta_pendente.receber',
    entities: [out('comanda', 'conta.comanda.id'), out('cliente', 'conta.cliente.id'), inp('ponto_venda', 'pontoVendaId')],
  },

  // Venda avulsa: comanda aberta e fechada no mesmo passo (frase de SALE_COMPLETED).
  'POST /api/operacao/vendas': { frase: 'fato',
    name: 'venda_avulsa.registrar',
    entities: [out('comanda', 'id'), out('pedido', 'pedidos[].id'), inp('ponto_venda', 'pontoVendaId'), inp('cliente', 'clienteId')],
  },
  'POST /api/vendas-avulsas': { frase: 'fato',
    name: 'venda_avulsa.registrar_evento',
    entities: [out('comanda', 'id'), inp('evento', 'eventoId'), inp('cliente', 'clienteId')],
  },

  // Agenda operacional (turnos/eventos recorrentes).
  'GET /api/operacao/agenda/ocorrencias': { name: 'agenda.listar_ocorrencias' },
  'GET /api/operacao/agenda/agendas/arquivadas': { name: 'agenda.listar_arquivadas' },
  'POST /api/operacao/agenda/agendas': { name: 'agenda.criar', entities: [out('agenda', 'id')], describe: nomeado('Agenda criada', 'agenda') },
  'PATCH /api/operacao/agenda/agendas/:agendaId': { name: 'agenda.alterar', describe: nomeado('Agenda alterada', 'agenda') },
  'POST /api/operacao/agenda/agendas/:id/salvar-e-ativar': { name: 'agenda.ativar', describe: nomeado('Agenda salva e ativada', 'agenda') },
  'POST /api/operacao/agenda/agendas/:id/interromper': { name: 'agenda.interromper', describe: nomeado('Agenda interrompida', 'agenda') },
  'POST /api/operacao/agenda/agendas/:id/retomar': { name: 'agenda.retomar', describe: nomeado('Agenda retomada', 'agenda') },
  'POST /api/operacao/agenda/agendas/:id/arquivar': { name: 'agenda.arquivar', describe: nomeado('Agenda arquivada', 'agenda') },
  'POST /api/operacao/agenda/agendas/:agendaId/gerar': { name: 'agenda.gerar_ocorrencias', describe: nomeado('Ocorrências geradas', 'agenda') },
  'POST /api/operacao/agenda/agendamentos': { name: 'agenda.agendar', entities: [out('agenda', 'agenda.id')], describe: nomeado('Agendamento criado', 'agenda') },
  'POST /api/operacao/agenda/ocorrencias': { name: 'agenda.criar_ocorrencia', entities: [out('agenda_ocorrencia', 'id')], describe: nomeado('Ocorrência criada', 'ocorrencia') },
  'POST /api/operacao/agenda/ocorrencias/:id/cancelar': { name: 'agenda.cancelar_ocorrencia', describe: nomeado('Ocorrência cancelada', 'ocorrencia') },
  'POST /api/operacao/agenda/ocorrencias/:id/restaurar': { name: 'agenda.restaurar_ocorrencia', describe: nomeado('Ocorrência restaurada', 'ocorrencia') },

  // Clientes (nome visível por decisão de produto).
  'GET /api/clientes': { name: 'cliente.listar' },
  'GET /api/clientes/:id': { name: 'cliente.consultar' },
  'GET /api/clientes/:id/historico': { name: 'cliente.consultar_historico' },
  'POST /api/clientes': { name: 'cliente.criar', entities: [out('cliente', 'id')], describe: nomeado('Cliente cadastrado') },
  'POST /api/clientes/find-or-create': { name: 'cliente.buscar_ou_criar', entities: [out('cliente', 'id'), out('cliente', 'cliente.id')], describe: nomeado('Cliente identificado', 'cliente') },
  'PATCH /api/clientes/:id': { name: 'cliente.alterar', describe: nomeado('Cliente alterado', 'cliente') },
  'POST /api/clientes/:id/unir': { name: 'cliente.unir', entities: [inp('cliente', 'fonteId')], describe: nomeado('Cadastro duplicado unido ao cliente', 'cliente') },
  'DELETE /api/clientes/:id': { name: 'cliente.excluir', describe: fixo('Cliente excluído') },
  // LGPD (TAP-227): a frase nunca leva o nome nem o telefone (nem o antigo, nem o novo).
  'POST /api/clientes/:id/anonimizar': { name: 'cliente.anonimizar', describe: fraseAnonimizacao },

  // Equipe.
  'GET /api/usuarios': { name: 'equipe.listar' },
  'POST /api/usuarios': { name: 'equipe.cadastrar', entities: [out('usuario', 'id')], describe: nomeado('Membro da equipe cadastrado') },
  'PATCH /api/usuarios/:id/permissoes-operacao': { name: 'equipe.alterar_permissoes', describe: nomeado('Permissões alteradas') },

  // Dashboard.
  'GET /api/operacao/dashboard': { name: 'dashboard.consultar' },
  'GET /api/operacao/dashboard/produtos': { name: 'dashboard.consultar_produtos' },
  'GET /api/cervejaria/dashboard': { name: 'dashboard.consultar_empresa' },

  // Configurações.
  'GET /api/operacao/contexto': { name: 'configuracao.consultar_contexto' },
  'PATCH /api/operacao/config': { name: 'configuracao.alterar_modulos', describe: fixo('Configuração da operação alterada') },
  'PATCH /api/operacao/capacidades': { name: 'configuracao.alterar_capacidades', describe: fixo('Capacidades da operação alteradas') },
  'GET /api/operacao/pontos-venda': { name: 'ponto_venda.listar' },
  'POST /api/operacao/pontos-venda': { name: 'ponto_venda.criar', entities: [out('ponto_venda', 'id')], describe: nomeado('Ponto de venda criado') },
  'GET /api/cervejaria/branding': { name: 'configuracao.consultar_marca' },
  'PATCH /api/cervejaria/branding': { name: 'configuracao.alterar_marca', describe: fixo('Marca (cores e textos) alterada') },
  'POST /api/cervejaria/branding/reextract': { name: 'configuracao.extrair_cores', describe: fixo('Cores extraídas de novo do logo') },
  'POST /api/cervejaria/branding/logo': { name: 'configuracao.enviar_logo', describe: fixo('Logo enviado') },
  'POST /api/cervejaria/branding/portal-background': { name: 'configuracao.enviar_fundo_portal', describe: fixo('Fundo do portal enviado') },
  'DELETE /api/cervejaria/branding/portal-background': { name: 'configuracao.remover_fundo_portal', describe: fixo('Fundo do portal removido') },
  'PATCH /api/cervejaria/chave-pix': { name: 'configuracao.alterar_chave_pix', describe: fixo('Chave PIX alterada') },
  // Preferências da tela de comandas (indicadores, coluna única, alarme). O handler registra o
  // fato com o valor anterior; o describe cobre o caso sem fato (só o valor novo, da entrada).
  'PATCH /api/cervejaria/operacao': {
    name: 'configuracao.alterar_modo_operacao',
    describe: ({ input }) => fraseOperacaoComandas(input && typeof input === 'object' ? input as Record<string, unknown> : {}),
  },
  'GET /api/cervejaria/configuracao-portal-categorias': { name: 'configuracao.consultar_categorias_portal' },
  'PUT /api/cervejaria/configuracao-portal-categorias': { name: 'configuracao.alterar_categorias_portal', describe: fixo('Categorias do portal alteradas') },
  'GET /api/cervejaria/configuracao-portal-alerta-balcao': { name: 'configuracao.consultar_alerta_balcao' },
  'PUT /api/cervejaria/configuracao-portal-alerta-balcao': { name: 'configuracao.alterar_alerta_balcao', describe: fixo('Alerta de balcão do portal alterado') },

  // Catálogo: cardápios, opcionais e produtos (PDV e modo evento).
  ...catalogoSpecs('/api/operacao'),
  ...catalogoSpecs('/api'),
  'PUT /api/operacao/produtos/categorias/:id': { name: 'produto.alterar_categoria', describe: nomeado('Categoria alterada') },
  'DELETE /api/operacao/produtos/categorias/:id': { name: 'produto.excluir_categoria', describe: fixo('Categoria excluída') },
  'PUT /api/operacao/produtos/categorias/ordem': { name: 'produto.ordenar_categorias', describe: fixo('Ordem das categorias alterada') },
  'GET /api/operacao/produtos/:id/combo': { name: 'produto.consultar_combo' },
  'PUT /api/operacao/produtos/:id/combo': { name: 'produto.definir_combo', describe: nomeado('Combo alterado') },
  'POST /api/operacao/produtos/:id/converter-combo': { name: 'produto.converter_combo', describe: nomeado('Produto convertido em combo') },
  'GET /api/produtos': { name: 'produto.listar' },
  'GET /api/produtos/:id': { name: 'produto.consultar' },
  'POST /api/produtos': { name: 'produto.criar', entities: [out('produto', 'id')], describe: nomeado('Produto cadastrado') },
  'PUT /api/produtos/:id': { name: 'produto.alterar', describe: nomeado('Produto alterado') },
  'PATCH /api/produtos/:id/ativo': { name: 'produto.ativar_desativar', describe: (o) => ativo(o, 'Produto') },
  'DELETE /api/produtos/:id': { name: 'produto.excluir', describe: fixo('Produto excluído') },
  'GET /api/produtos/categorias-comanda/ordem': { name: 'produto.consultar_ordem_categorias' },
  'PUT /api/produtos/categorias-comanda/ordem': { name: 'produto.ordenar_categorias', describe: fixo('Ordem das categorias alterada') },

  // Eventos (modo evento).
  'GET /api/eventos': { name: 'evento.listar' },
  'GET /api/eventos/ativos': { name: 'evento.listar_ativos' },
  'GET /api/eventos/ativo': { name: 'evento.consultar_ativo' },
  'GET /api/eventos/:id': { name: 'evento.consultar' },
  'GET /api/eventos/:id/dashboard': { name: 'evento.consultar_dashboard' },
  'GET /api/eventos/:id/resumo-executivo': { name: 'evento.consultar_resumo' },
  'GET /api/eventos/:id/transacoes': { name: 'evento.listar_transacoes' },
  'GET /api/eventos/:id/transacoes/csv': { name: 'evento.exportar_transacoes' },
  'GET /api/eventos/:id/taps': { name: 'evento.listar_taps' },
  'PUT /api/eventos/:id/taps/:tapId/chope': { name: 'evento.trocar_chope', describe: fixo('Chope do tap trocado') },
  'DELETE /api/eventos/:id/taps/:tapId/chope': { name: 'evento.remover_chope', describe: fixo('Chope do tap removido') },
  'PATCH /api/eventos/:id/taps/:tapId/ativo': { name: 'evento.ativar_tap', describe: (o) => ativo(o, 'Tap') },
  'GET /api/eventos/:id/cardapio': { name: 'evento.consultar_cardapio' },
  'PUT /api/eventos/:id/cardapio': { name: 'evento.alterar_cardapio', describe: fixo('Cardápio do evento alterado') },
  'POST /api/eventos': { name: 'evento.criar', entities: [out('evento', 'id')], describe: nomeado('Evento criado') },
  'PATCH /api/eventos/:id': { name: 'evento.alterar', describe: nomeado('Evento alterado') },
  'POST /api/eventos/:id/iniciar': { name: 'evento.iniciar', describe: nomeado('Evento iniciado') },
  'PATCH /api/eventos/:id/fechar': { name: 'evento.fechar', describe: nomeado('Evento encerrado') },
  'PATCH /api/eventos/:id/reabrir': { name: 'evento.reabrir', describe: nomeado('Evento reaberto') },
  'POST /api/eventos/:id/cancelar-agendamento': { name: 'evento.cancelar_agendamento', describe: nomeado('Agendamento do evento cancelado') },
  'POST /api/eventos/:id/reverter-para-agendado': { name: 'evento.reverter_para_agendado', describe: nomeado('Evento voltou para agendado') },
  'DELETE /api/eventos/:id': { name: 'evento.excluir', describe: fixo('Evento excluído') },

  // Portal do cliente (QR code no PDV): o cliente é o autor; a comanda liga ao caixa do balcão.
  'GET /api/public/cervejarias/:slug/info': { name: 'portal.consultar_empresa' },
  'GET /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/info': { name: 'portal.consultar_ponto_venda' },
  'GET /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cliente-por-telefone': { name: 'portal.identificar_cliente' },
  'GET /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cardapio': { name: 'portal.consultar_cardapio' },
  'GET /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/cardapio/categorias': { name: 'portal.consultar_categorias' },
  'GET /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda': { name: 'portal.consultar_comanda', entities: [out('comanda', 'id'), out('comanda', 'comanda.id')] },
  'POST /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comandas': {
    name: 'portal.abrir_comanda',
    entities: [out('comanda', 'comanda.id')],
    describe: ({ output }) => (get(output, 'reused') === true ? 'Cliente voltou à comanda já aberta pelo portal' : undefined),
  },
  'POST /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/pedidos': { frase: 'fato', name: 'portal.fazer_pedido', entities: [out('comanda', 'id')] },
  'POST /api/public/cervejarias/:slug/pontos-venda/:pontoVendaId/comanda/solicitar-pagamento': {
    name: 'portal.solicitar_pagamento',
    describe: ({ output }) => (get(output, 'pendente') === true ? 'Cliente pediu a conta pelo portal' : undefined),
  },
  // Portal do modo evento (trailers).
  'GET /api/public/cervejarias/:slug/trailers/:trailerId/info': { name: 'portal_evento.consultar_trailer' },
  'GET /api/public/cervejarias/:slug/trailers/:trailerId/cliente-por-telefone': { name: 'portal_evento.identificar_cliente' },
  'POST /api/public/cervejarias/:slug/trailers/:trailerId/sessao': { name: 'portal_evento.entrar', describe: fixo('Cliente entrou no portal do evento') },
  'POST /api/public/cliente/logout': { name: 'portal.sair', describe: fixo('Cliente saiu do portal') },
  'GET /api/public/cliente/comanda': { name: 'portal_evento.consultar_comanda' },
  'GET /api/public/cliente/cardapio': { name: 'portal_evento.consultar_cardapio' },
  'GET /api/public/cliente/pedidos': { name: 'portal_evento.listar_pedidos' },
  'POST /api/public/cliente/pedidos': { frase: 'fato', name: 'portal_evento.fazer_pedido', entities: [out('pedido_cliente', 'id')] },
  'POST /api/public/cliente/pedidos/:id/cancelar': {
    name: 'portal_evento.cancelar_pedido',
    labels: [{ key: 'app.cancelamento.tipo', value: 'cancelado_pelo_cliente' }],
    describe: fixo('Cliente cancelou o pedido pelo portal'),
  },
  'GET /api/public/dev/app-origin': { name: 'sistema.consultar_origem_app' },

  // Modo evento: comandas, pedidos do portal e pagamento (legado).
  'POST /api/comandas': { frase: 'fato', name: 'comanda_evento.abrir', entities: [out('comanda', 'id')] },
  'GET /api/comandas/evento/:eventoId': { name: 'comanda_evento.listar' },
  'GET /api/comandas/:id': { name: 'comanda_evento.consultar' },
  'POST /api/comandas/:id/itens': { frase: 'fato', name: 'comanda_evento.lancar_itens' },
  'POST /api/comandas/:id/itens/lancar': { frase: 'fato', name: 'comanda_evento.lancar_itens_lote' },
  'PATCH /api/comandas/:id/desconto': { frase: 'fato', name: 'comanda_evento.aplicar_desconto' },
  'POST /api/pagamentos/comandas/:id/fechar': { frase: 'fato', name: 'comanda_evento.fechar' },
  'POST /api/pagamentos/fechar-grupo': { frase: 'fato', name: 'comanda_evento.fechar_grupo' },
  'GET /api/pedidos/eventos/:eventoId/pedidos': { name: 'pedido_portal.listar' },
  'POST /api/pedidos/:id/confirmar': { name: 'pedido_portal.confirmar', entities: [out('comanda', 'comandaId')], describe: fixo('Pedido do portal confirmado pela equipe') },

  // Torneiras e trailers.
  'GET /api/taps': { name: 'tap.listar' },
  'POST /api/taps': { name: 'tap.criar', entities: [out('tap', 'id')], describe: fraseTorneira('cadastrada') },
  'PUT /api/taps/:id': { name: 'tap.alterar', describe: fraseTorneira('alterada') },
  'DELETE /api/taps/:id': { name: 'tap.excluir', describe: fixo('Torneira excluída') },
  'PATCH /api/taps/:id/ativo': { name: 'tap.ativar_desativar', describe: (o) => ativo(o, 'Torneira') },
  'GET /api/operacao/caixa/taps': { name: 'caixa.listar_taps' },
  'GET /api/trailers': { name: 'trailer.listar' },
  'GET /api/trailers/operacional': { name: 'trailer.listar_operacao' },
  'POST /api/trailers': { name: 'trailer.criar', entities: [out('trailer', 'id')], describe: nomeado('Trailer cadastrado') },
  'PUT /api/trailers/:id': { name: 'trailer.alterar', describe: nomeado('Trailer alterado') },
  'DELETE /api/trailers/:id': { name: 'trailer.excluir', describe: fixo('Trailer excluído') },
  'PATCH /api/trailers/:id/ativo': { name: 'trailer.ativar_desativar', describe: (o) => ativo(o, 'Trailer') },

  // Relatórios, rankings e consultas de apoio.
  'GET /api/relatorios/evento/:eventoId': { name: 'relatorio.consultar_evento' },
  'GET /api/relatorios/evento/:eventoId/csv': { name: 'relatorio.exportar_evento' },
  'GET /api/ranking/pdv/:pontoVendaId': { name: 'ranking.consultar_pdv' },
  'GET /api/ranking/pdv/:pontoVendaId/periodo': { name: 'ranking.consultar_pdv_periodo' },
  'GET /api/ranking/pdv/:pontoVendaId/ocorrencias': { name: 'ranking.consultar_pdv_ocorrencias' },
  'GET /api/ranking/pdv/:pontoVendaId/agendas/:agendaId': { name: 'ranking.consultar_pdv_agenda' },
  'GET /api/ranking/evento/:eventoId': { name: 'ranking.consultar_evento' },
  'GET /api/ranking/evento/:eventoId/periodo': { name: 'ranking.consultar_evento_periodo' },
  'GET /api/ranking/serie/:serieId': { name: 'ranking.consultar_serie' },
  'GET /api/operacao/dashboard/produtos/:produtoId': { name: 'dashboard.consultar_produto' },
  'GET /api/operacao/caixa/sessoes/:sessaoId/recebimentos-anteriores': { name: 'caixa.consultar_recebimentos_anteriores' },
  'GET /api/operacao/write-freeze-status': { name: 'sistema.consultar_bloqueio_escrita' },
  'GET /api/onboarding/readiness': { name: 'onboarding.consultar_pendencias' },
  'GET /api/push/vapid-public-key': { name: 'notificacao.consultar_chave' },
  'POST /api/push/subscribe': { name: 'notificacao.ativar', describe: fixo('Notificações ativadas neste aparelho') },
  'DELETE /api/push/subscribe': { name: 'notificacao.desativar', describe: fixo('Notificações desativadas neste aparelho') },

  // Administração da plataforma (equipe Quiver).
  'GET /api/admin/cervejarias': { name: 'admin.listar_empresas' },
  'POST /api/admin/cervejarias': { name: 'admin.criar_empresa', describe: nomeado('Empresa criada') },
  'POST /api/admin/cervejarias/provision': { name: 'admin.provisionar_empresa', describe: nomeado('Empresa provisionada', 'cervejaria') },
  'GET /api/admin/cervejarias/:id': { name: 'admin.consultar_empresa' },
  'PATCH /api/admin/cervejarias/:id': { name: 'admin.alterar_empresa', describe: nomeado('Empresa alterada') },
  'GET /api/admin/cervejarias/:id/configuracao-operacional': { name: 'admin.consultar_configuracao_empresa' },
  'PATCH /api/admin/cervejarias/:id/configuracao-operacional': { name: 'admin.alterar_configuracao_empresa', describe: fixo('Configuração da operação da empresa alterada pelo admin') },
  'POST /api/admin/cervejarias/:id/branding/reextract': { name: 'admin.extrair_cores_empresa', describe: fixo('Cores da empresa extraídas de novo pelo admin') },
  'PATCH /api/admin/cervejarias/:id/ativo': { name: 'admin.ativar_desativar_empresa', describe: (o) => ativo(o, 'Empresa') },
  'GET /api/admin/metricas/meses': { name: 'admin.consultar_metricas' },
  'GET /api/admin/settings': { name: 'admin.consultar_configuracoes' },
  'PATCH /api/admin/settings': { name: 'admin.alterar_configuracoes', describe: fixo('Configurações da plataforma alteradas') },
  'POST /api/admin/settings/smtp/test': { name: 'admin.testar_email', describe: fixo('Teste de envio de e-mail') },
  'GET /api/admin/settings/backups': { name: 'admin.listar_backups' },
  'POST /api/admin/settings/backups/run': { name: 'admin.gerar_backup', describe: fixo('Backup iniciado') },
  'GET /api/admin/settings/backups/:filename': { name: 'admin.baixar_backup' },

  // Caixa e contas pendentes do evento (frases das transações do caixa do evento).
  'GET /api/eventos/:eventoId/caixa': { name: 'evento_caixa.consultar' },
  'POST /api/eventos/:eventoId/caixa/abrir': { frase: 'fato', name: 'evento_caixa.abrir' },
  'POST /api/eventos/:eventoId/caixa/movimentos': { frase: 'fato', name: 'evento_caixa.registrar_movimento' },
  'POST /api/eventos/:eventoId/caixa/fechar': { frase: 'fato', name: 'evento_caixa.fechar' },
  'GET /api/eventos/:eventoId/contas-pendentes': { name: 'evento_conta_pendente.listar' },
  'POST /api/eventos/:eventoId/contas-pendentes/:contaId/pagamentos': { frase: 'fato',
    name: 'evento_conta_pendente.receber',
    entities: [out('comanda', 'conta.comanda.id'), out('cliente', 'conta.cliente.id')],
  },
};
