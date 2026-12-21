import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, assetUrl, formatCurrency } from '../lib/api';
import { createCorrelationId } from '../lib/correlation-id';
import { avisoEmbalagem, estacaoQueEmbala, type EstacaoPreparo } from '../lib/estacao';
import { formatPhone } from '../lib/phone';
import { acompanhamentoComanda, isComandaEncerrada, isSessaoPortalRecusada } from '../lib/portal-comanda';
import { formatPersonNameInput } from '../lib/person-name';
import { Loading } from '../components/Loading';
import { PortalBackground } from '../components/PortalBackground';
import { Modal } from '../components/Modal';
import { IconBeerTap, IconCadeado, IconChefHat, IconClipboard, IconPackage, IconPlus, IconQr, IconRelogio } from '../components/NavIcons';
import {
  CATEGORIAS_PRODUTO_OPERACAO,
  normalizeCategoriaProduto,
  rotuloStatusItemPedido,
  rotuloStatusPedidoResumo,
  type PedidoOperacao,
  type StatusPedido,
} from '../lib/operacao';

type Info = {
  cervejaria: { nome: string; logoUrl?: string | null; portalBackgroundUrl?: string | null };
  pontoVenda: { nome: string };
  disponivel: boolean;
};

type PdvProduct = {
  id: string;
  nome: string;
  descricao?: string | null;
  tipo: string;
  categoria?: string | null;
  precoEfetivo?: number;
  volumeMl?: number;
  gruposOpcionais?: Array<{ id: string; nome: string; opcoes: Array<{ id: string; nome: string; precoAdicional: number }> }>;
  exigePreparo?: boolean;
  estacaoPreparo?: EstacaoPreparo | null;
  combo?: unknown;
};

type PdvChope = {
  tapId: string;
  tapNumero: number;
  tapNome?: string | null;
  produto: { id: string; nome: string; precos: Array<{ volumeMl: number; preco: number }> };
};

type PdvCardapio = {
  produtos: PdvProduct[];
  chopes?: PdvChope[];
  /** Estações ligadas na empresa: dizem quem embala o item para viagem. */
  estacoesPreparo?: { cozinha: boolean; bar: boolean };
  ordemCategorias?: string[];
};

type PdvCardapioResponse = PdvCardapio | PdvProduct[];

type PdvComandaItem = {
  nome: string;
  volumeMl?: number;
  quantidade: number;
  subtotal: number;
  exigePreparo?: boolean;
  balcaoAtendidoEm?: string | null;
  cancelamentoPendenteEm?: string | null;
  canceladoEm?: string | null;
};

type PdvComandaPedido = {
  id: string;
  numero: number;
  status: StatusPedido | string;
  itens: PdvComandaItem[];
};

type PdvComanda = {
  id: string;
  numero: number | null;
  cliente: { nome: string; telefone: string | null } | null;
  subtotal: number;
  total: number;
  desconto: number;
  /** Só o que ainda está em preparo e não entrou na conta. */
  valorEmAberto: number;
  /** O que falta pagar do que já foi consumido. */
  falta?: number;
  solicitacaoPagamentoEm?: string | null;
  pedidos: PdvComandaPedido[];
};

function asPedidoOperacao(pedido: PdvComandaPedido): PedidoOperacao {
  return {
    id: pedido.id,
    numero: pedido.numero,
    status: pedido.status as StatusPedido,
    observacao: null,
    createdAt: '',
    itens: pedido.itens.map((item, index) => ({
      id: `${pedido.id}-${index}`,
      produtoId: '',
      nome: item.nome,
      precoUnit: 0,
      quantidade: item.quantidade,
      volumeMl: 0,
      subtotal: item.subtotal,
      exigePreparo: Boolean(item.exigePreparo),
      balcaoAtendidoEm: item.balcaoAtendidoEm ?? null,
      cancelamentoPendenteEm: item.cancelamentoPendenteEm ?? null,
      canceladoEm: item.canceladoEm ?? null,
    })),
  };
}

function rotuloStatusPortal(pedido: PdvComandaPedido): string {
  return rotuloStatusPedidoResumo(asPedidoOperacao(pedido));
}

function rotuloStatusItemPortal(pedido: PdvComandaPedido, item: PdvComandaItem): string {
  return rotuloStatusItemPedido(asPedidoOperacao(pedido), {
    exigePreparo: Boolean(item.exigePreparo),
    balcaoAtendidoEm: item.balcaoAtendidoEm ?? null,
    cancelamentoPendenteEm: item.cancelamentoPendenteEm ?? null,
    canceladoEm: item.canceladoEm ?? null,
  });
}

type PdvCartItem = {
  chave: string;
  produtoId: string;
  tapId?: string;
  volumeMl?: number;
  nome: string;
  quantidade: number;
  preco: number;
  paraViagem: boolean;
  observacao?: string;
  opcionais: Array<{ opcionalId: string; quantidade: number; nome: string; precoAdicional: number }>;
};

/** Chope comes once per volume with the same product id. */
const chaveProduto = (product: PdvProduct) => `${product.id}:${product.volumeMl ?? 0}`;
const nomeProduto = (product: { nome: string; volumeMl?: number }) => ((product.volumeMl ?? 0) > 1 ? `${product.nome} ${product.volumeMl} ml` : product.nome);

