/**
 * TAP-229 — smoke dos fluxos de dinheiro (CI, job "e2e-smoke", não obrigatório).
 *
 * Um único teste, ponta a ponta, só pelas telas e rotas canônicas do PDV (`/operacao/...`,
 * `/api/operacao/...`). Nunca usa o modelo por evento (`/eventos`, `/comandas`, `/api/comandas`).
 *
 * Reaproveita o harness do release (`e2e/release/support`): empresa provisionada pela API de
 * admin, catálogo sintético, sessões autenticadas e a evidência automática que reprova console
 * com erro, HTTP 5xx e 403 em tela.
 */
import { expect, loginPage, randomUUID, test } from '../release/support/ops';

const TROCO_INICIAL = 100;

test('FIN-S01 login, abrir caixa, venda avulsa, comanda com item lançado, fechar comanda e fechar caixa', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  const catalog = await tenant.seedCatalog();
  const owner = tenant.owner;

  // 1. Login pela tela de login.
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await page.goto(`/operacao/comandas?pontoVendaId=${tenant.pointId}`, { waitUntil: 'domcontentloaded' });

  // 2. Abrir caixa pela tela: cardápio salvo + troco padrão + confirmação.
  await page.getByRole('button', { name: 'Cardápio salvo', exact: true }).click();
  await page.getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Abrir caixa', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Troco inicial');
  const abrir = page.waitForResponse((r) => r.url().endsWith('/api/operacao/caixa/abrir') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Confirmar e abrir caixa', exact: true }).click();
  const abrirResponse = await abrir;
  expect(abrirResponse.status(), await abrirResponse.text()).toBe(201);
  const abertoAte = Date.now();
  const sessao = await abrirResponse.json() as { id: string; trocoInicial: number | string };
  expect(sessao.id).toBeTruthy();
  expect(Number(sessao.trocoInicial)).toBe(TROCO_INICIAL);
  const cardapioDoTurno = await owner.expect(owner.get(`/api/operacao/caixa/cardapio?pontoVendaId=${tenant.pointId}`), 200, 'cardápio do turno');
  expect(JSON.stringify(cardapioDoTurno)).toContain(catalog.lata.id);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await evidence.screenshot('caixa-aberto');

  // 3. Venda avulsa (balcão), paga no Pix: 1 lata = R$ 8.
  const venda = await owner.expect(owner.post('/api/operacao/vendas', {
    pontoVendaId: tenant.pointId,
    itens: [tenant.item('lata')],
    pagamentos: [{ forma: 'PIX', valor: 8 }],
  }), 201, 'venda avulsa');
  expect(Number(venda.total)).toBe(8);

  // 4. Abrir comanda com chope 500 ml (R$ 18).
  const comanda = await tenant.openComanda(owner, [tenant.chopeItem(500)]);
  expect(comanda.status).toBe('ABERTA');
  expect(Number(comanda.total)).toBe(18);

  // 5. Lançar item na comanda aberta: 2 águas (R$ 10).
  const lancada = await owner.expect(owner.post(`/api/operacao/comandas/${comanda.id}/pedidos`, {
    itens: [tenant.item('agua', 2)],
    idempotencyKey: randomUUID(),
  }), 201, 'lançar item');
  expect(Number(lancada.total)).toBe(28);

  // 6. Fechar a comanda: R$ 28 em dinheiro, recebendo R$ 50 (troco R$ 22).
  const paga = await owner.expect(tenant.pay(owner, comanda.id, [{ forma: 'DINHEIRO', valor: 28, valorRecebido: 50 }]), 200, 'fechar comanda');
  expect(paga.status).toBe('FECHADA');
  expect(paga.pagamentos.find((p: { forma: string }) => p.forma === 'DINHEIRO')).toMatchObject({ valor: 28, valorRecebido: 50, troco: 22 });

  // O caixa espera R$ 128 na gaveta (100 de troco + 28 em dinheiro) e R$ 8 no Pix.
  const estado = await tenant.cashState(owner);
  expect(estado.sessao.gaveta.esperadoDinheiro).toBe(128);
  expect(estado.sessao.esperado).toMatchObject({ pix: 8, cartaoDebito: 0, cartaoCredito: 0 });

  // 7. Fechar caixa pela tela, com a contagem que confere.
  // O diálogo sugere a hora de fechamento em minutos cheios (HH:MM). Se ele abrir no mesmo minuto
  // da abertura, a hora sugerida fica antes da abertura e a API recusa com 400. Por isso
  // esperamos o minuto seguinte. É um defeito de UX real, relatado no TAP-229.
  const proximoMinuto = (Math.floor(abertoAte / 60_000) + 1) * 60_000 + 500;
  if (Date.now() < proximoMinuto) await page.waitForTimeout(proximoMinuto - Date.now());
  await page.reload({ waitUntil: 'domcontentloaded' });
  // Na tela de comandas o painel do caixa aberto começa recolhido.
  await page.getByRole('button', { name: 'Mostrar painel do caixa', exact: true }).click();
  await page.getByRole('button', { name: 'Fechar caixa', exact: true }).first().click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toContainText('Conte o que há fisicamente');
  await dialogo.getByLabel('Contado — Dinheiro').fill('12800');
  await dialogo.getByLabel('Conferido — Pix').fill('800');
  await dialogo.getByLabel('Conferido — Débito').fill('0');
  await dialogo.getByLabel('Conferido — Crédito').fill('0');
  const fechar = page.waitForResponse((r) => r.url().endsWith('/api/operacao/caixa/fechar') && r.request().method() === 'POST');
  await dialogo.getByRole('button', { name: 'Confirmar fechamento', exact: true }).click();
  const fecharResponse = await fechar;
  expect(fecharResponse.status(), await fecharResponse.text()).toBe(200);
  const fechado = await fecharResponse.json();
  expect(fechado.diferencas).toEqual({ dinheiro: 0, pix: 0, cartaoDebito: 0, cartaoCredito: 0 });
  expect(fechado.contado).toMatchObject({ dinheiro: 128, pix: 8 });
  await evidence.screenshot('caixa-fechado');

  // O resumo do turno fechado confere com o que foi vendido e recebido.
  const resumo = await owner.expect(owner.get(`/api/operacao/caixa/sessoes/${sessao.id}`), 200, 'resumo do turno');
  expect(resumo).toMatchObject({ vendasTotal: 36, totalRecebido: 36, totalPendente: 0, itensVendidos: 4 });
  expect(resumo.caixa.esperado).toMatchObject({ dinheiro: 28, pix: 8, cartaoDebito: 0, cartaoCredito: 0, totalVendas: 36 });
  expect(resumo.caixa.gaveta).toMatchObject({ trocoInicial: TROCO_INICIAL, entradasDinheiro: 28, esperadoDinheiro: 128 });

  // A tela volta a oferecer a abertura do caixa.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Abrir caixa', exact: true })).toBeVisible();
});
