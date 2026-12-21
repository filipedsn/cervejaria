import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, formatCurrency } from '../../lib/api';
import { Modal } from '../../components/Modal';
import { Loading } from '../../components/Loading';
import { EmptyState } from '../../components/EmptyState';
import { MobileActionBar } from '../../components/MobileActionBar';
import { CurrencyInput } from '../../components/CurrencyInput';
import { parseCurrencyInput, formatCurrencyInputFromNumber } from '../../lib/currency';
import { useAuth } from '../../contexts/AuthContext';
import { useOperacaoContexto } from '../../hooks/useOperacaoContexto';
import { invalidateOnboardingReadiness } from '../../lib/onboarding';
import {
  CATEGORIAS_PRODUTO_OPERACAO,
  isChopeOperacao,
  normalizeCategoriaProduto,
} from '../../lib/operacao';
import { FOOD_UNIT_ML, VOLUMES, type FormatoBebida } from '../../types';
import { CardapiosOperacaoPage } from './CardapiosOperacaoPage';
import { ProdutoOpcionaisModal } from '../../components/ProdutoOpcionaisModal';
import { ComboComposicaoModal } from '../../components/operacao/ComboComposicaoModal';
import { IconLayers, IconListPlus, IconPencil, IconPower } from '../../components/NavIcons';
import { CategoriasGestaoPanel } from '../../components/operacao/CategoriasGestaoPanel';
import { DestinoPreparoSelector, camposDoDestino, destinoDoProduto } from '../../components/operacao/DestinoPreparoSelector';
import type { EstacaoPreparo } from '../../lib/estacao';

const TABS = [
  { id: 'catalogo', label: 'Catálogo' },
  { id: 'cardapios', label: 'Cardápios salvos' },
  { id: 'categorias', label: 'Categorias' },
] as const;

type TabId = (typeof TABS)[number]['id'];
type PrecoVolumeForm = { volumeMl: number; preco: string };

interface ProdutoOperacao {
  id: string;
  nome: string;
  categoria: string | null;
  categoriaPdvId?: string | null;
  precoUnit: string;
  tipo?: 'BEBIDA' | 'COMIDA';
  formato?: FormatoBebida | null;
  descricao?: string | null;
  estilo?: string | null;
  precos?: Array<{ volumeMl: number; preco: number | string }>;
  exigePreparo: boolean;
  estacaoPreparo?: EstacaoPreparo;
  prepararEmPedidoSeparado: boolean;
  controlaEstoque: boolean;
  ativo: boolean;
  ordem: number;
  combo?: boolean;
  gruposOpcionais?: unknown[];
}

interface CategoriaPdv {
  id: string;
  nome: string;
  gamificada: boolean;
}

const FORM_VAZIO = {
  nome: '',
  categoria: 'Bebidas',
  categoriaPdvId: '',
  tipo: 'BEBIDA' as 'BEBIDA' | 'COMIDA',
  descricao: '',
  estilo: '',
  precoUnit: '',
  precos: VOLUMES.map((volumeMl) => ({ volumeMl, preco: '' })) as PrecoVolumeForm[],
  formato: 'OUTRO' as FormatoBebida,
  exigePreparo: false,
  estacaoPreparo: 'COZINHA' as EstacaoPreparo,
  prepararEmPedidoSeparado: false,
  controlaEstoque: true,
  combo: false,
};

/**
 * Ação de cada produto na lista: ícone com área de toque de 44 px.
 * O nome da ação é o nome acessível do botão e aparece ao passar o mouse.
 */
function AcaoDoProduto({ rotulo, onClick, children }: { rotulo: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="catalogo-icone" aria-label={rotulo} title={rotulo} onClick={onClick}>
      {children}
    </button>
  );
}

const CATEGORIAS_COMIDA = new Set(['Porções', 'Lanches', 'Salgados', 'Doces e sobremesas']);

