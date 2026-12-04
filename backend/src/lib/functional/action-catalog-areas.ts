import type { ActionSpec } from './action-catalog.js';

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
  'POST /api/auth/forgot-password': { name: 'senha.solicitar_redefinicao' },
  'POST /api/auth/reset-password': { name: 'senha.redefinir' },
  'GET /api/auth/me': { name: 'sessao.consultar' },

  // Contas pendentes (fiado): a frase vem da transação SALE_PAYMENT_RECORDED.
  'GET /api/operacao/contas-pendentes': { name: 'conta_pendente.listar' },
  'GET /api/operacao/contas-pendentes/resumo': { name: 'conta_pendente.consultar_resumo' },
  'POST /api/operacao/contas-pendentes/:id/pagamentos': {
    name: 'conta_pendente.receber',
    entities: [out('comanda', 'conta.comanda.id'), out('cliente', 'conta.cliente.id'), inp('ponto_venda', 'pontoVendaId')],
  },

  // Venda avulsa: comanda aberta e fechada no mesmo passo (frase de SALE_COMPLETED).
  'POST /api/operacao/vendas': {
    name: 'venda_avulsa.registrar',
    entities: [out('comanda', 'id'), out('pedido', 'pedidos[].id'), inp('ponto_venda', 'pontoVendaId'), inp('cliente', 'clienteId')],
  },
  'POST /api/vendas-avulsas': {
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
  'PATCH /api/cervejaria/operacao': { name: 'configuracao.alterar_modo_operacao', describe: fixo('Modo de operação alterado') },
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

  // Caixa e contas pendentes do evento (frases das transações do caixa do evento).
  'GET /api/eventos/:eventoId/caixa': { name: 'evento_caixa.consultar' },
  'POST /api/eventos/:eventoId/caixa/abrir': { name: 'evento_caixa.abrir' },
  'POST /api/eventos/:eventoId/caixa/movimentos': { name: 'evento_caixa.registrar_movimento' },
  'POST /api/eventos/:eventoId/caixa/fechar': { name: 'evento_caixa.fechar' },
  'GET /api/eventos/:eventoId/contas-pendentes': { name: 'evento_conta_pendente.listar' },
  'POST /api/eventos/:eventoId/contas-pendentes/:contaId/pagamentos': {
    name: 'evento_conta_pendente.receber',
    entities: [out('comanda', 'conta.comanda.id'), out('cliente', 'conta.cliente.id')],
  },
};
