import { entrarComo, expect, test, type Page, type Respostas } from './support/telas';

/** Madrugada de 10/10: o caixa aberto às 23h55 do dia 9 continua sendo o turno do dia 9. */
const AGORA = new Date('2026-10-10T01:30:00-03:00');
const NOITE = { id: 'turno-noite', diaOperacional: '2026-10-09', abertoEm: '2026-10-09T23:55:00-03:00' };
const SEGUINTE = { id: 'turno-seguinte', diaOperacional: '2026-10-10', abertoEm: '2026-10-10T10:00:00-03:00' };

function linhas(respostas: Respostas, status: 'ABERTA' | 'FECHADA', itens: Array<{ nome: string; total: number; tipo?: string }>) {
  const real = respostas.de<any[]>('GET', '/api/operacao/comandas', undefined, (lista) => lista.length > 0 && lista.every((c: any) => c.status === status) && (status === 'ABERTA' || lista.some((c: any) => c.pagamentos.length)))
    .find((comanda) => status === 'ABERTA' || comanda.pagamentos.length);
  return itens.map(({ nome, total, tipo = 'APELIDO' }, indice) => ({
    ...real, id: `${status}-${indice}-${nome}`, tipo, identificador: nome, cliente: null, subtotal: total, desconto: 0, total,
    valorEmAberto: status === 'ABERTA' ? total : 0, pedidos: [],
    pagamentos: real.pagamentos.slice(0, 1).map((pagamento: any) => ({ ...pagamento, id: `pag-${nome}`, forma: 'PIX', valor: total })),
  }));
}

async function simularTurnos(page: Page, respostas: Respostas, opcoes: { falharComandas?: boolean } = {}) {
  let turno = NOITE;
  const abertas: Record<string, unknown[]> = {
    [NOITE.id]: linhas(respostas, 'ABERTA', [{ nome: 'Mesa da noite', total: 25 }]),
    [SEGUINTE.id]: linhas(respostas, 'ABERTA', [{ nome: 'Mesa do novo turno', total: 12 }]),
  };
  const fechadas: Record<string, unknown[]> = {
    [NOITE.id]: linhas(respostas, 'FECHADA', [
      { nome: 'PIX 136', total: 136 }, { nome: 'PIX 111', total: 111 }, { nome: 'PIX 235', total: 235 }, { nome: 'PIX 121', total: 121 },
      { nome: 'Venda avulsa de teste', total: 20, tipo: 'AVULSA' },
    ]),
    [SEGUINTE.id]: [],
  };
  await page.clock.install({ time: AGORA });
  await entrarComo(page, respostas, 'DONO', { contexto: { quantidadeMesas: 0 } });
  await page.route('**/api/operacao/caixa?*', (route) => route.fulfill({ json: respostas.caixaAberto({ diaOperacional: turno.diaOperacional, sessao: turno, comandasAbertas: 1 }) }));
  await page.route('**/api/operacao/comandas?*', (route) => {
    const filtros = new URL(route.request().url()).searchParams;
    if (opcoes.falharComandas) return route.fulfill({ status: 503, json: { error: 'Serviço indisponível' } });
    // Cada turno só responde com as comandas dele: se a tela pedir outro turno (ou nenhum), o teste acusa.
    const doTurno = (filtros.get('status') === 'ABERTA' ? abertas : fechadas)[filtros.get('sessaoCaixaId') ?? ''];
    expect(doTurno, `a lista precisa ser pedida por turno (veio ${filtros.get('sessaoCaixaId')})`).toBeDefined();
    return route.fulfill({ json: doTurno });
  });
  return { passarParaOTurnoSeguinte: () => { turno = SEGUINTE; } };
}

const indicador = (page: Page, nome: string) => page.getByText(nome, { exact: true }).locator('xpath=..');

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test(`depois da meia-noite o turno aberto continua com suas comandas em ${viewport.width}px`, async ({ page, respostas }) => {
    await page.setViewportSize(viewport);
    await simularTurnos(page, respostas);
    await page.goto('/operacao/comandas');
    await expect(page.getByTestId('caixa-turno-anterior')).toContainText('Caixa aberto em 09/10');
    await expect(page.getByTestId('caixa-turno-anterior')).toContainText('turno ainda em andamento');
    await expect(page.locator('[data-audit="operacao-caixa-abrir"]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Nova comanda/ })).toHaveAttribute('aria-disabled', 'false');
    await expect(page.getByRole('button', { name: 'Abertas (1)' })).toBeVisible();
    await expect(page.getByText('Mesa da noite')).toBeVisible();

    await page.getByTestId('comandas-fechadas-tab').click();
    await expect(page.getByRole('button', { name: 'Fechadas (4)' })).toBeVisible();
    for (const nome of ['PIX 136', 'PIX 111', 'PIX 235', 'PIX 121']) await expect(page.getByText(nome)).toBeVisible();
    await expect(page.getByText('Venda avulsa de teste'), 'venda avulsa não entra na lista').toHaveCount(0);
    await expect(indicador(page, 'Comandas fechadas')).toContainText('4');
    await expect(indicador(page, 'Vendas avulsas')).toContainText('1');
    await expect(page.getByText(/R\$\s603,00/)).toBeVisible();
  });
}

test('quando outro turno abre, as listas passam a ser as dele', async ({ page, respostas }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const turnos = await simularTurnos(page, respostas);
  await page.goto('/operacao/comandas');
  await expect(page.getByText('Mesa da noite')).toBeVisible();
  turnos.passarParaOTurnoSeguinte();
  await page.clock.fastForward(31_000);
  await expect(page.getByText('Mesa do novo turno')).toBeVisible();
  await expect(page.getByText('Mesa da noite')).toHaveCount(0);
  await page.getByTestId('comandas-fechadas-tab').click();
  await expect(page.getByRole('button', { name: 'Fechadas (0)' })).toBeVisible();
  await expect(page.getByText('PIX 136')).toHaveCount(0);
});

test('falha ao consultar as comandas aparece como falha, nunca como lista vazia', async ({ page, respostas }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await simularTurnos(page, respostas, { falharComandas: true });
  await page.goto('/operacao/comandas');
  await expect(page.getByRole('alert').filter({ hasText: 'a lista e os contadores estao indisponiveis' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fechadas (—)' })).toBeVisible();
  await expect(page.getByText('Nenhuma comanda aberta neste turno')).toHaveCount(0);
});
