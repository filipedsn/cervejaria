import { useQuery } from '@tanstack/react-query';
import { api, formatCurrency } from '../../lib/api';
import { FORMAS_PAGAMENTO, rotuloComanda, rotuloStatusPedido, type ComandaOperacao, type StatusPedido } from '../../lib/operacao';
import { Modal } from '../Modal';

interface ItemEspelho {
  id: string;
  nome: string | null;
  quantidade: number;
  volumeMl: number;
  tapId?: string | null;
  precoUnit: number;
  subtotal: number;
  canceladoEm?: string | null;
  cancelamentoPendenteEm?: string | null;
  opcionais?: Array<{ nome: string; precoAdicional: number; quantidade: number }>;
  cancelamentosEntregue?: Array<{ quantidade: number; valorRetirado: number; createdAt: string }>;
}

interface ComandaEspelhoTurno extends ComandaOperacao {
  pontoVenda?: { id: string; nome: string } | null;
  turno?: { id: string; abertoEm: string; fechadoEm: string } | null;
  contextoTurno?: 'VINCULO_CONFIRMADO' | 'HISTORICO_SEM_VINCULO_CONFIAVEL' | 'CANCELAMENTO_TURNO' | 'RECEBIMENTO_DIVIDA_ANTERIOR';
  sessaoOrigemId?: string | null;
  agendamento?: { nome: string; data: string; horaInicio: string; horaFim: string | null; agendaNome: string | null } | null;
  pagamentos: Array<ComandaOperacao['pagamentos'][number] & {
    sessaoCaixaId: string | null;
    classificacaoTurno: 'NESTE_TURNO' | 'DEPOIS_DO_TURNO' | 'CONTEXTO_NAO_REGISTRADO';
  }>;
  itensSemPedido: ItemEspelho[];
}

function dataHora(value: string | null | undefined): string {
  if (!value) return 'Não registrado';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Não registrado' : parsed.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function dataLocal(value: string | null | undefined): string {
  if (!value) return 'Não registrado';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Não registrado' : parsed.toLocaleDateString('pt-BR');
}

function formaPagamento(forma: string): string {
  return FORMAS_PAGAMENTO.find((item) => item.valor === forma)?.label ?? forma;
}

function statusComanda(status: string): string {
  if (status === 'FECHADA') return 'Fechada';
  if (status === 'CANCELADA') return 'Cancelada';
  if (status === 'ABERTA') return 'Aberta';
  return status;
}

const TIPO_COMANDA: Record<string, string> = { APELIDO: 'Nome', MESA: 'Mesa', FICHA: 'Ficha' };

// O turno já fechou: "Na fila", o rótulo da cozinha, enganaria aqui.
const situacaoPedido = (status: StatusPedido) => (status === 'RECEBIDO' ? 'Recebido' : rotuloStatusPedido(status));

function LinhaItem({ item, cancelado = false }: { item: ItemEspelho; cancelado?: boolean }) {
  const adicionais = item.opcionais ?? [];
  const valorAdicionais = adicionais.reduce((sum, adicional) => sum + adicional.precoAdicional * adicional.quantidade, 0);
  const precoBaseSnapshot = item.precoUnit - valorAdicionais;
  return (
    <div className="turno-linha items-start">
      <div className="min-w-0">
        <p className="break-words">{item.nome || 'Nome não registrado'}{cancelado && <span className="turno-selo turno-selo-erro ml-2">Cancelado</span>}</p>
        <p className="turno-detalhe">
          {item.quantidade} un.
          {item.volumeMl > 0 ? ` · ${item.volumeMl} ml` : ''}
          {` · Unitário ${formatCurrency(precoBaseSnapshot)}`}
        </p>
        {adicionais.map((adicional, index) => (
          <p key={`${adicional.nome}:${index}`} className="turno-detalhe">
            Adicional: {adicional.nome}{adicional.quantidade > 1 ? ` × ${adicional.quantidade}` : ''} · {formatCurrency(adicional.precoAdicional * adicional.quantidade)}
          </p>
        ))}
        {item.cancelamentoPendenteEm && <p className="turno-detalhe turno-detalhe-atencao">Cancelamento pendente registrado em {dataHora(item.cancelamentoPendenteEm)}</p>}
      </div>
      <p className="turno-valor font-bold">{formatCurrency(item.subtotal)}</p>
    </div>
  );
}