/** A cor do status só reforça: o texto continua dizendo tudo. */
const CLASSE_DO_STATUS: Record<string, string> = {
  Entregue: 'portal-pdv-situacao--pronto',
  Pronto: 'portal-pdv-situacao--pronto',
  'Na fila': 'portal-pdv-situacao--espera',
  Solicitado: 'portal-pdv-situacao--espera',
};

/** "a partir de": o menor preço entre os volumes à venda. */
const menorPreco = (chope: PdvChope) => {
  const precos = chope.produto.precos.map((opcao) => opcao.preco).filter((preco) => preco > 0);
  return precos.length ? Math.min(...precos) : null;
};

function UserIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="portal-login-field-icon" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c.7-4 3.4-6 7.5-6s6.8 2 7.5 6" /></svg>;
}

function PhoneIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="portal-login-field-icon" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16.5v2.7a1.8 1.8 0 0 1-2 1.8A17.8 17.8 0 0 1 3 5a1.8 1.8 0 0 1 1.8-2h2.7a1.8 1.8 0 0 1 1.8 1.5l.6 2.7a1.8 1.8 0 0 1-.5 1.7L8.3 10a14.4 14.4 0 0 0 5.7 5.7l1.1-1.1a1.8 1.8 0 0 1 1.7-.5l2.7.6a1.8 1.8 0 0 1 1.5 1.8Z" /></svg>;
}

function IconeCerto() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}

/** Aviso no lugar da comanda (fechado, sessão recusada, QR inválido): ícone num círculo e o que fazer. */
function AvisoDoPortal({ icone, role, children }: { icone: ReactNode; role?: 'status' | 'alert'; children: ReactNode }) {
  return (
    <div className="portal-login-card portal-aviso" role={role}>
      <span className="portal-aviso-icone">{icone}</span>
      {children}
    </div>
  );
}

function isPortalCaixaFechadoError(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  if (error.body?.code === 'PORTAL_CAIXA_FECHADO') return true;
  return /não estamos aberto|abra o caixa|caixa não habilitado/i.test(error.message);
}

function PortalFechadoCard({ nomeEstabelecimento }: { nomeEstabelecimento: string }) {
  return (
    <AvisoDoPortal icone={<IconRelogio className="h-8 w-8" />} role="status">
      <h1>No momento não estamos aberto</h1>
      <p>O atendimento neste caixa está encerrado agora.</p>
      <p>Volte mais tarde ou fale com a equipe de {nomeEstabelecimento}.</p>
    </AvisoDoPortal>
  );
}

function PortalSessaoRecusadaCard({ comandaEncerrada, itensNaoEnviados, nomeEstabelecimento, onIdentificar }: {
  comandaEncerrada: boolean;
  itensNaoEnviados: boolean;
  nomeEstabelecimento: string;
  onIdentificar: () => void;
}) {
  return (
    <AvisoDoPortal icone={comandaEncerrada ? <IconClipboard className="h-8 w-8" /> : <IconCadeado className="h-8 w-8" />} role="alert">
      <h1>{comandaEncerrada ? 'Sua comanda foi encerrada' : 'Sua sessão expirou'}</h1>
      <p>
        {comandaEncerrada
          ? 'Para pedir de novo, identifique-se e abra outra comanda.'
          : 'Identifique-se para voltar à sua comanda.'}
      </p>
      {itensNaoEnviados && <p>Os itens que você ainda não tinha enviado não foram pedidos.</p>}
      <p>Dúvidas sobre a conta? Fale com a equipe de {nomeEstabelecimento}.</p>
      <button type="button" className="portal-login-submit" onClick={onIdentificar}>
        Identificar-se novamente
      </button>
    </AvisoDoPortal>
  );
}

