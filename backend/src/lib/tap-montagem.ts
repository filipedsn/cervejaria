import { prisma } from './prisma.js';
import { isChopeConfiguravelNaTapOperacao } from './produto-utils.js';
import { lockCaixaEmTx } from './operacao/caixa-lock.js';

const produtoInclude = {
  include: { precos: { orderBy: { volumeMl: 'asc' as const } } },
};

function mapTapComChope(
  tap: {
    id: string;
    numero: number;
    nome: string | null;
    trailerId: string | null;
    pontoVendaId?: string | null;
    ativo: boolean;
    produtoId: string | null;
    produto: Awaited<ReturnType<typeof loadTapsDoPontoVenda>>[number]['produto'];
  },
  montagem: { produtoId: string; produto: NonNullable<typeof tap.produto> } | undefined,
  modo: 'evento' | 'prevista',
) {
  const chopeCadastro = tap.produto ?? null;
  const chopeAtual =
    modo === 'evento'
      ? montagem?.produto ?? null
      : chopeCadastro;

  return {
    id: tap.id,
    numero: tap.numero,
    nome: tap.nome,
    trailerId: tap.trailerId,
    pontoVendaId: tap.pontoVendaId ?? null,
    ativo: tap.ativo,
    produtoId: tap.produtoId,
    chopeAtual,
    chopeCadastro,
    temMontagemAtiva: !!montagem,
    trocadoNoEvento: montagem ? montagem.produtoId !== tap.produtoId : false,
    montagemPrevista: modo === 'prevista',
  };
}

async function loadTapsDoPontoVenda(pontoVendaId: string, cervejariaId: string, opts?: { apenasAtivos?: boolean }) {
  return prisma.tap.findMany({
    where: { pontoVendaId, cervejariaId, ...(opts?.apenasAtivos !== false ? { ativo: true } : {}) },
    orderBy: { numero: 'asc' },
    include: { produto: produtoInclude },
  });
}

export async function hasUnmappedCanonicalTaps(cervejariaId: string) {
  return (await prisma.tap.count({ where: { cervejariaId, pontoVendaId: null } })) > 0;
}

/** Canonical Por Caixa mounts are scoped to the session and its PDV, without a Trailer lookup. */
export async function inicializarMontagemPdv(sessaoCaixaId: string, pontoVendaId: string, cervejariaId: string) {
  return prisma.$transaction(async (tx) => {
    const lockScope = await tx.sessaoCaixaOperacao.findUnique({ where: { id: sessaoCaixaId }, select: { cervejariaId: true, pontoVendaId: true, diaOperacional: true } });
    if (!lockScope?.pontoVendaId) return { criados: 0 };
    await lockCaixaEmTx(tx, lockScope.cervejariaId, lockScope.pontoVendaId, lockScope.diaOperacional);
    const sessao = await tx.sessaoCaixaOperacao.findFirst({ where: { id: sessaoCaixaId, cervejariaId, pontoVendaId, status: 'ABERTO' }, select: { id: true } });
    if (!sessao) return { criados: 0 };
    const taps = await tx.tap.findMany({ where: { pontoVendaId, cervejariaId, ativo: true }, select: { id: true, produtoId: true } });
    // Historical mounts record operator intent, including an explicitly removed mount.
    const history = await tx.tapMontagem.findMany({ where: { sessaoCaixaId }, select: { tapId: true } });
    const mounted = new Set(history.map((mount) => mount.tapId));
    const toCreate = taps.filter((tap) => tap.produtoId && !mounted.has(tap.id));
    if (!toCreate.length) return { criados: 0 };
    await tx.tapMontagem.createMany({ data: toCreate.map((tap) => ({ tapId: tap.id, produtoId: tap.produtoId!, sessaoCaixaId })), skipDuplicates: true });
    return { criados: toCreate.length };
  }, { maxWait: 15_000, timeout: 20_000 });
}

export async function listTapsComChopeAtualPdv(sessaoCaixaId: string, pontoVendaId: string, cervejariaId: string) {
  const [taps, montagens] = await Promise.all([
    loadTapsDoPontoVenda(pontoVendaId, cervejariaId, { apenasAtivos: false }),
    prisma.tapMontagem.findMany({ where: { sessaoCaixaId, encerradoEm: null }, include: { produto: produtoInclude } }),
  ]);
  const byTap = new Map(montagens.map((m) => [m.tapId, m]));
  return taps.map((tap) => mapTapComChope(tap, byTap.get(tap.id), 'evento'));
}

