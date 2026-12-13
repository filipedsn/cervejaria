import type { Page } from '@playwright/test';
import { expect, test } from '../support/ops';
import { donoNaOperacao, reais } from './apoio';

/** Conta as consultas a um endereço exato da API. */
function consultas(page: Page, caminho: RegExp) {
  let total = 0;
  page.on('request', (pedido) => { if (pedido.method() === 'GET' && caminho.test(new URL(pedido.url()).pathname)) total += 1; });
  return () => total;
}
/** Adianta o relógio da página; não espera 30 segundos de verdade. */
const passarTempo = (page: Page, segundos: number) => page.clock.fastForward(segundos * 1_000);

test('TAT-S01 comandas só são consultadas com o caixa aberto e se renovam a cada 30 segundos', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  const total = consultas(page, /^\/api\/operacao\/comandas$/);
  await page.clock.install();
  await page.goto('/operacao/comandas', { waitUntil: 'networkidle' });
  await passarTempo(page, 31);
  await page.waitForTimeout(500);
  expect(total(), 'caixa fechado não consulta comandas').toBe(0);
  await tenant.openCash();
  await page.reload({ waitUntil: 'networkidle' });
  const aposAbrir = total();
  expect(aposAbrir).toBeGreaterThan(0);
  await passarTempo(page, 20);
  await page.waitForTimeout(500);
  expect(total(), 'antes de 30 s não consulta').toBe(aposAbrir);
  await passarTempo(page, 11);
  await expect.poll(total).toBeGreaterThan(aposAbrir);
});

test('TAT-S02 caixa e contas pendentes se renovam a cada 30 segundos', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  await page.clock.install();
  for (const [tela, caminho] of [['/operacao/caixa', /^\/api\/operacao\/caixa/], ['/operacao/contas-pendentes', /pendente|contas-receber/]] as const) {
    const total = consultas(page, caminho);
    await page.goto(tela, { waitUntil: 'networkidle' });
    const antes = total();
    expect(antes, tela).toBeGreaterThan(0);
    await passarTempo(page, 31);
    await expect.poll(total, { message: tela }).toBeGreaterThan(antes);
  }
});

test('TAT-S03 durante a renovação do caixa os valores somem e o que foi digitado fica', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const comanda = await tenant.openComanda(tenant.owner, [tenant.item('lata', 2)], { identificador: 'Valor' });
  await tenant.owner.expect(tenant.pay(tenant.owner, comanda.id, [{ forma: 'PIX', valor: 16 }]), 200, 'pagar');
  await page.clock.install();
  await page.goto('/operacao/caixa', { waitUntil: 'networkidle' });
  const valor = page.getByRole('main').getByText(reais(16)).first();
  await expect(valor).toBeVisible();
  await page.getByRole('button', { name: /Sangria/ }).first().click();
  const campo = page.getByRole('dialog').getByRole('textbox').first();
  await campo.fill('12,34');
  let soltar = () => {};
  const espera = new Promise<void>((resolve) => { soltar = resolve; });
  await page.route(/\/api\/operacao\/caixa(\?|$)/, async (rota) => { await espera; await rota.continue(); });
  await passarTempo(page, 31);
  await expect(page.getByText('Os valores financeiros ficam ocultos durante a consulta.')).toBeVisible();
  await expect(valor).toHaveCount(0);
  soltar();
  await expect(valor).toBeVisible();
  await expect(campo).toHaveValue(reais(12.34));
});
