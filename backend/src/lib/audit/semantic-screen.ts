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
  { match: /\/api\/operacao\/comandas\/venda-avulsa$/i, screen: 'Venda avulsa' },
  // GET da lista = tela Comandas (filtro); POST = abrir comanda.
  { match: /^GET \/api\/operacao\/comandas$/i, screen: 'Comandas' },
  { match: /\/api\/operacao\/comandas$/i, screen: 'Nova comanda' },
  { match: /\/api\/operacao\/comandas\//i, screen: 'Comanda' },
  { match: /\/api\/operacao\/estoque/i, screen: 'Estoque' },
  { match: /\/api\/operacao\/caixa/i, screen: 'Caixa' },
  { match: /\/api\/operacao\/cozinha/i, screen: 'Cozinha' },
  { match: /\/api\/operacao\/bar/i, screen: 'Bar' },
  { match: /\/api\/operacao\/produtos/i, screen: 'Cardápio' },
  { match: /\/api\/operacao\/contas-pendentes/i, screen: 'Contas pendentes' },
  { match: /\/api\/operacao\/agenda/i, screen: 'Agenda' },
  { match: /\/api\/operacao\/configuracoes/i, screen: 'Configurações' },
  { match: /\/api\/public\/.*\/comanda\/pedidos/i, screen: 'Cardápio do portal' },
  { match: /\/api\/public\/.*\/comanda\/solicitar-pagamento/i, screen: 'Pedir a conta' },
  { match: /\/api\/public\/.*\/comandas/i, screen: 'Portal PDV' },
  { match: /\/api\/comandas/i, screen: 'Comanda do evento' },
  { match: /\/api\/pagamentos/i, screen: 'Pagamento do evento' },
  { match: /\/api\/eventos\/[^/]+\/caixa/i, screen: 'Caixa do evento' },
  { match: /\/api\/eventos/i, screen: 'Eventos' },
  { match: /\/api\/clientes/i, screen: 'Clientes' },
  { match: /\/api\/admin/i, screen: 'Admin' },
];

export function screenForHttp(method: string | undefined, route: string | undefined): string | undefined {
  if (!route) return undefined;
  const key = `${(method ?? '').toUpperCase()} ${route}`.trim();
  for (const rule of RULES) {
    if (rule.match.test(key) || rule.match.test(route)) return rule.screen;
  }
  return undefined;
}
