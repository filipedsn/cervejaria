import type { PrismaClient } from '@prisma/client';

/**
 * TAP-221 — limpeza das chaves de idempotência antigas (PortalPedidoOperacaoRequest).
 *
 * A chave só protege contra o reenvio do mesmo pedido (rede instável, clique
 * duplo, nova tentativa do aparelho). Depois de 30 dias não há reenvio legítimo,
 * e a linha só ocupa espaço. A rotina apaga em lotes, para nunca segurar a
 * tabela por muito tempo. A tabela também guarda as chaves da venda avulsa e da
 * cobrança (TAP-213); o mesmo corte vale para elas.
 */
export const DIAS_RETENCAO_IDEMPOTENCIA = 30;
export const LOTE_LIMPEZA_IDEMPOTENCIA = 500;
export const MAX_LOTES_LIMPEZA_IDEMPOTENCIA = 40;
export const INTERVALO_LIMPEZA_IDEMPOTENCIA_MS = 24 * 60 * 60 * 1000;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Instante de corte: linhas criadas antes dele podem sair. */
export function corteIdempotencia(agora: Date, dias = DIAS_RETENCAO_IDEMPOTENCIA): Date {
  if (!Number.isInteger(dias) || dias < 1) throw new Error('A retenção das chaves de idempotência precisa ser de pelo menos 1 dia');
  return new Date(agora.getTime() - dias * DIA_MS);
}

/** Só a linha estritamente mais antiga que o corte sai. */
export function chaveIdempotenciaExpirada(createdAt: Date, corte: Date): boolean {
  return createdAt.getTime() < corte.getTime();
}

type ClienteLimpeza = Pick<PrismaClient, 'portalPedidoOperacaoRequest'>;

export type ResultadoLimpezaIdempotencia = { corte: string; apagadas: number; lotes: number; restamAntigas: boolean };

export async function limparChavesIdempotenciaAntigas(
  client: ClienteLimpeza,
  opcoes: { agora?: Date; dias?: number; lote?: number; maxLotes?: number } = {},
): Promise<ResultadoLimpezaIdempotencia> {
  const corte = corteIdempotencia(opcoes.agora ?? new Date(), opcoes.dias);
  const lote = opcoes.lote ?? LOTE_LIMPEZA_IDEMPOTENCIA;
  const maxLotes = opcoes.maxLotes ?? MAX_LOTES_LIMPEZA_IDEMPOTENCIA;
  let apagadas = 0;
  let lotes = 0;
  while (lotes < maxLotes) {
    const chaves = await client.portalPedidoOperacaoRequest.findMany({
      where: { createdAt: { lt: corte } },
      select: { idempotencyKey: true },
      orderBy: { createdAt: 'asc' },
      take: lote,
    });
    if (chaves.length === 0) return { corte: corte.toISOString(), apagadas, lotes, restamAntigas: false };
    // Repete o corte no delete: uma chave que mudou de data entre as duas consultas fica.
    const { count } = await client.portalPedidoOperacaoRequest.deleteMany({
      where: { idempotencyKey: { in: chaves.map((c) => c.idempotencyKey) }, createdAt: { lt: corte } },
    });
    apagadas += count;
    lotes += 1;
    if (chaves.length < lote) return { corte: corte.toISOString(), apagadas, lotes, restamAntigas: false };
  }
  return { corte: corte.toISOString(), apagadas, lotes, restamAntigas: true };
}
