import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  assertCaixaAberto,
  assertSemPedidosCozinhaPendentes,
  CAIXA_FECHADO,
  CAIXA_INDISPONIVEL_CODES,
  CAIXA_NAO_HABILITADO,
  CaixaInvalidoError,
  calcularEsperadoDinheiroGaveta,
  PONTO_VENDA_NAO_ENCONTRADO,
  escopoComandasDoTurno,
  planoCorrecaoMovimento,
  resolveCashRegisterCapability,
  resumirFiadoDoTurno,
  totalPendenteContasReceber,
  totaisMovimentos,
  totaisPorForma,
} from './caixa.js';
import { centavos, reais, resolverPagamentos } from './venda.js';
import { DomainError } from '../domain-error.js';

const FORMAS = ['DINHEIRO', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO'] as const;

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

describe('caixa operacao (property-based)', () => {
  it('calcula somente o saldo ainda não recebido das contas originadas no turno', () => {
    assert.equal(totalPendenteContasReceber([
      { valorOriginal: 70, pagamentos: [{ valor: 25 }] },
      { valorOriginal: 30, pagamentos: [{ valor: 30 }] },
      { valorOriginal: 10, pagamentos: [{ valor: 12 }] },
    ]), 45);
  });

  it('resume o fiado do turno separando quitações no turno e depois dele', () => {
    assert.deepEqual(resumirFiadoDoTurno([
      { valorOriginal: 344, recebimentos: [{ valor: 344, nesteTurno: false }] },
      { valorOriginal: 70.1, recebimentos: [{ valor: 20.05, nesteTurno: true }, { valor: 10, nesteTurno: false }] },
      { valorOriginal: 15, recebimentos: [] },
    ]), {
      fiadoVendido: 429.1,
      fiadoQuitadoNoTurno: 20.05,
      fiadoQuitadoDepois: 354,
    });
  });

  it('relatório usa vínculos explícitos e mantém legado sem vínculo identificado pela janela', () => {
    const base = {
      id: 'sessao-1',
      diaOperacional: new Date('2026-10-12T00:00:00.000Z'),
      abertoEm: new Date('2026-10-12T11:56:47.591Z'),
      fechadoEm: new Date('2026-10-12T23:35:01.150Z'),
    };
    assert.deepEqual(escopoComandasDoTurno({ ...base, tipoEncerramento: 'ADMINISTRATIVO' }), {
      sessaoCaixaRealizacaoId: 'sessao-1',
    });
    for (const tipoEncerramento of ['FINANCEIRO', null]) {
      assert.deepEqual(escopoComandasDoTurno({ ...base, tipoEncerramento }), {
        OR: [
          { sessaoCaixaRealizacaoId: 'sessao-1' },
          {
            AND: [
              { sessaoCaixaRealizacaoId: null },
              { diaOperacional: base.diaOperacional },
              { fechadaEm: { gte: base.abertoEm, lte: base.fechadoEm } },
            ],
          },
        ],
      });
    }
  });

  it('resolve a capacidade por unidade: explícito vence fallback, NULL preserva legado', () => {
    assert.equal(resolveCashRegisterCapability({ pontoVendaAtivo: true, operationMode: 'CAIXA' }), true);
    assert.equal(resolveCashRegisterCapability({ pontoVendaAtivo: true, operationMode: 'EVENTO' }), false);
  });

  it('não permite que unidade inativa herde ou habilite caixa', () => {
    assert.equal(resolveCashRegisterCapability({ pontoVendaAtivo: false, operationMode: 'CAIXA' }), false);
  });

  it('mantém decisões independentes entre unidades e tenants', () => {
    const tenantA = [
      resolveCashRegisterCapability({ pontoVendaAtivo: true, operationMode: 'CAIXA' }),
      resolveCashRegisterCapability({ pontoVendaAtivo: true, operationMode: 'CAIXA' }),
    ];
    const tenantB = resolveCashRegisterCapability({ pontoVendaAtivo: true, operationMode: 'EVENTO' });
    assert.deepEqual(tenantA, [true, true]);
    assert.equal(tenantB, false);
  });

  it('não confunde capacidade da unidade com sessão de caixa aberta', async () => {
    const semSessao = {
      pontoVenda: {
        findFirst: async () => ({
          ativo: true,
          usaCaixa: true,
          cervejaria: { configuracaoOperacao: { ativo: false } },
        }),
      },
      sessaoCaixaOperacao: { findMany: async () => [] },
    };
    await assert.rejects(
      assertCaixaAberto('tenant-a', 'unidade-a', new Date('2026-09-14'), semSessao as never, async () => ({ operationMode: 'CAIXA' }) as never),
      /Abra o caixa antes de registrar vendas/,
    );

    const explicitamenteDesabilitada = {
      pontoVenda: {
        findFirst: async () => ({
          ativo: true,
          usaCaixa: false,
          cervejaria: { configuracaoOperacao: { ativo: true } },
        }),
      },
      sessaoCaixaOperacao: { findMany: async () => [{ status: 'ABERTO' }] },
    };
    await assert.rejects(
      assertCaixaAberto(
        'tenant-a',
        'unidade-b',
        new Date('2026-09-14'),
        explicitamenteDesabilitada as never,
        async () => ({ operationMode: 'EVENTO' }) as never,
      ),
      /Caixa não habilitado para este ponto de venda/,
    );
  });

  it('TAP-230: caixa indisponível sai com código (o portal decide pelo código, não pelo texto)', async () => {
    const perfilCaixa = async () => ({ operationMode: 'CAIXA' }) as never;
    const casos = [
      {
        db: { pontoVenda: { findFirst: async () => null }, sessaoCaixaOperacao: { findMany: async () => [] } },
        perfil: perfilCaixa,
        codigo: PONTO_VENDA_NAO_ENCONTRADO,
        mensagem: 'Ponto de venda não encontrado',
      },
      {
        db: { pontoVenda: { findFirst: async () => ({ ativo: true }) }, sessaoCaixaOperacao: { findMany: async () => [] } },
        perfil: async () => ({ operationMode: 'EVENTO' }) as never,
        codigo: CAIXA_NAO_HABILITADO,
        mensagem: 'Caixa não habilitado para este ponto de venda',
      },
      {
        db: { pontoVenda: { findFirst: async () => ({ ativo: true }) }, sessaoCaixaOperacao: { findMany: async () => [] } },
        perfil: perfilCaixa,
        codigo: CAIXA_FECHADO,
        mensagem: 'Abra o caixa antes de registrar vendas',
      },
    ];
    for (const caso of casos) {
      await assert.rejects(assertCaixaAberto('tenant-a', 'unidade-a', new Date('2026-09-14'), caso.db as never, caso.perfil), (err: unknown) => {
        assert.ok(err instanceof CaixaInvalidoError);
        assert.ok(err instanceof DomainError);
        assert.equal(err.code, caso.codigo);
        assert.equal(err.statusCode, 400);
        assert.equal(err.message, caso.mensagem);
        assert.ok(CAIXA_INDISPONIVEL_CODES.has(err.code));
        return true;
      });
    }
    // Outras recusas de caixa não viram "estamos fechados" no portal.
    assert.equal(CAIXA_INDISPONIVEL_CODES.has(new CaixaInvalidoError('O caixa deste ponto já está aberto').code), false);
    assert.equal(new CaixaInvalidoError('Turno não encontrado', 404).statusCode, 404);
  });

  it('totaisPorForma: soma das formas = totalVendas', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            forma: fc.constantFrom(...FORMAS),
            cents: fc.integer({ min: 0, max: 500_000 }),
          }),
          { minLength: 0, maxLength: 30 },
        ),
        (linhas) => {
          const pagamentos = linhas.map((l) => ({ forma: l.forma, valor: l.cents / 100 }));
          const totais = totaisPorForma(pagamentos);
          const soma =
            totais.dinheiro + totais.pix + totais.cartaoDebito + totais.cartaoCredito;
          assert.equal(roundMoney(soma), totais.totalVendas);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('calcularEsperadoDinheiroGaveta é linear em centavos', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 500_000 }),
        fc.integer({ min: 0, max: 200_000 }),
        fc.integer({ min: 0, max: 200_000 }),
        (trocoC, entradasC, suprC, sangC) => {
          const esperado = calcularEsperadoDinheiroGaveta({
            trocoInicial: trocoC / 100,
            entradasDinheiro: entradasC / 100,
            suprimentos: suprC / 100,
            sangrias: sangC / 100,
          });
          const manual = reais(trocoC + entradasC + suprC - sangC);
          assert.equal(esperado, manual);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('totaisMovimentos acumula sangrias e suprimentos', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            tipo: fc.constantFrom('SANGRIA' as const, 'SUPRIMENTO' as const),
            cents: fc.integer({ min: 1, max: 50_000 }),
          }),
          { minLength: 0, maxLength: 20 },
        ),
        (movs) => {
          const movimentos = movs.map((m) => ({ tipo: m.tipo, valor: m.cents / 100 }));
          const { sangrias, suprimentos } = totaisMovimentos(movimentos);
          const sangC = movs.filter((m) => m.tipo === 'SANGRIA').reduce((s, m) => s + m.cents, 0);
          const suprC = movs.filter((m) => m.tipo === 'SUPRIMENTO').reduce((s, m) => s + m.cents, 0);
          assert.equal(sangrias, reais(sangC));
          assert.equal(suprimentos, reais(suprC));
        },
      ),
      { numRuns: 150 },
    );
  });

  it('correção compensa exatamente o original e mantém somente o novo valor no saldo', () => {
    for (const tipo of ['SANGRIA', 'SUPRIMENTO'] as const) {
      const plano = planoCorrecaoMovimento({ tipo, valorOriginal: 150, valorCorrigido: 15 });
      const antes = totaisMovimentos([{ tipo, valor: 150 }]);
      const depois = totaisMovimentos([
        { tipo, valor: 150 },
        plano.estorno,
        plano.substituicao,
      ]);
      assert.equal(tipo === 'SANGRIA' ? antes.sangrias : antes.suprimentos, 150);
      const impactoOriginal = antes.suprimentos - antes.sangrias;
      const impactoCorrigido = depois.suprimentos - depois.sangrias;
      assert.equal(impactoOriginal, tipo === 'SUPRIMENTO' ? 150 : -150);
      assert.equal(impactoCorrigido, tipo === 'SUPRIMENTO' ? 15 : -15);
    }
  });

  it('resolverPagamentos: troco = recebido − valor quando soma bate', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 50_000 }),
        fc.integer({ min: 0, max: 20_000 }),
        (devidoC, extraC) => {
          const devido = devidoC / 100;
          const recebido = (devidoC + extraC) / 100;
          const resolved = resolverPagamentos(
            [{ forma: 'DINHEIRO', valor: devido, valorRecebido: recebido }],
            devidoC,
          );
          assert.equal(resolved[0]!.troco, reais(extraC));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('bloqueia fechamento quando há pedidos pendentes na cozinha', async () => {
    const db = {
      pedidoOperacao: {
        count: async () => 2,
      },
    };
    await assert.rejects(
      () => assertSemPedidosCozinhaPendentes('c1', 'pdv1', db as never),
      (err: unknown) =>
        err instanceof CaixaInvalidoError
        && err.statusCode === 409
        && /2 pedidos pendentes na cozinha/.test(err.message),
    );
  });

  it('permite fechamento quando a cozinha está vazia', async () => {
    const db = {
      pedidoOperacao: {
        count: async () => 0,
      },
    };
    await assert.doesNotReject(() => assertSemPedidosCozinhaPendentes('c1', 'pdv1', db as never));
  });

  it('resolverPagamentos rejeita soma divergente do devido', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 50_000 }),
        fc.integer({ min: 1, max: 5000 }),
        (devidoC, deltaC) => {
          const pagoC = devidoC - deltaC;
          if (pagoC <= 0) return;
          assert.throws(() =>
            resolverPagamentos([{ forma: 'PIX', valor: pagoC / 100 }], devidoC),
          );
        },
      ),
      { numRuns: 150 },
    );
  });
});
