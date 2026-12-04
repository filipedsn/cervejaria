/** Nome de negócio da tela a partir da rota da API (inventário TAP-209). */

const RULES: Array<{ match: RegExp; screen: string }> = [
  { match: /^POST \/api\/auth\/login$/i, screen: 'Login' },
  { match: /\/api\/cervejaria\/configuracao-operacional$/i, screen: 'Configurações da operação' },
  { match: /^POST \/api\/auth\/forgot-password$/i, screen: 'Esqueci a senha' },
  { match: /^POST \/api\/auth\/reset-password$/i, screen: 'Nova senha' },
  { match: /\/api\/operacao\/comandas\/[^/]+\/pedidos$/i, screen: 'Adicionar itens' },
  { match: /\/api\/operacao\/comandas\/[^/]+\/itens/i, screen: 'Comanda' },
  { match: /\/api\/operacao\/comandas\/[^/]+\/pagamentos$/i, screen: 'Pagamento' },
  { match: /\/api\/operacao\/comandas\/[^/]+\/solicitacao-pagamento$/i, screen: 'Pagamento' },
  { match: /\/api\/operacao\/comandas\/fechar-grupo$/i, screen: 'Pagamento' },
  { match: /\/api\/operacao\/vendas$/i, screen: 'Venda avulsa' },
  // GET da lista = tela Comandas (filtro); POST = abrir comanda.
  { match: /^GET \/api\/operacao\/comandas$/i, screen: 'Comandas' },
  { match: /\/api\/operacao\/comandas$/i, screen: 'Nova comanda' },
  { match: /\/api\/operacao\/comandas\//i, screen: 'Comanda' },
  { match: /\/api\/operacao\/estoque/i, screen: 'Estoque' },
  { match: /\/api\/operacao\/caixa/i, screen: 'Caixa' },
  { match: /\/api\/operacao\/cozinha/i, screen: 'Cozinha' },
  { match: /\/api\/operacao\/bar/i, screen: 'Bar' },
  { match: /\/api\/operacao\/produtos/i, screen: 'Cardápio' },
  { match: /\/api\/operacao\/cardapios/i, screen: 'Cardápio' },
  { match: /\/api\/operacao\/dashboard/i, screen: 'Quadro do turno' },
  { match: /\/api\/operacao\/pontos-venda/i, screen: 'Pontos de venda' },
  { match: /\/api\/operacao\/(config|capacidades)$/i, screen: 'Configurações da operação' },
  { match: /\/api\/operacao\/(contexto|write-freeze-status)$/i, screen: 'Início' },
  { match: /\/api\/operacao\/contas-pendentes/i, screen: 'Contas pendentes' },
  { match: /\/api\/operacao\/agenda/i, screen: 'Agenda' },
  { match: /\/api\/operacao\/configuracoes/i, screen: 'Configurações' },
  { match: /\/api\/public\/.*\/comanda\/pedidos/i, screen: 'Cardápio do portal' },
  { match: /\/api\/public\/.*\/comanda\/solicitar-pagamento/i, screen: 'Pedir a conta' },
  { match: /\/api\/public\/.*\/comandas/i, screen: 'Portal PDV' },
  { match: /\/api\/public\/cervejarias\/[^/]+\/pontos-venda\//i, screen: 'Portal PDV' },
  { match: /\/api\/public\/cervejarias\/[^/]+\/trailers\//i, screen: 'Portal do evento' },
  { match: /\/api\/public\/cervejarias\/[^/]+\/info$/i, screen: 'Portal PDV' },
  { match: /\/api\/public\/cliente\//i, screen: 'Portal do evento' },
  { match: /\/api\/public\/dev\//i, screen: 'Técnico (ambiente de desenvolvimento)' },
  { match: /\/api\/comandas/i, screen: 'Comanda do evento' },
  { match: /\/api\/pagamentos/i, screen: 'Pagamento do evento' },
  { match: /\/api\/eventos\/[^/]+\/caixa/i, screen: 'Caixa do evento' },
  { match: /\/api\/eventos/i, screen: 'Eventos' },
  { match: /\/api\/clientes/i, screen: 'Clientes' },
  { match: /\/api\/admin/i, screen: 'Admin' },
  // Cadastros e configurações do dono (menu Cardápio, Configurações, Equipe…).
  { match: /\/api\/produtos/i, screen: 'Cardápio' },
  { match: /\/api\/cardapios/i, screen: 'Cardápio' },
  { match: /\/api\/taps/i, screen: 'Torneiras' },
  { match: /\/api\/trailers\/operacional$/i, screen: 'Selecionar trailer' },
  { match: /\/api\/trailers/i, screen: 'Trailers' },
  { match: /\/api\/usuarios/i, screen: 'Equipe' },
  { match: /\/api\/cervejaria\/branding/i, screen: 'Aparência' },
  { match: /\/api\/cervejaria\/configuracao-portal/i, screen: 'Configurações do portal' },
  { match: /\/api\/cervejaria\/chave-pix$/i, screen: 'Configurações' },
  { match: /\/api\/cervejaria\/operacao$/i, screen: 'Configurações da operação' },
  { match: /\/api\/cervejaria\/dashboard$/i, screen: 'Quadro' },
  { match: /\/api\/ranking/i, screen: 'Ranking' },
  { match: /\/api\/relatorios/i, screen: 'Relatórios' },
  { match: /\/api\/push\//i, screen: 'Notificações' },
  { match: /\/api\/pedidos/i, screen: 'Pedidos do portal' },
  { match: /\/api\/vendas-avulsas$/i, screen: 'Venda avulsa' },
  { match: /\/api\/onboarding/i, screen: 'Início' },
  { match: /^GET \/api\/auth\/me$/i, screen: 'Início' },
  { match: /^POST \/api\/auth\/logout$/i, screen: 'Sair' },
];

export function screenForHttp(method: string | undefined, route: string | undefined): string | undefined {
  if (!route) return undefined;
  const key = `${(method ?? '').toUpperCase()} ${route}`.trim();
  for (const rule of RULES) {
    if (rule.match.test(key) || rule.match.test(route)) return rule.screen;
  }
  return undefined;
}
