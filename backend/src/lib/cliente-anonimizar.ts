import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { normalizePhone } from './phone.js';
import { toNumber } from './utils.js';

/**
 * LGPD (TAP-227): o dono apaga os dados pessoais de um cliente e mantém as vendas.
 *
 * - Cadastro: nome vira "Cliente anonimizado"; telefone, e-mail, nascimento, observações
 *   e opt-in são apagados; o cadastro sai da lista (ativo = false).
 * - Comandas: continuam com itens, pagamentos e totais. Só o identificador que era o
 *   nome do cliente (comanda "por nome") troca para o nome neutro.
 * - Registro de transações (TransacaoLog) das comandas do cliente: nome, telefone e
 *   e-mail copiados no metadata e no snapshot viram neutros.
 *
 * Idempotente: chamar de novo não muda nada e responde `jaAnonimizado: true`.
 * A comparação com o dado antigo é feita em memória: o nome, o telefone e o e-mail
 * antigos nunca vão como parâmetro de SQL (a trilha funcional grava os parâmetros).
 */

export const NOME_CLIENTE_ANONIMIZADO = 'Cliente anonimizado';

export class ClienteAnonimizarError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'ClienteAnonimizarError';
    this.statusCode = statusCode;
  }
}

/** O que identifica a pessoa nos registros antigos (comparado só em memória). */
export interface AlvoAnonimizacao {
  clienteId: string;
  nome: string | null;
  telefone: string | null;
  email: string | null;
}

export interface ClienteAnonimizavel {
  nome: string;
  telefone: string | null;
  email: string | null;
  dataNascimento: Date | null;
  optInMarketing: boolean;
  optInEm: Date | null;
  observacoes: string | null;
  ativo: boolean;
}

/** Dados que o cadastro passa a ter depois da anonimização. */
export const DADOS_ANONIMIZADOS = {
  nome: NOME_CLIENTE_ANONIMIZADO,
  telefone: null,
  email: null,
  dataNascimento: null,
  optInMarketing: false,
  optInEm: null,
  observacoes: null,
  ativo: false,
} as const satisfies ClienteAnonimizavel;

export function isClienteAnonimizado(cliente: ClienteAnonimizavel): boolean {
  return cliente.nome === NOME_CLIENTE_ANONIMIZADO
    && !cliente.telefone
    && !cliente.email
    && !cliente.dataNascimento
    && !cliente.optInMarketing
    && !cliente.optInEm
    && !cliente.observacoes
    && !cliente.ativo;
}

/** Só texto com cara de telefone (dígitos e pontuação, 10 a 13 dígitos): ids e datas ficam de fora. */
function pareceTelefone(valor: string): boolean {
  if (!/^[\d\s()+\-.]+$/.test(valor.trim())) return false;
  const digitos = valor.replace(/\D/g, '').length;
  return digitos >= 10 && digitos <= 13;
}

const normalizarNome = (valor: string) => valor.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

/** Chaves que guardam o nome do cliente nos registros (snapshot da comanda, metadata). */
const CHAVES_DE_NOME = new Set(['nome', 'clienteNome', 'identificador', 'cliente']);
/** Campos pessoais do próprio cadastro quando ele aparece num snapshot. */
const CAMPOS_PESSOAIS_DO_CADASTRO = ['telefone', 'email', 'dataNascimento', 'observacoes', 'optInEm'] as const;

/**
 * Troca, num JSON qualquer, o nome, o telefone e o e-mail do cliente pelo neutro.
 * - nome: só em chaves de nome (`nome`, `clienteNome`, `identificador`, `cliente`) e
 *   só quando o valor é exatamente o nome antigo;
 * - telefone: qualquer texto cujos dígitos sejam o telefone antigo vira null;
 * - e-mail: qualquer texto igual ao e-mail antigo vira null;
 * - o próprio cadastro (objeto com `id` do cliente) perde todos os campos pessoais.
 */
export function anonimizarJson(valor: unknown, alvo: AlvoAnonimizacao): { valor: unknown; mudou: boolean } {
  const nomeAntigo = alvo.nome && alvo.nome !== NOME_CLIENTE_ANONIMIZADO ? normalizarNome(alvo.nome) : null;
  const telefoneAntigo = normalizePhone(alvo.telefone);
  const emailAntigo = alvo.email?.trim().toLowerCase() || null;
  let mudou = false;

  const texto = (chave: string | null, v: string): string | null => {
    if (nomeAntigo && chave && CHAVES_DE_NOME.has(chave) && normalizarNome(v) === nomeAntigo) {
      mudou = true;
      return NOME_CLIENTE_ANONIMIZADO;
    }
    if (telefoneAntigo && pareceTelefone(v) && normalizePhone(v) === telefoneAntigo) {
      mudou = true;
      return null;
    }
    if (emailAntigo && v.trim().toLowerCase() === emailAntigo) {
      mudou = true;
      return null;
    }
    return v;
  };

  const visitar = (chave: string | null, v: unknown): unknown => {
    if (typeof v === 'string') return texto(chave, v);
    if (Array.isArray(v)) return v.map((item) => visitar(chave, item));
    if (!v || typeof v !== 'object') return v;
    const objeto = v as Record<string, unknown>;
    const resultado: Record<string, unknown> = {};
    for (const [k, filho] of Object.entries(objeto)) resultado[k] = visitar(k, filho);
    if (objeto.id === alvo.clienteId) {
      if (typeof resultado.nome === 'string' && resultado.nome !== NOME_CLIENTE_ANONIMIZADO) {
        resultado.nome = NOME_CLIENTE_ANONIMIZADO;
        mudou = true;
      }
      for (const campo of CAMPOS_PESSOAIS_DO_CADASTRO) {
        if (resultado[campo] != null) {
          resultado[campo] = null;
          mudou = true;
        }
      }
      if (resultado.optInMarketing === true) {
        resultado.optInMarketing = false;
        mudou = true;
      }
    }
    return resultado;
  };

  const novo = visitar(null, valor);
  return { valor: mudou ? novo : valor, mudou };
}