export async function posicionarChopeNoPdv(params: { sessaoCaixaId: string; pontoVendaId: string; tapId: string; produtoId: string; cervejariaId: string }) {
  const { sessaoCaixaId, pontoVendaId, tapId, produtoId, cervejariaId } = params;
  return prisma.$transaction(async (tx) => {
    const lockScope = await tx.sessaoCaixaOperacao.findUnique({ where: { id: sessaoCaixaId }, select: { cervejariaId: true, pontoVendaId: true, diaOperacional: true } });
    if (!lockScope?.pontoVendaId) return { error: 'Sessão de caixa inválida' as const };
    await lockCaixaEmTx(tx, lockScope.cervejariaId, lockScope.pontoVendaId, lockScope.diaOperacional);
    const sessao = await tx.sessaoCaixaOperacao.findFirst({ where: { id: sessaoCaixaId, cervejariaId, pontoVendaId, status: 'ABERTO' }, select: { id: true } });
    if (!sessao) return { error: 'Sessão de caixa inválida' as const };
    const tap = await tx.tap.findFirst({ where: { id: tapId, pontoVendaId, cervejariaId, ativo: true }, include: { produto: { select: { nome: true } } } });
    if (!tap) return { error: 'Tap não encontrado neste PDV' as const };
    const produto = await tx.produto.findFirst({ where: { id: produtoId, cervejariaId, pontoVendaId, ativo: true }, include: { precos: { select: { volumeMl: true } } } });
    if (!produto || !isChopeConfiguravelNaTapOperacao(produto)) return { error: 'Chope inválido para esta empresa' as const };
    const anterior = await tx.tapMontagem.findFirst({ where: { sessaoCaixaId, tapId, encerradoEm: null }, include: { produto: { select: { nome: true } } } });
    // Tap esvaziada neste turno: o anterior é "vazio", não o chope do cadastro.
    const esvaziada = !anterior && (await tx.tapMontagem.count({ where: { sessaoCaixaId, tapId } })) > 0;
    await tx.tapMontagem.updateMany({ where: { sessaoCaixaId, tapId, encerradoEm: null }, data: { encerradoEm: new Date() } });
    await tx.tapMontagem.create({ data: { tapId, produtoId, sessaoCaixaId } });
    return { ok: true as const, tapNumero: tap.numero, chopeAnterior: anterior?.produto.nome ?? (esvaziada ? null : tap.produto?.nome ?? null), chopeNovo: produto.nome };
  }, { maxWait: 15_000, timeout: 20_000 });
}

export async function removerChopeDoPdv(params: { sessaoCaixaId: string; pontoVendaId: string; tapId: string; cervejariaId: string }) {
  const { sessaoCaixaId, pontoVendaId, tapId, cervejariaId } = params;
  return prisma.$transaction(async (tx) => {
    const lockScope = await tx.sessaoCaixaOperacao.findUnique({ where: { id: sessaoCaixaId }, select: { cervejariaId: true, pontoVendaId: true, diaOperacional: true } });
    if (!lockScope?.pontoVendaId) return { error: 'Sessão de caixa inválida' as const };
    await lockCaixaEmTx(tx, lockScope.cervejariaId, lockScope.pontoVendaId, lockScope.diaOperacional);
    const sessao = await tx.sessaoCaixaOperacao.findFirst({ where: { id: sessaoCaixaId, cervejariaId, pontoVendaId, status: 'ABERTO' }, select: { id: true } });
    if (!sessao) return { error: 'Sessão de caixa inválida' as const };
    const tap = await tx.tap.findFirst({ where: { id: tapId, pontoVendaId, cervejariaId }, select: { numero: true } });
    if (!tap) return { error: 'Tap não encontrado neste PDV' as const };
    const updated = await tx.tapMontagem.updateMany({ where: { sessaoCaixaId, tapId, encerradoEm: null }, data: { encerradoEm: new Date() } });
    if (!updated.count) return { error: 'Este tap não possui chope montado no turno' as const };
    return { ok: true as const, tapNumero: tap.numero };
  }, { maxWait: 15_000, timeout: 20_000 });
}