function Campo({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function Valor({ label, value, destaque = false }: { label: string; value: number; destaque?: boolean }) {
  return <div className={`turno-linha ${destaque ? 'font-bold' : ''}`}><dt>{label}</dt><dd className="turno-valor">{formatCurrency(value)}</dd></div>;
}

export function ComandaEspelhoTurnoModal({
  comandaId,
  pontoVendaId,
  sessaoCaixaId,
  contexto = 'VENDA',
  onClose,
}: {
  comandaId: string;
  pontoVendaId: string;
  sessaoCaixaId: string;
  contexto?: 'VENDA' | 'CANCELAMENTO_TURNO' | 'RECEBIMENTO_DIVIDA_ANTERIOR';
  onClose: () => void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['operacao-comanda-espelho-turno', sessaoCaixaId, pontoVendaId, comandaId, contexto],
    queryFn: () => api.get<ComandaEspelhoTurno>(
      `/api/operacao/comandas/${encodeURIComponent(comandaId)}/espelho-turno?${new URLSearchParams({ pontoVendaId, sessaoCaixaId, contexto })}`,
    ),
    retry: false,
  });

  const ativo = (item: ItemEspelho) => !item.canceladoEm;
  const formatarItem = (item: ComandaOperacao['pedidos'][number]['itens'][number]): ItemEspelho => ({
    ...item,
    nome: item.nome || null,
    precoUnit: item.precoUnit,
    subtotal: item.subtotal,
  });
  const totalRecebido = data?.pagamentos.reduce((sum, pagamento) => sum + pagamento.valor, 0) ?? 0;
  const itensCancelados = data?.pedidos.flatMap((pedido) => pedido.itens.map(formatarItem).filter((item) => !ativo(item))) ?? [];
  const canceladosSemPedido = data?.itensSemPedido.filter((item) => !ativo(item)) ?? [];
  const itensAvulsosAtivos = data?.itensSemPedido.filter(ativo) ?? [];
  const cancelamentosParciais = [
    ...(data?.itensSemPedido ?? []).filter(ativo).flatMap((item) => (item.cancelamentosEntregue ?? []).map((cancelamento) => ({ ...cancelamento, nome: item.nome, volumeMl: item.volumeMl }))),
    ...(data?.pedidos.flatMap((pedido) => pedido.itens.map(formatarItem).filter(ativo)) ?? []).flatMap((item) => (item.cancelamentosEntregue ?? []).map((cancelamento) => ({ ...cancelamento, nome: item.nome, volumeMl: item.volumeMl }))),
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title="Espelho da comanda"
      hideHeaderClose
      closeOnBackdrop={false}
      wide
      footer={<button type="button" className="touch-btn-secondary min-h-12 w-full" onClick={onClose}>Fechar</button>}
    >
      {isLoading ? (
        <p className="py-8 text-center text-sm text-ink-faint" role="status">Carregando comanda…</p>
      ) : isError || !data ? (
        <div className="py-8 text-center" role="alert">
          <p className="font-semibold">Não foi possível consultar esta comanda.</p>
          <p className="mt-1 text-sm text-ink-faint">O registro pode estar indisponível ou não pertencer a este turno.</p>
        </div>
      ) : (
        <div className="space-y-5 pb-1">
          <section className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words text-lg font-bold leading-tight">{rotuloComanda(data) || 'Comanda sem identificação'}</h3>
                <p className="text-sm text-ink-muted">{data.numero != null ? `Nº ${data.numero}` : 'Número não registrado'}</p>
              </div>
              <span className={`turno-selo ${data.status === 'FECHADA' ? 'turno-selo-ok' : data.status === 'CANCELADA' ? 'turno-selo-erro' : ''}`}>{statusComanda(data.status)}</span>
            </div>
            {data.contextoTurno === 'CANCELAMENTO_TURNO' && (
              <p className="turno-aviso turno-aviso-erro">
                Comanda cancelada com vínculo explícito ao turno. Não entra nos indicadores nem nos totais de vendas.
              </p>
            )}
            {data.contextoTurno === 'RECEBIMENTO_DIVIDA_ANTERIOR' && (
              <p className="turno-aviso turno-aviso-info">
                Comanda de período anterior, aberta aqui porque há um pagamento de dívida registrado neste turno. O recebimento não a transforma em venda originada neste caixa.
              </p>
            )}
            <dl className="turno-dados">
              <Campo label="Tipo" value={data.tipo === 'AVULSA' ? 'Venda avulsa' : `Comanda · ${TIPO_COMANDA[data.tipo] ?? data.tipo}`} />
              <Campo label="Cliente" value={data.cliente?.nome ?? 'Não registrado'} />
              <Campo label="PDV" value={data.pontoVenda?.nome ?? 'Não registrado'} />
              <Campo label="Aberta em" value={dataHora(data.createdAt)} />
              <Campo label="Fechada em" value={dataHora(data.fechadaEm)} />
              <Campo label="Turno" value={data.turno ? `${dataHora(data.turno.abertoEm)} – ${dataHora(data.turno.fechadoEm)}` : 'Não registrado'} />
              <Campo label="Agendamento" value={data.agendamento ? `${data.agendamento.nome} · ${dataLocal(data.agendamento.data)} · ${data.agendamento.horaInicio}${data.agendamento.horaFim ? `–${data.agendamento.horaFim}` : ''}${data.agendamento.agendaNome ? ` · ${data.agendamento.agendaNome}` : ''}` : 'Não registrado'} />
            </dl>
          </section>

          <section className="space-y-2">
            <h3 className="turno-titulo">Itens registrados</h3>
            {itensAvulsosAtivos.length > 0 && <div className="turno-cartao turno-lista">{itensAvulsosAtivos.map((item) => <LinhaItem key={item.id} item={item} />)}</div>}
            {data.pedidos.map((pedido) => {
              const ativos = pedido.itens.map(formatarItem).filter(ativo);
              return ativos.length > 0 ? (
                <div key={pedido.id} className="space-y-1">
                  <p className="turno-nota">Pedido {pedido.numero} · {situacaoPedido(pedido.status)}</p>
                  <div className="turno-cartao turno-lista">{ativos.map((item) => <LinhaItem key={item.id} item={item} />)}</div>
                </div>
              ) : null;
            })}
            {itensAvulsosAtivos.length === 0 && data.pedidos.every((pedido) => pedido.itens.every((item) => !ativo(formatarItem(item)))) && itensCancelados.length + canceladosSemPedido.length === 0 && <p className="turno-vazio">Nenhum item registrado.</p>}
            {(itensCancelados.length > 0 || canceladosSemPedido.length > 0 || cancelamentosParciais.length > 0) && (
              <div className="space-y-2 pt-2">
                <h4 className="turno-titulo text-danger">Itens cancelados (fora do total líquido)</h4>
                <div className="turno-cartao turno-lista">
                  {[...canceladosSemPedido, ...itensCancelados].map((item) => <LinhaItem key={`cancelado:${item.id}`} item={item} cancelado />)}
                  {cancelamentosParciais.map((cancelamento, index) => (
                    <div key={`cancelamento-parcial:${cancelamento.createdAt}:${index}`} className="turno-linha items-start">
                      <div className="min-w-0">
                        <p className="break-words">{cancelamento.nome || 'Nome não registrado'}<span className="turno-selo turno-selo-erro ml-2">Cancelamento parcial</span></p>
                        <p className="turno-detalhe">{cancelamento.quantidade} un.{cancelamento.volumeMl > 0 ? ` · ${cancelamento.volumeMl} ml` : ''} · {dataHora(cancelamento.createdAt)}</p>
                      </div>
                      <p className="turno-valor font-bold">{formatCurrency(cancelamento.valorRetirado)}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="turno-titulo">Resumo financeiro</h3>
            <dl className="turno-cartao turno-lista">
              <Valor label="Subtotal" value={data.subtotal} />
              <Valor label="Descontos" value={data.desconto} />
              <Valor label="Total líquido" value={data.total} destaque />
              <Valor label="Recebido" value={totalRecebido} />
              <Valor label="Saldo pendente" value={data.valorEmAberto} />
            </dl>
          </section>

          <section className="space-y-2">
            <h3 className="turno-titulo">Pagamentos</h3>
            {data.pagamentos.length === 0 ? <p className="turno-vazio">Sem pagamento registrado</p> : (
              <div className="turno-cartao turno-lista">
                {data.pagamentos.map((pagamento) => {
                  const classificacao = pagamento.classificacaoTurno === 'NESTE_TURNO'
                    ? 'Recebido neste turno'
                    : pagamento.classificacaoTurno === 'DEPOIS_DO_TURNO'
                      ? 'Recebido depois do turno'
                      : 'Contexto do caixa não registrado';
                  return (
                    <div key={pagamento.id} className="turno-linha items-start">
                      <div className="min-w-0"><p>{formaPagamento(pagamento.forma)}</p><p className="turno-detalhe">{dataHora(pagamento.pagoEm)} · {classificacao}</p></div>
                      <p className="turno-valor font-bold">{formatCurrency(pagamento.valor)}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