export interface ResultadoAnonimizacao {
  clienteId: string;
  jaAnonimizado: boolean;
  /** Comandas do cliente (vendas) — todas continuam no banco. */
  comandasMantidas: number;
  /** Comandas "por nome" cujo identificador era o nome do cliente. */
  identificadoresTrocados: number;
  /** Linhas do registro de transações que tinham dado pessoal do cliente. */
  registrosLimpos: number;
}

type Db = Pick<Prisma.TransactionClient, 'cliente' | 'comanda' | 'contaReceber' | 'transacaoLog'>;

const LOTE = 500;

export async function anonimizarClienteNoBanco(
  db: Db,
  params: { cervejariaId: string; clienteId: string },
): Promise<ResultadoAnonimizacao> {
  const { cervejariaId, clienteId } = params;
  const cliente = await db.cliente.findFirst({
    where: { id: clienteId, cervejariaId },
    select: {
      id: true, nome: true, telefone: true, email: true, dataNascimento: true,
      optInMarketing: true, optInEm: true, observacoes: true, ativo: true, isSistema: true,
    },
  });
  if (!cliente) throw new ClienteAnonimizarError('Cliente não encontrado', 404);
  if (cliente.isSistema) throw new ClienteAnonimizarError('Cliente de sistema não pode ser anonimizado.', 409);

  const comandas = await db.comanda.findMany({
    where: { clienteId },
    select: { id: true, status: true, identificador: true },
  });

  if (isClienteAnonimizado(cliente)) {
    return { clienteId, jaAnonimizado: true, comandasMantidas: comandas.length, identificadoresTrocados: 0, registrosLimpos: 0 };
  }

  const abertas = comandas.filter((c) => c.status === 'ABERTA').length;
  if (abertas > 0) {
    throw new ClienteAnonimizarError(
      `Possui ${abertas} comanda${abertas === 1 ? '' : 's'} aberta${abertas === 1 ? '' : 's'}. Feche ou cancele antes de anonimizar.`,
      409,
    );
  }

  const contas = await db.contaReceber.findMany({
    where: { clienteId },
    select: { valorOriginal: true, pagamentos: { select: { valor: true } } },
  });
  const pendente = contas.reduce((soma, conta) => {
    const recebido = conta.pagamentos.reduce((s, p) => s + toNumber(p.valor), 0);
    return soma + Math.max(0, Math.round((toNumber(conta.valorOriginal) - recebido) * 100) / 100);
  }, 0);
  if (pendente > 0) {
    throw new ClienteAnonimizarError(
      `Possui R$ ${pendente.toFixed(2).replace('.', ',')} em conta pendente. Receba antes de anonimizar.`,
      409,
    );
  }

  const alvo: AlvoAnonimizacao = { clienteId, nome: cliente.nome, telefone: cliente.telefone, email: cliente.email };

  await db.cliente.update({ where: { id: clienteId }, data: { ...DADOS_ANONIMIZADOS } });

  const nomeAntigo = normalizarNome(cliente.nome);
  const porNome = comandas
    .filter((c) => c.identificador && normalizarNome(c.identificador) === nomeAntigo)
    .map((c) => c.id);
  let identificadoresTrocados = 0;
  for (let i = 0; i < porNome.length; i += LOTE) {
    const r = await db.comanda.updateMany({
      where: { id: { in: porNome.slice(i, i + LOTE) }, clienteId },
      data: { identificador: NOME_CLIENTE_ANONIMIZADO },
    });
    identificadoresTrocados += r.count;
  }

  const comandaIds = comandas.map((c) => c.id);
  let registrosLimpos = 0;
  const vistos = new Set<string>();
  const filtros: Prisma.TransacaoLogWhereInput[] = [
    { entidadeId: clienteId },
    { metadata: { path: ['clienteId'], equals: clienteId } },
  ];
  for (let i = 0; i < comandaIds.length; i += LOTE) filtros.push({ comandaId: { in: comandaIds.slice(i, i + LOTE) } });
  for (const filtro of filtros) {
    const registros = await db.transacaoLog.findMany({
      where: { cervejariaId, ...filtro },
      select: { id: true, metadata: true },
    });
    for (const registro of registros) {
      if (vistos.has(registro.id)) continue;
      vistos.add(registro.id);
      const { valor, mudou } = anonimizarJson(registro.metadata, alvo);
      if (!mudou) continue;
      await db.transacaoLog.update({ where: { id: registro.id }, data: { metadata: valor as Prisma.InputJsonValue } });
      registrosLimpos += 1;
    }
  }

  return { clienteId, jaAnonimizado: false, comandasMantidas: comandas.length, identificadoresTrocados, registrosLimpos };
}

export function anonimizarCliente(params: { cervejariaId: string; clienteId: string }): Promise<ResultadoAnonimizacao> {
  return prisma.$transaction((tx) => anonimizarClienteNoBanco(tx, params), { timeout: 120_000, maxWait: 10_000 });
}