export function OperacaoCatalogoPage({ modo }: { modo?: 'caixa' | 'evento' } = {}) {
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const podeManterCatalogo = hasPermission('catalog.manage');
  const { contexto, isLoading: contextoLoading, isResolved: contextoResolved } = useOperacaoContexto();
  const modoAtual = modo ?? (contexto.operationMode === 'EVENTO' ? 'evento' : 'caixa');
  const usaCardapio = contexto.usaCardapio ?? false;
  const tabs = TABS.filter((t) => (t.id !== 'cardapios' || usaCardapio) && (t.id !== 'categorias' || podeManterCatalogo));
  const [tab, setTab] = useState<TabId>('catalogo');
  const [showModal, setShowModal] = useState(false);
  const [editando, setEditando] = useState<ProdutoOperacao | null>(null);
  const [form, setForm] = useState({ ...FORM_VAZIO });
  const [error, setError] = useState('');
  const [opcionaisProduto, setOpcionaisProduto] = useState<ProdutoOperacao | null>(null);
  const [composicaoProduto, setComposicaoProduto] = useState<ProdutoOperacao | null>(null);
  const [confirmandoConversao, setConfirmandoConversao] = useState(false);

  const controlaEstoque = contexto.ativo && contexto.controlaEstoque;
  const temCozinha = contexto.ativo && contexto.temCozinha;
  const temBar = contexto.ativo && contexto.temBar;

  const { data: produtos, isLoading } = useQuery({
    queryKey: ['operacao-produtos'],
    queryFn: () => api.get<ProdutoOperacao[]>('/api/operacao/produtos?incluirInativos=true'),
  });

  const categoriaTemChope = (categoriaPdvId: string) => Boolean(categoriaPdvId && produtos?.some(
    (produto) => produto.categoriaPdvId === categoriaPdvId && isChopeOperacao(produto),
  ));
  const mesmaCategoriaDoProduto = Boolean(editando && (editando.categoriaPdvId
    ? form.categoriaPdvId === editando.categoriaPdvId
    : form.categoria === (isChopeOperacao(editando) ? 'Chope' : normalizeCategoriaProduto(editando.categoria))));
  const categoriaSelecionadaEhChope = editando && mesmaCategoriaDoProduto
    ? isChopeOperacao(editando)
    : form.categoria === 'Chope' || categoriaTemChope(form.categoriaPdvId);

  const { data: categoriasResposta } = useQuery({
    queryKey: ['operacao-categorias'],
    queryFn: () => api.get<{ categorias: string[]; categoriasPdv?: CategoriaPdv[]; catalogoCanonico?: boolean }>('/api/operacao/produtos/categorias'),
  });
  const categoriasApi = categoriasResposta?.categorias ?? [];
  const categoriasCanonicas = categoriasResposta?.categoriasPdv ?? [];
  const categoriasVisiveis = categoriasApi.length || categoriasResposta?.catalogoCanonico
    ? categoriasApi.filter((categoria) => categoria !== 'Chope' || contexto.tapsEnabled)
    : [...CATEGORIAS_PRODUTO_OPERACAO, ...(contexto.tapsEnabled ? ['Chope'] : [])];

  const nomeDaCategoria = (produto: ProdutoOperacao) =>
    categoriasCanonicas.find((categoria) => categoria.id === produto.categoriaPdvId)?.nome
    ?? (produto.categoria ? normalizeCategoriaProduto(produto.categoria) : 'Sem categoria');
  // Agrupa pela categoria sem mudar a ordem dos produtos dentro dela; os grupos seguem a ordem salva das categorias.
  const gruposDoCatalogo = (produtos ?? []).reduce<Array<{ nome: string; itens: ProdutoOperacao[] }>>((grupos, produto) => {
    const nome = nomeDaCategoria(produto);
    const grupo = grupos.find((item) => item.nome === nome);
    if (grupo) grupo.itens.push(produto);
    else grupos.push({ nome, itens: [produto] });
    return grupos;
  }, []).map((grupo, indice) => ({ ...grupo, indice, ordem: categoriasCanonicas.findIndex((categoria) => categoria.nome === grupo.nome) }))
    .sort((a, b) => (a.ordem < 0 ? Infinity : a.ordem) - (b.ordem < 0 ? Infinity : b.ordem) || a.indice - b.indice);

  const fechar = () => {
    setShowModal(false);
    setConfirmandoConversao(false);
    setEditando(null);
    setForm({ ...FORM_VAZIO });
    setError('');
  };

  const abrirNovo = () => {
    setEditando(null);
    setForm({ ...FORM_VAZIO });
    setError('');
    setShowModal(true);
  };

  const abrirEdicao = (produto: ProdutoOperacao) => {
    setEditando(produto);
    const produtoChope = isChopeOperacao(produto);
    const volumes = [...new Set([...VOLUMES, ...(produto.precos ?? []).map((item) => item.volumeMl).filter((volumeMl) => volumeMl > FOOD_UNIT_ML)])].sort((a, b) => a - b);
    setForm({
      nome: produto.nome,
      categoria: categoriasCanonicas.find((categoria) => categoria.id === produto.categoriaPdvId)?.nome ?? (produtoChope ? 'Chope' : normalizeCategoriaProduto(produto.categoria)),
      categoriaPdvId: produto.categoriaPdvId ?? categoriasCanonicas.find((categoria) => categoria.nome === produto.categoria)?.id ?? '',
      tipo: produto.tipo ?? 'BEBIDA',
      descricao: produto.descricao ?? '',
      estilo: produto.estilo ?? '',
      precoUnit: formatCurrencyInputFromNumber(produto.precoUnit),
      precos: volumes.map((volumeMl) => {
        const preco = produto.precos?.find((item) => item.volumeMl === volumeMl);
        return { volumeMl, preco: preco ? formatCurrencyInputFromNumber(preco.preco) : '' };
      }),
      formato: produtoChope ? 'CHOPE' : produto.formato ?? 'OUTRO',
      exigePreparo: produto.exigePreparo,
      estacaoPreparo: produto.estacaoPreparo ?? 'COZINHA',
      prepararEmPedidoSeparado: produto.prepararEmPedidoSeparado ?? false,
      controlaEstoque: produto.controlaEstoque,
      combo: produto.combo ?? false,
    });
    setError('');
    setShowModal(true);
  };

  const salvar = useMutation({
    mutationFn: () => {
      if (form.combo) {
        const corpoCombo = {
          nome: form.nome.trim(),
          categoria: form.categoria,
          ...(form.categoriaPdvId ? { categoriaPdvId: form.categoriaPdvId } : {}),
        };
        return editando
          ? api.put<ProdutoOperacao>(`/api/operacao/produtos/${editando.id}`, corpoCombo)
          : api.post<ProdutoOperacao>('/api/operacao/produtos', { ...corpoCombo, combo: true });
      }
      // Categorias comuns organizam a exibicao; em produtos existentes nao
      // reclassificam tipo/formato ao alterar nome, preco ou categoria. A
      // classificacao so e enviada ao criar ou ao mudar para/de Chope.
      const classificacaoOriginalChope = editando ? isChopeOperacao(editando) : false;
      const mesmaCategoria = Boolean(editando && (editando.categoriaPdvId
        ? form.categoriaPdvId === editando.categoriaPdvId
        : form.categoria === (classificacaoOriginalChope ? 'Chope' : normalizeCategoriaProduto(editando.categoria))));
      const categoriaEhChope = editando && mesmaCategoria
        ? classificacaoOriginalChope
        : form.categoria === 'Chope' || categoriaTemChope(form.categoriaPdvId);
      const classificacaoIntencional = !editando || classificacaoOriginalChope !== categoriaEhChope;
      const corpo = {
        nome: form.nome.trim(),
        categoria: form.categoria,
        ...(form.categoriaPdvId ? { categoriaPdvId: form.categoriaPdvId } : {}),
        ...(classificacaoIntencional
          ? {
              tipo: categoriaEhChope ? 'BEBIDA' : CATEGORIAS_COMIDA.has(form.categoria) ? 'COMIDA' : form.tipo,
              formato: categoriaEhChope ? 'CHOPE' : 'OUTRO',
            }
          : {}),
        descricao: categoriaEhChope ? form.descricao.trim() || undefined : undefined,
        estilo: categoriaEhChope ? form.estilo.trim() || undefined : undefined,
        ...(categoriaEhChope
          ? { precos: form.precos.filter((preco) => parseCurrencyInput(preco.preco) > 0).map((preco) => ({ volumeMl: preco.volumeMl, preco: parseCurrencyInput(preco.preco) })) }
          : { precoUnit: parseCurrencyInput(form.precoUnit), precos: [{ volumeMl: FOOD_UNIT_ML, preco: parseCurrencyInput(form.precoUnit) }] }),
        exigePreparo: categoriaEhChope ? false : form.exigePreparo,
        // Chope fica sempre no balcão; demais produtos vão para uma única estação.
        estacaoPreparo: categoriaEhChope ? 'COZINHA' : form.estacaoPreparo,
        prepararEmPedidoSeparado: categoriaEhChope || !form.exigePreparo ? false : form.prepararEmPedidoSeparado,
        controlaEstoque: form.controlaEstoque,
      };
      return editando
        ? api.put<ProdutoOperacao>(`/api/operacao/produtos/${editando.id}`, corpo)
        : api.post<ProdutoOperacao>('/api/operacao/produtos', corpo);
    },
    onSuccess: (produto) => {
      queryClient.invalidateQueries({ queryKey: ['operacao-produtos'] });
      invalidateOnboardingReadiness(queryClient);
      const comboNovo = !editando && produto?.combo;
      fechar();
      if (comboNovo) setComposicaoProduto(produto);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Erro ao salvar produto'),
  });

  const converterEmCombo = useMutation({
    mutationFn: (produto: ProdutoOperacao) => api.post<ProdutoOperacao>(`/api/operacao/produtos/${produto.id}/converter-combo`, {}),
    onSuccess: (produto) => {
      queryClient.invalidateQueries({ queryKey: ['operacao-produtos'] });
      fechar();
      setComposicaoProduto(produto);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Não foi possível transformar em combo'),
  });

  const alternarAtivo = useMutation({
    mutationFn: (produto: ProdutoOperacao) =>
      api.put(`/api/operacao/produtos/${produto.id}`, { ativo: !produto.ativo }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['operacao-produtos'] }),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const preco = parseCurrencyInput(form.precoUnit);
    if (!form.nome.trim()) return setError('Informe o nome do produto');
    if (form.combo) {
      if (form.categoria === 'Chope') return setError('Combos não podem ficar na categoria Chope');
    } else if (categoriaSelecionadaEhChope) {
      if (!form.precos.some((item) => parseCurrencyInput(item.preco) > 0)) return setError('Informe pelo menos um preço por volume');
    } else if (!preco || preco <= 0) return setError('Informe um preço maior que zero');
    setError('');
    salvar.mutate();
  };

  if (contextoLoading) return <Loading />;
  if (!contextoResolved) return <div className="alert-error" role="alert">Não foi possível validar o contexto do PDV. Recarregue a página para evitar abrir uma manutenção no contexto errado.</div>;
  if (isLoading && tab === 'catalogo') return <Loading />;

  return (
    <div className={`space-y-4 ${podeManterCatalogo && tab === 'catalogo' ? 'page-with-action-bar' : 'pb-2'}`}>
      <h1 className="page-title">Cardápio</h1>

      <div className="segmented-control">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`segmented-control-btn ${
              tab === id ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'
            }`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'cardapios' && usaCardapio && podeManterCatalogo && <CardapiosOperacaoPage embedded modo={modoAtual} />}
      {tab === 'categorias' && podeManterCatalogo && <CategoriasGestaoPanel />}
      {tab === 'cardapios' && usaCardapio && !podeManterCatalogo && (
        <p className="text-sm text-ink-faint text-center py-6">Somente o dono pode gerenciar cardápios salvos.</p>
      )}

      {tab === 'catalogo' && (
        <>
      {produtos?.length === 0 && (
        <EmptyState
          icon="📋"
          title="Nenhum produto ainda"
          description="Cadastre o que o operacao vende para liberar a venda rápida."
        />
      )}

      <div className="space-y-5">
        {gruposDoCatalogo.map((grupo) => (
          <section key={grupo.nome} className="space-y-2" aria-label={grupo.nome}>
            <h2 className="catalogo-grupo">{grupo.nome} · {grupo.itens.length}</h2>
            <ul className="catalogo-lista">
              {grupo.itens.map((produto) => (
                <li key={produto.id} className="catalogo-item">
                  <button
                    type="button"
                    className="catalogo-item-nome"
                    disabled={!podeManterCatalogo}
                    onClick={() => podeManterCatalogo && abrirEdicao(produto)}
                  >
                    <p className={`font-semibold ${produto.ativo ? 'text-ink' : 'text-ink-faint line-through'}`}>
                      {produto.nome}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
                      {isChopeOperacao(produto) && produto.precos?.some((preco) => preco.volumeMl > FOOD_UNIT_ML)
                        ? produto.precos.filter((preco) => preco.volumeMl > FOOD_UNIT_ML).map((preco) => (
                            <span key={preco.volumeMl}>{preco.volumeMl}ml: {formatCurrency(preco.preco)}</span>
                          ))
                        : <span>{produto.combo ? `a partir de ${formatCurrency(produto.precoUnit)}` : formatCurrency(produto.precoUnit)}</span>}
                      {produto.combo && (
                        <span className="catalogo-selo bg-brand-50 text-brand-700">combo</span>
                      )}
                      {!produto.ativo && <span>· inativo</span>}
                      {temCozinha && produto.exigePreparo && produto.estacaoPreparo !== 'BAR' && (
                        <span className="catalogo-selo bg-orange-soft text-orange-dark">cozinha</span>
                      )}
                      {temBar && produto.exigePreparo && produto.estacaoPreparo === 'BAR' && (
                        <span className="catalogo-selo bg-purple-soft text-purple">bar</span>
                      )}
                      {controlaEstoque && !produto.controlaEstoque && !produto.combo && (
                        <span className="catalogo-selo bg-surface-lighter text-ink-muted">sem estoque</span>
                      )}
                    </p>
                  </button>
                  {podeManterCatalogo && (
                    <div className="catalogo-item-acoes">
                      <AcaoDoProduto rotulo={produto.ativo ? 'Desativar' : 'Ativar'} onClick={() => alternarAtivo.mutate(produto)}>
                        <IconPower />
                      </AcaoDoProduto>
                      <AcaoDoProduto rotulo="Editar" onClick={() => abrirEdicao(produto)}>
                        <IconPencil />
                      </AcaoDoProduto>
                      {produto.combo ? (
                        <AcaoDoProduto rotulo="Composição" onClick={() => setComposicaoProduto(produto)}>
                          <IconLayers />
                        </AcaoDoProduto>
                      ) : (
                        <AcaoDoProduto rotulo="Opcionais" onClick={() => setOpcionaisProduto(produto)}>
                          <IconListPlus />
                        </AcaoDoProduto>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {podeManterCatalogo && (
        <MobileActionBar>
          <button type="button" className="touch-btn-primary w-full" onClick={abrirNovo} data-onboarding-target="operacao-add-product">
            + Produto
          </button>
        </MobileActionBar>
      )}

      <Modal
        open={showModal}
        onClose={fechar}
        title={editando ? `Editar — ${editando.nome}` : 'Novo produto'}
        hideHeaderClose
      >
        <form onSubmit={handleSubmit} className="space-y-4">

          {!editando && (
            <div className="segmented-control" role="group" aria-label="Tipo de cadastro">
              {([['simples', 'Produto simples'], ['combo', 'Combo']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={form.combo === (id === 'combo')}
                  className={`segmented-control-btn ${form.combo === (id === 'combo') ? 'segmented-control-btn-active' : 'segmented-control-btn-inactive'}`}
                  onClick={() => setForm({ ...form, combo: id === 'combo', ...(id === 'combo' && form.categoria === 'Chope' ? { categoria: '', categoriaPdvId: '' } : {}) })}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div>
            <label className="label">Categoria</label>
            <div className="chip-picker" role="group" aria-label="Categoria do produto">
              {categoriasVisiveis.filter((categoria) => !form.combo || categoria !== 'Chope').map((categoria) => (
                <button
                  key={categoria}
                  type="button"
                  aria-pressed={form.categoria === categoria}
                  onClick={() => {
                    const categoriaPdvId = categoriasCanonicas.find((item) => item.nome === categoria)?.id ?? '';
                    const mesmaCategoria = Boolean(editando && (editando.categoriaPdvId
                      ? categoriaPdvId === editando.categoriaPdvId
                      : categoria === (isChopeOperacao(editando) ? 'Chope' : normalizeCategoriaProduto(editando.categoria))));
                    const ehChope = editando && mesmaCategoria ? isChopeOperacao(editando) : categoria === 'Chope' || categoriaTemChope(categoriaPdvId);
                    setForm({ ...form, categoria, categoriaPdvId, tipo: ehChope ? 'BEBIDA' : CATEGORIAS_COMIDA.has(categoria) ? 'COMIDA' : CATEGORIAS_PRODUTO_OPERACAO.includes(categoria as (typeof CATEGORIAS_PRODUTO_OPERACAO)[number]) ? 'BEBIDA' : form.tipo, formato: ehChope ? 'CHOPE' : 'OUTRO', exigePreparo: ehChope ? false : form.exigePreparo });
                  }}
                  className={`chip-picker-btn ${
                    form.categoria === categoria
                      ? 'segmented-control-btn-active'
                      : 'segmented-control-btn-inactive'
                  }`}
                >
                  {categoria}
                </button>
              ))}
            </div>
          </div>

          {!form.combo && !CATEGORIAS_PRODUTO_OPERACAO.includes(form.categoria as (typeof CATEGORIAS_PRODUTO_OPERACAO)[number]) && !categoriaSelecionadaEhChope && (
            <div>
              <label className="label" htmlFor="produto-pdv-tipo">Tipo do produto</label>
              <select id="produto-pdv-tipo" className="input" value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value as 'BEBIDA' | 'COMIDA' })}>
                <option value="BEBIDA">Bebida</option>
                <option value="COMIDA">Comida</option>
              </select>
            </div>
          )}

          <div>
            <label className="label" htmlFor="produto-pdv-nome">Nome</label>
            <input
              id="produto-pdv-nome"
              className="input"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              required
            />
          </div>

          {form.combo ? (
            <p className="rounded-xl border border-line bg-surface-lighter px-3 py-2 text-sm text-ink-muted">
              O estoque e o preparo seguem cada item do combo.
              {editando
                ? ' Use “Composição” na lista para montar o combo fechado ou com escolhas e definir o preço.'
                : ' Depois de salvar, abra “Composição” para dizer o que entra no combo e o preço.'}
            </p>
          ) : categoriaSelecionadaEhChope && !contexto.tapsEnabled ? (
            <p className="rounded-xl border border-orange/40 bg-orange-soft px-3 py-2 text-sm text-orange-dark">Ative “Torneiras de chope” nas configurações para editar este produto.</p>
          ) : categoriaSelecionadaEhChope ? (
            <>
              <div>
                <label className="label">Descrição (opcional)</label>
                <input className="input" value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder="Marca, origem..." />
              </div>
              <div>
                <label className="label">Estilo</label>
                <input className="input" value={form.estilo} onChange={(e) => setForm({ ...form, estilo: e.target.value })} placeholder="Pilsen, IPA, Weiss..." />
              </div>
              <div className="space-y-2">
                <p className="label">Preços por volume</p>
                <div className="catalogo-lista">
                {form.precos.map((item, index) => (
                  <div key={item.volumeMl} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <label htmlFor={`preco-volume-${item.volumeMl}`} className="shrink-0 whitespace-nowrap font-semibold text-ink">{item.volumeMl}ml</label>
                    <CurrencyInput id={`preco-volume-${item.volumeMl}`} className="input w-36 text-right font-semibold" value={item.preco} onChange={(preco) => setForm((atual) => ({ ...atual, precos: atual.precos.map((linha, i) => i === index ? { ...linha, preco } : linha) }))} />
                  </div>
                ))}
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="label" htmlFor="produto-pdv-preco">Preço</label>
              <CurrencyInput id="produto-pdv-preco" value={form.precoUnit} onChange={(precoUnit) => setForm({ ...form, precoUnit })} required />
            </div>
          )}

          {!form.combo && !categoriaSelecionadaEhChope && (
            <DestinoPreparoSelector
              value={destinoDoProduto(form)}
              temCozinha={temCozinha}
              temBar={temBar}
              onChange={(destino) => {
                const campos = camposDoDestino(destino);
                setForm({ ...form, ...campos, prepararEmPedidoSeparado: campos.exigePreparo ? form.prepararEmPedidoSeparado : false });
              }}
            />
          )}

          {(temCozinha || temBar) && form.exigePreparo && !form.combo && !categoriaSelecionadaEhChope && (
            <label className="card flex cursor-pointer items-start gap-3 py-3">
              <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-brand-400" checked={form.prepararEmPedidoSeparado} onChange={(e) => setForm({ ...form, prepararEmPedidoSeparado: e.target.checked })} />
              <span className="min-w-0">
                <span className="block font-semibold">Preparar em pedido separado</span>
                <span className="block text-xs text-ink-faint">Cria um pedido próprio quando outros itens {form.estacaoPreparo === 'BAR' ? 'do bar' : 'de cozinha'} forem lançados juntos.</span>
              </span>
            </label>
          )}

          {controlaEstoque && !form.combo && (
            <label className="card flex cursor-pointer items-start gap-3 py-3">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 shrink-0 accent-brand-400"
                checked={form.controlaEstoque}
                onChange={(e) => setForm({ ...form, controlaEstoque: e.target.checked })}
              />
              <span className="min-w-0">
                <span className="block font-semibold">Controlar estoque</span>
                <span className="block text-xs text-ink-faint">
                  Desmarque para itens sem contagem, como gelo ou copo.
                </span>
              </span>
            </label>
          )}

          {editando && !editando.combo && !isChopeOperacao(editando) && (
            confirmandoConversao ? (
              <div className="space-y-3 rounded-xl border border-brand-500/40 bg-brand-500/5 p-3 text-sm">
                <p className="font-semibold">Transformar “{editando.nome}” em combo?</p>
                <ul className="list-disc space-y-1 pl-5 text-ink-muted">
                  <li>O estoque passa a ser baixado dos itens escolhidos; o saldo deste produto precisa estar zerado.</li>
                  <li>Os opcionais vinculados são removidos e o preparo passa a seguir cada item.</li>
                  <li>O preço nos cardápios continua valendo. Ao salvar a composição você define o preço do combo e o que entra nele.</li>
                  <li>Vendas antigas não mudam. Enquanto a composição não for salva, o combo não pode ser vendido.</li>
                </ul>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="touch-btn-orange" onClick={() => setConfirmandoConversao(false)} disabled={converterEmCombo.isPending}>Cancelar</button>
                  <button type="button" className="touch-btn-primary" onClick={() => { setError(''); converterEmCombo.mutate(editando); }} disabled={converterEmCombo.isPending}>
                    {converterEmCombo.isPending ? 'Transformando...' : 'Transformar'}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="touch-btn-secondary w-full" onClick={() => setConfirmandoConversao(true)}>Transformar em combo</button>
            )
          )}

          {error && <div className="alert-error" role="alert">{error}</div>}
          <button type="submit" className="touch-btn-primary w-full" disabled={salvar.isPending || (!form.combo && categoriaSelecionadaEhChope && !contexto.tapsEnabled)}>
            {salvar.isPending ? 'Salvando...' : 'Salvar'}
          </button>
          <button type="button" className="touch-btn-orange w-full" onClick={fechar}>
            Fechar
          </button>
        </form>
      </Modal>
      {composicaoProduto && (
        <ComboComposicaoModal
          open={!!composicaoProduto}
          onClose={() => setComposicaoProduto(null)}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ['operacao-produtos'] })}
          comboId={composicaoProduto.id}
          comboNome={composicaoProduto.nome}
          produtos={(produtos ?? [])
            .filter((produto) => produto.ativo && !produto.combo && produto.id !== composicaoProduto.id && !isChopeOperacao(produto))
            .map((produto) => ({
              id: produto.id,
              nome: produto.nome,
              categoria: categoriasCanonicas.find((categoria) => categoria.id === produto.categoriaPdvId)?.nome ?? produto.categoria,
              categoriaPdvId: produto.categoriaPdvId ?? null,
              precoUnit: produto.precoUnit,
            }))}
          usaCardapio={usaCardapio}
        />
      )}
      {opcionaisProduto && <ProdutoOpcionaisModal open={!!opcionaisProduto} onClose={() => setOpcionaisProduto(null)} produtoId={opcionaisProduto.id} produtoNome={opcionaisProduto.nome} baseUrl="/api/operacao/produtos" />}
        </>
      )}
    </div>
  );
}