export function PortalPdvPage() {
  const { slug, pontoVendaId } = useParams<{ slug: string; pontoVendaId: string }>();
  const queryClient = useQueryClient();
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  // TAP-212: a consulta só diz se o telefone já tem cadastro. Cliente conhecido não digita nome.
  const [clienteConhecido, setClienteConhecido] = useState(false);
  const [result, setResult] = useState<{ numero: number | null; reused: boolean; comanda: PdvComanda } | null>(null);
  const [menuTab, setMenuTab] = useState<'pedidos' | 'resumo'>('pedidos');
  const [catalogTab, setCatalogTab] = useState<string>('');
  const [tapSelecionadaId, setTapSelecionadaId] = useState('');
  const [volumeChopeMl, setVolumeChopeMl] = useState<number | undefined>(undefined);
  const [quantidadeChope, setQuantidadeChope] = useState(1);
  const [cart, setCart] = useState<PdvCartItem[]>([]);
  const [produtoSelecionado, setProdutoSelecionado] = useState<PdvProduct | null>(null);
  const [quantidadeItem, setQuantidadeItem] = useState(1);
  const [paraViagem, setParaViagem] = useState(false);
  const [observacao, setObservacao] = useState('');
  const [opcionais, setOpcionais] = useState<Record<string, number>>({});
  const [forceClosed, setForceClosed] = useState(false);
  const pedidoKey = useRef<string | null>(null);
  const lastLookupPhone = useRef('');

  const info = useQuery({
    queryKey: ['portal-pdv-info', slug, pontoVendaId],
    queryFn: () => api.get<Info>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/info`),
    enabled: Boolean(slug && pontoVendaId),
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.data?.disponivel ? false : 15_000),
  });

  // O cookie mantém a sessão do cliente mesmo se o navegador suspender ou
  // recriar a página ao minimizar o portal. O estado React, sozinho, não é
  // suficiente nesse cenário.
  const sessaoComanda = useQuery({
    queryKey: ['portal-pdv-sessao', slug, pontoVendaId],
    queryFn: () => api.get<PdvComanda>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/comanda`),
    enabled: Boolean(info.data?.disponivel && slug && pontoVendaId),
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (result || !sessaoComanda.data) return;
    setNome(sessaoComanda.data.cliente?.nome ?? '');
    setTelefone(formatPhone(sessaoComanda.data.cliente?.telefone ?? ''));
    setResult({ numero: sessaoComanda.data.numero, reused: true, comanda: sessaoComanda.data });
  }, [result, sessaoComanda.data]);

  const abrir = useMutation({
    mutationFn: () =>
      api.post<{
        comanda: PdvComanda;
        reused: boolean;
        pontoVenda: { nome: string };
      }>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/comandas`, clienteConhecido ? { telefone } : { nome, telefone }),
    onSuccess: (data) => setResult({ numero: data.comanda.numero, reused: data.reused, comanda: data.comanda }),
    onError: (error) => {
      if (error instanceof ApiError && error.body?.code === 'PORTAL_NOME_OBRIGATORIO') setClienteConhecido(false);
      if (isPortalCaixaFechadoError(error)) {
        setForceClosed(true);
        void info.refetch();
      }
    },
  });

  const caixaFechado = forceClosed || info.data?.disponivel === false;

  const comandaQuery = useQuery({
    ...acompanhamentoComanda,
    queryKey: ['portal-pdv-comanda', result?.comanda.id],
    queryFn: () => api.get<PdvComanda>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/comanda`),
    enabled: (query) => Boolean(result) && acompanhamentoComanda.enabled(query),
  });
  const recusaSessao = isSessaoPortalRecusada(comandaQuery.error) ? comandaQuery.error : null;

  const cardapio = useQuery({
    queryKey: ['portal-pdv-cardapio', result?.comanda.id],
    queryFn: () => api.get<PdvCardapioResponse>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/cardapio`),
    enabled: Boolean(result) && !recusaSessao,
  });

  const categoriasCardapio = useQuery({
    queryKey: ['portal-pdv-cardapio-categorias', result?.comanda.id],
    queryFn: () => api.get<{ ordemCategorias: string[]; catalogoCanonico?: boolean }>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/cardapio/categorias`),
    enabled: Boolean(result) && !recusaSessao,
    retry: false,
  });

  // Ação recusada por 401: confere a comanda já, em vez de esperar a próxima consulta.
  const conferirSessao = (error: Error) => {
    if (isSessaoPortalRecusada(error)) void comandaQuery.refetch();
  };

  const enviarPedido = useMutation({
    mutationFn: (itens: PdvCartItem[]) => api.post<PdvComanda>(
      `/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/comanda/pedidos`,
      {
        // createCorrelationId funciona em HTTP por IP LAN; crypto.randomUUID não.
        idempotencyKey: pedidoKey.current ?? (pedidoKey.current = createCorrelationId()),
        itens: itens.map((item) => ({
          produtoId: item.produtoId,
          quantidade: item.quantidade,
          ...(item.volumeMl ? { volumeMl: item.volumeMl } : {}),
          ...(item.tapId ? { tapId: item.tapId } : {}),
          paraViagem: item.paraViagem,
          observacao: item.observacao,
          opcionais: item.opcionais.map(({ opcionalId, quantidade }) => ({ opcionalId, quantidade })),
        })),
      },
    ),
    onSuccess: (data) => {
      setCart([]);
      pedidoKey.current = null;
      setResult((prev) => prev ? { ...prev, comanda: data } : prev);
      void comandaQuery.refetch();
    },
    onError: conferirSessao,
  });

  const solicitarPagamento = useMutation({
    mutationFn: () => api.post<{ pendente: boolean }>(`/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/comanda/solicitar-pagamento`, {}),
    onSuccess: () => void comandaQuery.refetch(),
    onError: conferirSessao,
  });

  const displayedComanda = comandaQuery.data ?? result?.comanda;
  const itensValidos = (itens: PdvComanda['pedidos'][number]['itens']) =>
    itens.filter((item) => !item.cancelamentoPendenteEm && !item.canceladoEm);
  const totalConsumido = displayedComanda?.total ?? 0;
  const emPreparo = displayedComanda?.valorEmAberto ?? 0;
  const faltaPagar = displayedComanda?.falta ?? totalConsumido;
  const closeProductModal = () => {
    setProdutoSelecionado(null);
    setQuantidadeItem(1);
    setParaViagem(false);
    setObservacao('');
    setOpcionais({});
  };
  const identificarNovamente = () => {
    // Sem isto, o useEffect da sessão traria a comanda encerrada de volta pelo cache.
    queryClient.setQueryData(['portal-pdv-sessao', slug, pontoVendaId], null);
    // A equipe pode reabrir a mesma comanda: a recusa guardada travaria a consulta dela.
    queryClient.removeQueries({ queryKey: ['portal-pdv-comanda'] });
    setResult(null);
    setCart([]);
    pedidoKey.current = null;
    setMenuTab('pedidos');
    closeProductModal();
    enviarPedido.reset();
    solicitarPagamento.reset();
  };
  const addProduct = (product: PdvProduct) => {
    setProdutoSelecionado(product);
    setQuantidadeItem(1);
    setParaViagem(false);
    setObservacao('');
    setOpcionais({});
  };
  const confirmProduct = () => {
    const product = produtoSelecionado;
    if (!product) return;
    const chave = chaveProduto(product);
    const options = product.gruposOpcionais?.flatMap((group) => group.opcoes.filter((option) => opcionais[option.id]).map((option) => ({ opcionalId: option.id, nome: option.nome, precoAdicional: option.precoAdicional, quantidade: opcionais[option.id] }))) ?? [];
    const details = `${chave}:${paraViagem}:${observacao.trim()}:${JSON.stringify(options.map(({ opcionalId, quantidade }) => [opcionalId, quantidade]))}`;
    const volumeMl = (product.volumeMl ?? 0) > 1 ? product.volumeMl : undefined;
    const base = product.precoEfetivo ?? 0;
    const name = nomeProduto(product);
    const unitPrice = base + options.reduce((sum, option) => sum + option.precoAdicional * option.quantidade, 0);
    setCart((current) => {
      const existing = current.find((item) => item.chave === details);
      if (existing) {
        return current.map((item) =>
          item.chave === details ? { ...item, quantidade: item.quantidade + quantidadeItem } : item,
        );
      }
      return [...current, {
        chave: details,
        produtoId: product.id,
        volumeMl,
        nome: name,
        quantidade: quantidadeItem,
        preco: unitPrice,
        paraViagem,
        observacao: observacao.trim() || undefined,
        opcionais: options,
      }];
    });
    closeProductModal();
  };
  const changeQuantity = (chave: string, delta: number) => {
    setCart((current) => current
      .map((item) => item.chave === chave ? { ...item, quantidade: item.quantidade + delta } : item)
      .filter((item) => item.quantidade > 0));
  };
  const cartTotal = cart.reduce((total, item) => total + item.preco * item.quantidade, 0);

  const produtosCardapio = Array.isArray(cardapio.data) ? cardapio.data : (cardapio.data?.produtos ?? []);
  const chopesCardapio = Array.isArray(cardapio.data) ? [] : (cardapio.data?.chopes ?? []);
  const ordemCategorias = categoriasCardapio.data?.ordemCategorias
    ?? (Array.isArray(cardapio.data) ? CATEGORIAS_PRODUTO_OPERACAO : (cardapio.data?.ordemCategorias ?? CATEGORIAS_PRODUTO_OPERACAO));
  const ABA_CHOPES = '__chopes__';

  const produtosPorCategoria = (() => {
    const grupos = new Map<string, PdvProduct[]>();
    for (const product of produtosCardapio) {
      const categoria = categoriasCardapio.data?.catalogoCanonico
        ? product.categoria?.trim() || 'Outros'
        : normalizeCategoriaProduto(product.categoria);
      if (categoria.trim().toLocaleLowerCase('pt-BR') === 'chope') continue;
      grupos.set(categoria, [...(grupos.get(categoria) ?? []), product]);
    }
    const prioridade = new Map<string, number>(ordemCategorias.map((categoria, index) => [categoria, index]));
    return [...grupos.entries()].sort(([a], [b]) => (prioridade.get(a) ?? Infinity) - (prioridade.get(b) ?? Infinity));
  })();

  const catalogTabs = [
    ...(chopesCardapio.length > 0 ? [{ id: ABA_CHOPES, label: 'Chopes' }] : []),
    ...produtosPorCategoria.map(([categoria]) => ({ id: categoria, label: categoria })),
  ];
  const catalogTabsKey = catalogTabs.map((tab) => tab.id).join('\u001f');
  useEffect(() => {
    if (!catalogTabs.length) {
      setCatalogTab('');
      return;
    }
    setCatalogTab((current) => (catalogTabs.some((tab) => tab.id === current) ? current : catalogTabs[0]!.id));
  }, [catalogTabsKey]);

  const catalogTabAtiva = catalogTabs.some((tab) => tab.id === catalogTab) ? catalogTab : catalogTabs[0]?.id;
  const tapSelecionada = chopesCardapio.find((chope) => chope.tapId === tapSelecionadaId);
  const volumeChopeSelecionado = tapSelecionada?.produto.precos.find((preco) => preco.volumeMl === volumeChopeMl);
  const podeAdicionarChope = Boolean(tapSelecionada && volumeChopeSelecionado && volumeChopeSelecionado.preco > 0 && quantidadeChope > 0);

  const selecionarTapPortal = (tapId: string) => {
    setTapSelecionadaId(tapId);
    setVolumeChopeMl(undefined);
    setQuantidadeChope(1);
  };

  const adicionarChopeAoCarrinho = () => {
    if (!tapSelecionada || !volumeChopeSelecionado) return;
    const volumeMl = volumeChopeSelecionado.volumeMl;
    const preco = volumeChopeSelecionado.preco;
    const nome = `${tapSelecionada.produto.nome} ${volumeMl} ml`;
    const chave = `chope:${tapSelecionada.tapId}:${tapSelecionada.produto.id}:${volumeMl}`;
    setCart((current) => {
      const existing = current.find((item) => item.chave === chave);
      if (existing) {
        return current.map((item) =>
          item.chave === chave ? { ...item, quantidade: item.quantidade + quantidadeChope } : item,
        );
      }
      return [...current, {
        chave,
        produtoId: tapSelecionada.produto.id,
        tapId: tapSelecionada.tapId,
        volumeMl,
        nome,
        quantidade: quantidadeChope,
        preco,
        paraViagem: false,
        opcionais: [],
      }];
    });
    setVolumeChopeMl(undefined);
    setQuantidadeChope(1);
  };

  const buscarCliente = useMutation({
    mutationFn: (phone: string) =>
      api.get<{ encontrado: boolean }>(
        `/api/public/cervejarias/${slug}/pontos-venda/${pontoVendaId}/cliente-por-telefone?telefone=${encodeURIComponent(phone)}`,
      ),
    onSuccess: (data, phone) => {
      if (phone === lastLookupPhone.current) setClienteConhecido(data.encontrado);
    },
  });

  const background = assetUrl(info.data?.cervejaria.portalBackgroundUrl);

  if (info.isLoading) {
    return (
      <div className="portal-background-host portal-shell min-h-screen grid place-items-center p-4">
        <PortalBackground />
        <Loading />
      </div>
    );
  }
  if (!info.data) {
    return (
      <div className="portal-background-host portal-shell min-h-screen grid place-items-center p-4">
        <PortalBackground />
        <AvisoDoPortal icone={<IconQr className="h-8 w-8" />}>
          <h1>Este QR Code não é válido.</h1>
          <p>Ele pode ser antigo ou de outro caixa. Peça à equipe o QR atualizado.</p>
        </AvisoDoPortal>
      </div>
    );
  }

  const cartDockVisible = Boolean(result && menuTab === 'pedidos' && cart.length > 0);
  const estacoesPreparo = (cardapio.data && !Array.isArray(cardapio.data) ? cardapio.data.estacoesPreparo : undefined)
    ?? { cozinha: true, bar: false };
  const opcoesProdutoSelecionado = produtoSelecionado?.gruposOpcionais?.flatMap((group) => group.opcoes) ?? [];

  return (
    <main className="portal-background-host portal-shell min-h-screen px-4 py-8 safe-area-pt safe-area-pb">
      <PortalBackground src={background} />
      <div className="portal-login-content">
        <div className="portal-login-brand">
          {info.data.cervejaria.logoUrl ? (
            <img
              src={assetUrl(info.data.cervejaria.logoUrl) ?? undefined}
              alt=""
              className="portal-login-logo"
            />
          ) : (
            <span className="portal-login-logo-fallback"><IconBeerTap className="h-7 w-7" /></span>
          )}
          <div className="portal-login-casa">
            <strong>{info.data.cervejaria.nome}</strong>
            <span>{info.data.pontoVenda.nome}</span>
          </div>
        </div>

        {caixaFechado ? (
          <PortalFechadoCard nomeEstabelecimento={info.data.cervejaria.nome} />
        ) : recusaSessao ? (
          <PortalSessaoRecusadaCard
            comandaEncerrada={isComandaEncerrada(recusaSessao)}
            itensNaoEnviados={cart.length > 0}
            nomeEstabelecimento={info.data.cervejaria.nome}
            onIdentificar={identificarNovamente}
          />
        ) : result ? (
          <section className={`portal-pdv-workspace${cartDockVisible ? ' portal-pdv-workspace--with-cart' : ''}`}>
            <div className="portal-pdv-account">
              <div>
                <h2>{displayedComanda?.cliente?.nome ?? nome}</h2>
                <p>{telefone}</p>
              </div>
              <strong>R$ {totalConsumido.toFixed(2).replace('.', ',')}</strong>
            </div>
            <p className="portal-pdv-status">
              {result.reused ? 'Comanda já está aberta.' : `Comanda aberta · senha ${result.numero ?? '—'}.`} O atendente confirma e prepara seus pedidos.
            </p>
            <div className="portal-pdv-tabs">
              <button type="button" className={menuTab === 'pedidos' ? 'active' : ''} onClick={() => setMenuTab('pedidos')}>Pedidos ({cart.length})</button>
              <button type="button" className={menuTab === 'resumo' ? 'active' : ''} onClick={() => setMenuTab('resumo')}>Resumo da conta</button>
            </div>
            {menuTab === 'pedidos' && (
              <div className="portal-pdv-orders">
                <h3>Escolha seus itens</h3>
                {catalogTabs.length > 0 ? (
                  <div className="portal-pdv-categorias">
                    {catalogTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={catalogTabAtiva === tab.id}
                        onClick={() => {
                          setCatalogTab(tab.id);
                          if (tab.id !== ABA_CHOPES) {
                            setTapSelecionadaId('');
                            setVolumeChopeMl(undefined);
                            setQuantidadeChope(1);
                          }
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                {catalogTabAtiva === ABA_CHOPES && chopesCardapio.length > 0 ? (
                  <section>
                    <h4 className="portal-pdv-section-label">
                      {tapSelecionada ? 'Escolha a Tap' : 'Toque em uma Tap para escolher o volume.'}
                    </h4>
                    <div className="portal-pdv-chope-taps">
                      {chopesCardapio.map((chope) => {
                        const selecionada = tapSelecionada?.tapId === chope.tapId;
                        const aPartirDe = menorPreco(chope);
                        return (
                          <div key={chope.tapId} className={`portal-pdv-chope-linha${selecionada ? ' portal-pdv-chope-linha--aberta' : ''}`}>
                            <button
                              type="button"
                              aria-pressed={selecionada}
                              aria-label={`Selecionar Tap ${String(chope.tapNumero).padStart(2, '0')}, ${chope.produto.nome}`}
                              className="portal-pdv-chope-tap"
                              onClick={() => selecionarTapPortal(chope.tapId)}
                            >
                              <span className="portal-pdv-chope-tap-badge">
                                <small>TAP</small>
                                {String(chope.tapNumero).padStart(2, '0')}
                              </span>
                              <span className="portal-pdv-chope-tap-name">{chope.produto.nome}</span>
                              {aPartirDe !== null && (
                                <span className="portal-pdv-chope-tap-preco">a partir de <b>{formatCurrency(aPartirDe)}</b></span>
                              )}
                            </button>
                            {selecionada && tapSelecionada ? (
                              <div className="portal-pdv-chope-detalhe">
                                <section>
                                  <h4 className="portal-pdv-section-label">Volume</h4>
                                  <div className="portal-pdv-chope-volumes">
                                    {tapSelecionada.produto.precos.map((opcao) => {
                                      const ativo = volumeChopeMl === opcao.volumeMl;
                                      return (
                                        <button
                                          key={`${tapSelecionada.tapId}-${opcao.volumeMl}`}
                                          type="button"
                                          aria-pressed={ativo}
                                          className="portal-pdv-chope-volume"
                                          onClick={() => setVolumeChopeMl(opcao.volumeMl)}
                                        >
                                          <span className="portal-pdv-chope-volume-ml">{opcao.volumeMl} ml</span>
                                          <span className="portal-pdv-chope-volume-price">{formatCurrency(opcao.preco)}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </section>
                                {volumeChopeSelecionado ? (
                                  <div className="portal-pdv-chope-preview">
                                    <div className="portal-pdv-chope-preview-copy">
                                      <strong>
                                        {tapSelecionada.produto.nome} {volumeChopeSelecionado.volumeMl} ml
                                      </strong>
                                      <small>Tap {tapSelecionada.tapNumero}</small>
                                      <small>{formatCurrency(volumeChopeSelecionado.preco)} cada</small>
                                    </div>
                                    <div className="portal-pdv-chope-preview-total">
                                      <span>Total</span>
                                      <strong>{formatCurrency(volumeChopeSelecionado.preco * quantidadeChope)}</strong>
                                    </div>
                                  </div>
                                ) : null}
                                <section className="portal-pdv-chope-qty">
                                  <span>Quantidade</span>
                                  <div className="portal-pdv-chope-qty-controls">
                                    <button
                                      type="button"
                                      aria-label="Diminuir quantidade"
                                      onClick={() => setQuantidadeChope((atual) => Math.max(1, atual - 1))}
                                    >
                                      −
                                    </button>
                                    <strong>{quantidadeChope}</strong>
                                    <button
                                      type="button"
                                      aria-label="Aumentar quantidade"
                                      onClick={() => setQuantidadeChope((atual) => atual + 1)}
                                    >
                                      +
                                    </button>
                                  </div>
                                </section>
                                <button
                                  type="button"
                                  className="portal-pdv-chope-add"
                                  disabled={!podeAdicionarChope}
                                  onClick={adicionarChopeAoCarrinho}
                                >
                                  Adicionar ao pedido
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : catalogTabAtiva ? (
                  <div className="portal-pdv-product-grid">
                    {(produtosPorCategoria.find(([categoria]) => categoria === catalogTabAtiva)?.[1] ?? []).map((product) => (
                      <button type="button" key={chaveProduto(product)} className="portal-pdv-product" onClick={() => addProduct(product)}>
                        <span><strong>{nomeProduto(product)}</strong>{product.descricao && <small>{product.descricao}</small>}</span>
                        <b>+ R$ {(product.precoEfetivo ?? 0).toFixed(2).replace('.', ',')}</b>
                      </button>
                    ))}
                  </div>
                ) : null}
                {cardapio.isLoading && <p className="portal-pdv-muted">Carregando cardápio...</p>}
                {!cardapio.isLoading && !produtosCardapio.length && !chopesCardapio.length && (
                  <p className="portal-pdv-muted">Nenhum item disponível neste caixa.</p>
                )}
                {cartDockVisible ? (
                  <div className="portal-pdv-cart">
                    <div className="portal-pdv-cart-topo">
                      <strong>Novo pedido</strong>
                      <span>R$ {cartTotal.toFixed(2).replace('.', ',')}</span>
                    </div>
                    <div className="portal-pdv-cart-itens">
                      {cart.map((item) => {
                        const detalhes = [...item.opcionais.map((option) => option.nome), item.paraViagem ? 'Para levar' : '', item.observacao].filter(Boolean).join(' · ');
                        return (
                          <div className="portal-pdv-cart-item" key={item.chave}>
                            <span className="portal-pdv-cart-item-copy">
                              <strong>{item.nome}</strong>
                              {detalhes ? <small>{detalhes}</small> : null}
                            </span>
                            <div className="portal-pdv-quantity" aria-label={`Quantidade de ${item.nome}`}>
                              <button type="button" aria-label={`Diminuir ${item.nome}`} onClick={() => changeQuantity(item.chave, -1)}>−</button>
                              <strong>{item.quantidade}</strong>
                              <button type="button" aria-label={`Aumentar ${item.nome}`} onClick={() => changeQuantity(item.chave, 1)}>+</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="portal-pdv-cart-actions">
                      <button type="button" className="portal-pdv-cart-cancel" onClick={() => setCart([])} disabled={enviarPedido.isPending}>
                        Cancelar
                      </button>
                      <button type="button" className="portal-pdv-cart-enviar" onClick={() => enviarPedido.mutate(cart)} disabled={enviarPedido.isPending}>
                        {enviarPedido.isPending ? 'Enviando...' : 'Enviar pedido'}
                      </button>
                    </div>
                    {enviarPedido.error && (
                      <div role="alert" className="alert-error">
                        {enviarPedido.error instanceof ApiError
                          ? enviarPedido.error.message
                          : 'Não foi possível enviar o pedido. Atualize a página e tente de novo; se continuar, fale com a equipe do caixa.'}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}
            {menuTab === 'resumo' && (
              <div className="portal-pdv-summary">
                <h3>Pedidos enviados</h3>
                {displayedComanda?.pedidos?.length ? displayedComanda.pedidos.map((pedido) => (
                  <article key={pedido.id}>
                    <strong>Pedido #{pedido.numero}</strong>
                    <span className={CLASSE_DO_STATUS[rotuloStatusPortal(pedido)]}>{rotuloStatusPortal(pedido)}</span>
                    {itensValidos(pedido.itens).map((item, index) => (
                      <p key={`${item.nome}-${index}`}>
                        {item.quantidade}x {nomeProduto(item)}
                        <small>
                          {rotuloStatusItemPortal(pedido, item)} · R$ {item.subtotal.toFixed(2).replace('.', ',')}
                        </small>
                      </p>
                    ))}
                  </article>
                )) : <p className="portal-pdv-muted">Nenhum pedido enviado ainda.</p>}
                <div className="portal-pdv-account-totals">
                  <div><span>Consumido</span><strong>R$ {totalConsumido.toFixed(2).replace('.', ',')}</strong></div>
                  {emPreparo > 0 && <div><span>Em preparo</span><strong>R$ {emPreparo.toFixed(2).replace('.', ',')}</strong></div>}
                  <div><span>Valor em aberto</span><strong>R$ {faltaPagar.toFixed(2).replace('.', ',')}</strong></div>
                </div>
                <button
                  type="button"
                  className="portal-pdv-payment-request"
                  disabled={Boolean(displayedComanda?.solicitacaoPagamentoEm) || solicitarPagamento.isPending}
                  onClick={() => solicitarPagamento.mutate()}
                >
                  {displayedComanda?.solicitacaoPagamentoEm && <IconeCerto />}
                  {displayedComanda?.solicitacaoPagamentoEm
                    ? 'Pagamento solicitado · aguarde a equipe'
                    : solicitarPagamento.isPending
                      ? 'Solicitando...'
                      : 'Solicitar pagamento'}
                </button>
                <p className="portal-pdv-no-close">O fechamento e o pagamento são feitos pela equipe do caixa.</p>
                {solicitarPagamento.error && <div role="alert" className="alert-error">Não foi possível solicitar atendimento.</div>}
              </div>
            )}
          </section>
        ) : (
          <form
            className="portal-login-card"
            onSubmit={(e) => {
              e.preventDefault();
              abrir.mutate();
            }}
          >
            <div className="portal-login-heading">
              <h1>Abrir comanda</h1>
              <p>Informe seus dados para abrir sua comanda neste caixa.</p>
            </div>
            {abrir.error && !isPortalCaixaFechadoError(abrir.error) && (
              <div className="alert-error" role="alert">
                {abrir.error instanceof ApiError && !/abra o caixa|caixa não habilitado/i.test(abrir.error.message)
                  ? abrir.error.message
                  : 'Não foi possível abrir a comanda. Tente de novo ou fale com a equipe.'}
              </div>
            )}
            <label htmlFor="portal-pdv-telefone" className="portal-login-field">
              <span>Telefone</span>
              <span className="portal-login-campo">
                <PhoneIcon />
                <input
                  id="portal-pdv-telefone"
                  className="portal-login-input"
                  type="tel"
                  inputMode="numeric"
                  placeholder="(XX) XXXXX-XXXX"
                  value={telefone}
                  onChange={(e) => {
                    const formatted = formatPhone(e.target.value);
                    const digits = formatted.replace(/\D/g, '');
                    setTelefone(formatted);
                    if (digits !== lastLookupPhone.current) setClienteConhecido(false);
                    if (digits.length < 10) {
                      lastLookupPhone.current = '';
                    } else if ((digits.length === 10 || digits.length === 11) && digits !== lastLookupPhone.current) {
                      lastLookupPhone.current = digits;
                      buscarCliente.mutate(digits);
                    }
                  }}
                  required
                  autoComplete="tel"
                />
              </span>
            </label>
            {clienteConhecido ? (
              <p className="portal-login-hint" role="status"><IconeCerto />Telefone já cadastrado. É só abrir a comanda.</p>
            ) : (
              <label htmlFor="portal-pdv-nome" className="portal-login-field">
                <span>Nome</span>
                <span className="portal-login-campo">
                  <UserIcon />
                  <input
                    id="portal-pdv-nome"
                    className="portal-login-input"
                    placeholder={buscarCliente.isPending ? 'Buscando cliente...' : 'Digite seu nome'}
                    value={nome}
                    onChange={(e) => setNome(formatPersonNameInput(e.target.value))}
                    required
                    minLength={2}
                    autoComplete="name"
                  />
                </span>
              </label>
            )}
            <button className="portal-login-submit" disabled={abrir.isPending}>
              {abrir.isPending ? 'Abrindo...' : 'Abrir comanda'}
              {!abrir.isPending && <span aria-hidden="true" className="portal-login-arrow">›</span>}
            </button>
          </form>
        )}
      </div>
      <Modal
        open={Boolean(produtoSelecionado) && !recusaSessao}
        onClose={closeProductModal}
        title=""
        hideHeaderClose
        tone="night"
        footer={(
          <>
            <button type="button" className="touch-btn-primary w-full flex items-center justify-center gap-2" onClick={confirmProduct}>
              <IconPlus className="h-5 w-5" />
              Adicionar item
            </button>
            <button type="button" className="touch-btn-orange w-full flex items-center justify-center gap-2" onClick={closeProductModal}>
              Voltar
            </button>
          </>
        )}
      >
        {produtoSelecionado ? (
          <div className="portal-product-modal">
            <div>
              <h2 className="portal-product-modal-title">{nomeProduto(produtoSelecionado)}</h2>
              <p className="portal-product-modal-price">{formatCurrency(produtoSelecionado.precoEfetivo ?? 0)} por unidade</p>
            </div>

            {opcoesProdutoSelecionado.length > 0 ? (
              <section className="portal-product-modal-section">
                <div className="portal-product-modal-heading">
                  <span className="portal-product-modal-icon">
                    <IconChefHat className="h-6 w-6" />
                  </span>
                  <div>
                    <h3>Opcionais</h3>
                    <p>Selecione os opcionais que desejar</p>
                  </div>
                </div>
                <div className="portal-product-modal-options">
                  {opcoesProdutoSelecionado.map((option) => (
                    <label key={option.id} className="portal-product-modal-option">
                      <span className="portal-product-modal-option-copy">
                        <input
                          type="checkbox"
                          checked={Boolean(opcionais[option.id])}
                          onChange={() => setOpcionais((current) => (
                            current[option.id]
                              ? Object.fromEntries(Object.entries(current).filter(([id]) => id !== option.id))
                              : { ...current, [option.id]: 1 }
                          ))}
                        />
                        <span>{option.nome}</span>
                      </span>
                      <span>
                        {option.precoAdicional > 0 ? `+${formatCurrency(option.precoAdicional)}` : 'Grátis'}
                      </span>
                    </label>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="portal-product-modal-section portal-product-modal-qty-row">
              <div className="portal-product-modal-heading portal-product-modal-heading--inline">
                <span className="portal-product-modal-icon">
                  <IconPackage className="h-6 w-6" />
                </span>
                <div>
                  <h3>Quantidade</h3>
                  <p>Escolha a quantidade deste item</p>
                </div>
              </div>
              <div className="portal-product-modal-qty">
                <button
                  type="button"
                  aria-label="Diminuir quantidade"
                  onClick={() => setQuantidadeItem((value) => Math.max(1, value - 1))}
                >
                  −
                </button>
                <strong>{quantidadeItem}</strong>
                <button
                  type="button"
                  aria-label="Aumentar quantidade"
                  onClick={() => setQuantidadeItem((value) => value + 1)}
                >
                  <IconPlus className="mx-auto h-5 w-5" />
                </button>
              </div>
            </section>

            <section className="portal-product-modal-section">
              <div className="portal-product-modal-heading">
                <span className="portal-product-modal-icon">
                  <IconChefHat className="h-6 w-6" />
                </span>
                <div>
                  <h3>Para viagem</h3>
                  <p>{avisoEmbalagem(estacaoQueEmbala(produtoSelecionado, estacoesPreparo))}</p>
                </div>
              </div>
              <label className="portal-product-modal-check">
                <input
                  type="checkbox"
                  checked={paraViagem}
                  onChange={(event) => setParaViagem(event.target.checked)}
                />
                <span>Marcar item para viagem</span>
              </label>
            </section>

            <section className="portal-product-modal-section">
              <div className="portal-product-modal-heading">
                <span className="portal-product-modal-icon">
                  <IconClipboard className="h-6 w-6" />
                </span>
                <div>
                  <h3>Observação do item</h3>
                  <p>Adicione alguma observação, se necessário</p>
                </div>
              </div>
              <textarea
                value={observacao}
                onChange={(event) => setObservacao(event.target.value)}
                maxLength={280}
                rows={2}
                placeholder="Ex.: sem cebola"
                className="portal-product-modal-note"
              />
            </section>
          </div>
        ) : null}
      </Modal>
    </main>
  );
}
