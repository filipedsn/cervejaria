import type { TransacaoTipo } from '@prisma/client';
import { brl, formatTransacaoDescricao } from '../transacao-log.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

/** Cliente (nome + telefone) a partir do metadata/payload da transação. */
export function extractClienteFromMeta(metadata: unknown): { nome?: string; telefone?: string } {
  const m = asRecord(metadata) ?? {};
  const fromTop = {
    nome: str(m.clienteNome) ?? str(m.nome),
    telefone: str(m.clienteTelefone) ?? str(m.telefone),
  };
  if (fromTop.nome || fromTop.telefone) return fromTop;

  const payload = asRecord(m.payload);
  const comanda = asRecord(payload?.comanda) ?? payload;
  const cliente = asRecord(comanda?.cliente);
  if (cliente) {
    return { nome: str(cliente.nome), telefone: str(cliente.telefone) };
  }
  return {};
}

function productNamesFromPayload(metadata: Record<string, unknown>): string[] {
  const names: string[] = [];
  const push = (n: unknown) => {
    const s = str(n);
    if (s && !names.includes(s)) names.push(s);
  };

  push(metadata.produtoNome);

  const payload = asRecord(metadata.payload);
  if (!payload) return names;

  const walkItens = (itens: unknown) => {
    if (!Array.isArray(itens)) return;
    for (const item of itens) {
      const row = asRecord(item);
      if (row) push(row.nome ?? row.produtoNome);
    }
  };

  walkItens(payload.itens);
  const comanda = asRecord(payload.comanda);
  if (comanda) {
    const pedidos = Array.isArray(comanda.pedidos) ? comanda.pedidos : [];
    for (const pedido of pedidos) {
      walkItens(asRecord(pedido)?.itens);
    }
  }
  const pedidoUnico = asRecord(payload.pedido);
  if (pedidoUnico) walkItens(pedidoUnico.itens);
  if (Array.isArray(payload.pedidos)) {
    for (const pedido of payload.pedidos) {
      walkItens(asRecord(pedido)?.itens);
    }
  }

  const request = asRecord(payload.request);
  if (request) push(request.produtoNome);

  const saldos = payload.saldos;
  if (Array.isArray(saldos)) {
    for (const saldo of saldos) {
      const row = asRecord(saldo);
      if (row) push(row.nome ?? row.produtoNome);
    }
  } else {
    const row = asRecord(saldos);
    if (row) push(row.nome ?? row.produtoNome);
  }

  return names;
}

/** Saldo do produto movimentado depois da movimentação (payload.saldos da resposta). */
function saldoDoProduto(m: Record<string, unknown>): number | undefined {
  const saldos = asRecord(m.payload)?.saldos;
  if (!Array.isArray(saldos)) return undefined;
  const row = saldos.map(asRecord).find((r) => r?.produtoId === m.produtoId);
  return typeof row?.quantidade === 'number' ? row.quantidade : undefined;
}

function clienteLabel(metadata: Record<string, unknown>): string | undefined {
  const c = extractClienteFromMeta(metadata);
  if (c.nome && c.telefone) return `${c.nome} / ${c.telefone}`;
  if (c.nome) return c.nome;
  if (c.telefone) return c.telefone;
  return undefined;
}

/**
 * Frase de negócio para o Kibana. Prefere o dado no payload já carregado
 * (resumoComanda) em vez do resumo fraco "Pedido operacao #?".
 */
const STATUS_PEDIDO_FRASE: Record<string, string> = {
  RECEBIDO: 'voltou para recebido',
  EM_PREPARO: 'em preparo',
  PRONTO: 'pronto',
  ENTREGUE: 'entregue',
  CANCELAMENTO_PENDENTE: 'com cancelamento solicitado',
  CANCELADO: 'cancelado',
};

export function formatSemanticFact(tipo: TransacaoTipo, metadata: unknown): string {
  const m = (metadata && typeof metadata === 'object' ? metadata : {}) as Record<string, unknown>;
  const cliente = clienteLabel(m);
  const produtos = productNamesFromPayload(m);
  const produto = produtos.length > 0 ? produtos.join(', ') : undefined;

  switch (tipo) {
    case 'KITCHEN_ORDER_CREATED':
    case 'COMANDA_ITEM_ADICIONADO':
    case 'PORTAL_PEDIDO_CRIADO':
      if (produto && cliente) return `Adicionado ${produto} à comanda de ${cliente}`;
      if (produto) return `Adicionado ${produto} à comanda`;
      break;
    case 'COMANDA_CRIADA':
      if (cliente) return `Abriu a comanda de ${cliente}`;
      break;
    case 'SALE_PAYMENT_RECORDED': {
      const pagamentos = Array.isArray(m.pagamentos) ? m.pagamentos : [];
      const primeiro = asRecord(pagamentos[0]);
      const forma = str(primeiro?.forma) ?? 'pagamento';
      const valor = typeof primeiro?.valor === 'number' ? primeiro.valor : undefined;
      const valorTxt = valor != null ? ` ${brl(valor)}` : '';
      if (cliente) return `Recebeu ${forma}${valorTxt} da comanda de ${cliente}`;
      break;
    }
    case 'INVENTORY_MOVEMENT': {
      const op = str(m.operacao) ?? 'movimento';
      // O produto movimentado vem em produtoNome; o payload traz os saldos de todo o estoque.
      const alvo = str(m.produtoNome) ?? produto;
      if (alvo) {
        if (m._errorMessage) return `Erro ao editar o estoque de ${alvo}: ${String(m._errorMessage)}`;
        const qtd = typeof m.quantidade === 'number' ? m.quantidade : undefined;
        const saldo = saldoDoProduto(m);
        const depois = saldo != null ? ` (saldo: ${saldo})` : '';
        if (op === 'entrada' && qtd != null) return `Entrada de ${qtd} no estoque de ${alvo}${depois}`;
        if (op === 'saida' && qtd != null) {
          const detalhes = [str(m.tipo)?.toLocaleLowerCase('pt-BR').replaceAll('_', ' '), saldo != null ? `saldo: ${saldo}` : undefined].filter(Boolean);
          return `Saída de ${qtd} do estoque de ${alvo}${detalhes.length ? ` (${detalhes.join('; ')})` : ''}`;
        }
        if (op === 'ajuste' && typeof m.quantidadeNova === 'number') return `Estoque de ${alvo} ajustado para ${m.quantidadeNova}`;
        return `Estoque ${op} de ${alvo}`;
      }
      break;
    }
    case 'KITCHEN_ORDER_STATUS_CHANGED': {
      const payload = asRecord(m.payload);
      const numero = payload?.numero;
      const comandaNumero = asRecord(payload?.comanda)?.numero;
      const status = str(m.status);
      const situacao = status ? STATUS_PEDIDO_FRASE[status] : undefined;
      if (numero != null && situacao) {
        const local = str(m.estacao) === 'BAR' ? 'no bar' : 'na cozinha';
        return `Pedido nº ${String(numero)}${comandaNumero != null ? ` da comanda nº ${String(comandaNumero)}` : ''} ${situacao} ${local}`;
      }
      break;
    }
    case 'COMANDA_CANCELADA':
      if (cliente) return `Cancelou a comanda de ${cliente}`;
      break;
    case 'COMANDA_FECHADA':
      if (cliente) return `Fechou a comanda de ${cliente}`;
      break;
    default:
      break;
  }

  return formatTransacaoDescricao(tipo, metadata);
}
