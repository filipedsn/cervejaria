export type ManualArticle = {
  slug: string;
  title: string;
  group: string;
  summary: string;
};

export const MANUAL_ARTICLES: ManualArticle[] = [
  { slug: 'inicio', title: 'O que é o Quiver Tap', group: 'Começar', summary: 'Como o dia funciona e onde fica cada coisa.' },
  { slug: 'primeiro-dia', title: 'Primeiro dia, passo a passo', group: 'Começar', summary: 'Da configuração até o primeiro turno de teste.' },
  { slug: 'acesso', title: 'Entrar, instalar e sua conta', group: 'Começar', summary: 'Senha, ícone no celular, alertas e tema.' },
  { slug: 'configuracao', title: 'Configuração do PDV', group: 'Preparar a casa', summary: 'Recursos, mesas, regras de cobrança, Pix e avisos.' },
  { slug: 'equipe', title: 'Equipe e permissões', group: 'Preparar a casa', summary: 'Cadastrar gente e escolher o que cada um pode fazer.' },
  { slug: 'catalogo', title: 'Produtos, opcionais e combos', group: 'Preparar a casa', summary: 'Cadastrar o que você vende e para onde vai o preparo.' },
  { slug: 'cardapios', title: 'Cardápios e categorias', group: 'Preparar a casa', summary: 'O que se vende em cada turno, preços e ordem.' },
  { slug: 'torneiras', title: 'Chope e torneiras', group: 'Preparar a casa', summary: 'Cadastrar, montar no turno, vender e ver o ranking.' },
  { slug: 'aparencia', title: 'Aparência e marca', group: 'Preparar a casa', summary: 'Logo, fundo do portal e tema claro ou escuro.' },
  { slug: 'caixa', title: 'Caixa e turno', group: 'Atender', summary: 'Abrir, acompanhar, sangria, conferir e fechar.' },
  { slug: 'comandas', title: 'Comandas e vendas', group: 'Atender', summary: 'Abrir comanda, lançar, acompanhar e tirar itens.' },
  { slug: 'cobranca', title: 'Cobrar e receber', group: 'Atender', summary: 'Dividir, pagar itens, juntar comandas e descontos.' },
  { slug: 'venda-avulsa', title: 'Venda avulsa', group: 'Atender', summary: 'Pediu, pagou, levou.' },
  { slug: 'contas-pendentes', title: 'Contas pendentes', group: 'Atender', summary: 'Fiado: receber, em partes ou não, e cobrar.' },
  { slug: 'cozinha', title: 'Cozinha, bar e TV', group: 'Atender', summary: 'Fila de preparo, avisos, cancelamento e tela grande.' },
  { slug: 'estoque', title: 'Estoque', group: 'Cuidar do negócio', summary: 'Repor, dar saída, ajustar e receber avisos.' },
  { slug: 'portal', title: 'Portal do cliente', group: 'Cuidar do negócio', summary: 'O cliente pede pelo celular com o QR Code.' },
  { slug: 'clientes', title: 'Cadastro de clientes', group: 'Cuidar do negócio', summary: 'Histórico, cadastros repetidos e dados pessoais.' },
  { slug: 'agenda', title: 'Agenda', group: 'Cuidar do negócio', summary: 'Datas em que você vai abrir e repetição semanal.' },
  { slug: 'quadro', title: 'Quadro e resumo do turno', group: 'Cuidar do negócio', summary: 'Resultado do mês, produtos e conferência.' },
  { slug: 'problemas', title: 'Problemas comuns', group: 'Ajuda', summary: 'O que fazer quando algo não sai como esperado.' },
];

export const MANUAL_DEFAULT_SLUG = MANUAL_ARTICLES[0].slug;

export function isManualSlug(value: string | null | undefined): value is string {
  return Boolean(value && MANUAL_ARTICLES.some((article) => article.slug === value));
}
