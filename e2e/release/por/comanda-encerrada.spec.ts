import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test, uniquePhone, type Ops, type Tenant } from '../support/ops';
import { prismaClient } from '../support/fixtures';
import { derrubar } from '../telas/apoio';

/** O portal consulta a comanda a cada 5 segundos; a resposta precisa aparecer no ciclo seguinte. */
const UM_CICLO = { timeout: 7_500 };
const ENCERRADA = 'Sua comanda foi encerrada';

async function portalAberto(ops: Ops) {
  const tenant = await ops.tenant();
  await tenant.openCash(tenant.owner, 0);
  return tenant;
}

async function abrirNoPortal(page: Page, tenant: Tenant, nome: string) {
  await page.goto(`/c/${tenant.slug}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  const busca = page.waitForResponse((response) => response.url().includes('/cliente-por-telefone'));
  await page.getByLabel('Telefone').fill(uniquePhone());
  await busca;
  await page.getByLabel('Nome').fill(nome);
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page.getByText(/Comanda aberta · senha \d+\./)).toBeVisible();
  return (await prismaClient().comanda.findFirstOrThrow({ where: { pontoVendaId: tenant.pointId }, select: { id: true } })).id as string;
}

const pedidosDe = (comandaId: string): Promise<number> => prismaClient().pedidoOperacao.count({ where: { comandaId } });

async function escolher(page: Page, produto: RegExp) {
  await page.getByRole('button', { name: /^Cardápio / }).click();
  await page.getByRole('button', { name: produto }).first().click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Adicionar item' })).toBeVisible();
}

async function colocarNoCarrinho(page: Page, produto: RegExp) {
  await escolher(page, produto);
  await page.getByRole('dialog').getByRole('button', { name: 'Adicionar item' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Conta o que a tela pede com a sessão do cliente: a comanda e o cardápio. */
function consultas(page: Page) {
  const total = { comanda: 0, cardapio: 0 };
  page.on('request', (pedido) => {
    const { pathname } = new URL(pedido.url());
    if (pedido.method() !== 'GET') return;
    if (pathname.endsWith('/comanda')) total.comanda++;
    if (pathname.includes('/cardapio')) total.cardapio++;
  });
  return total;
}

const aviso = (page: Page, titulo = ENCERRADA) => page.getByRole('heading', { name: titulo, exact: true });
const identificarNovamente = (page: Page) => page.getByRole('button', { name: 'Identificar-se novamente' }).click();

test('POR-S06 equipe recebe e fecha: o portal avisa, para de consultar e não aceita pedido na comanda antiga', async ({ ops, page, evidence }) => {
  test.setTimeout(60_000); // espera dois ciclos de consulta de propósito
  const tenant = await portalAberto(ops);
  const antiga = await abrirNoPortal(page, tenant, 'Cliente Encerrado Qa');
  await colocarNoCarrinho(page, /^Lata QA/);
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByRole('button', { name: 'Pedidos (0)' })).toBeVisible();
  // Recarregar traz a comanda pelo cookie: é o cache que não pode ressuscitá-la depois.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Comanda já está aberta.')).toBeVisible();
  await colocarNoCarrinho(page, /^Água QA/);
  await escolher(page, /^Lata QA/);

  const { total } = await tenant.comanda(tenant.owner, antiga);
  await tenant.owner.expect(tenant.pay(tenant.owner, antiga, [{ forma: 'PIX', valor: total }]), 200, 'equipe recebe e fecha');
  const feitas = consultas(page);
  await expect(aviso(page)).toBeVisible(UM_CICLO);
  expect(feitas.comanda, 'uma recusa basta').toBe(1);
  await expect(page.getByText('Os itens que você ainda não tinha enviado não foram pedidos.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enviar pedido' })).toHaveCount(0);
  await evidence.screenshot('encerrada');

  // Dois ciclos depois, e voltando para a aba, nada mais é consultado.
  await page.waitForTimeout(11_000);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(1_500);
  expect(feitas).toEqual({ comanda: 1, cardapio: 0 });

  await identificarNovamente(page);
  await page.waitForTimeout(1_000);
  await expect(page.getByRole('heading', { name: 'Abrir comanda' })).toBeVisible();
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page.getByText(/Comanda aberta · senha \d+\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedidos (0)' }), 'o carrinho antigo não passa para a comanda nova').toBeVisible();
  await colocarNoCarrinho(page, /^Água QA/);
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByRole('button', { name: 'Pedidos (0)' })).toBeVisible();

  const comandas = await prismaClient().comanda.findMany({ where: { pontoVendaId: tenant.pointId }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true } });
  expect(comandas.map((comanda: { status: string }) => comanda.status)).toEqual(['FECHADA', 'ABERTA']);
  expect(comandas[0].id).toBe(antiga);
  expect(await pedidosDe(antiga)).toBe(1);
  expect(await pedidosDe(comandas[1].id)).toBe(1);
});

test('POR-S07 equipe cancela: o pedido recusado mostra o aviso na hora e recarregar não traz a comanda de volta', async ({ ops, page, evidence }) => {
  const tenant = await portalAberto(ops);
  const comanda = await abrirNoPortal(page, tenant, 'Cliente Cancelado Qa');
  await colocarNoCarrinho(page, /^Lata QA/);
  // Só o envio do pedido pode descobrir o cancelamento: a consulta de 5 segundos fica presa.
  const liberar: Array<() => void> = [];
  let prender = true;
  await page.route('**/comanda', async (rota) => {
    if (prender) await new Promise<void>((ok) => liberar.push(ok));
    await rota.continue().catch(() => undefined);
  });
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${comanda}/cancelar`, { motivo: 'Cliente foi embora' }), 200, 'equipe cancela');
  const recusa = page.waitForResponse((resposta) => resposta.url().endsWith('/comanda/pedidos'));
  await page.getByRole('button', { name: 'Enviar pedido' }).click();
  expect((await recusa).status()).toBe(401);
  prender = false;
  liberar.forEach((ok) => ok());
  await expect(aviso(page)).toBeVisible({ timeout: 2_500 });
  await evidence.screenshot('cancelada');
  expect(await pedidosDe(comanda)).toBe(0);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Abrir comanda' })).toBeVisible();
});

test('POR-S08 sessão expira com a comanda aberta: o cliente se identifica e volta para a mesma comanda', async ({ ops, page, evidence }) => {
  const tenant = await portalAberto(ops);
  const comanda = await abrirNoPortal(page, tenant, 'Cliente Expirado Qa');
  await page.context().clearCookies();
  await expect(aviso(page, 'Sua sessão expirou')).toBeVisible(UM_CICLO);
  await expect(aviso(page)).toHaveCount(0);
  await evidence.screenshot('expirada');
  await identificarNovamente(page);
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page.getByText('Comanda já está aberta.')).toBeVisible();
  // A mesma comanda volta a ser acompanhada: o pedido lançado pela equipe aparece sozinho.
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${comanda}/pedidos`, { itens: [tenant.item('lata', 2)], idempotencyKey: randomUUID() }), 201, 'equipe lança item');
  await page.getByRole('button', { name: 'Resumo da conta' }).click();
  await expect(page.getByText('2x Lata QA')).toBeVisible(UM_CICLO);
  expect(await prismaClient().comanda.count({ where: { pontoVendaId: tenant.pointId } })).toBe(1);
});

// Erro 5xx segue a mesma regra e está em frontend/tests/portal-comanda.test.ts: aqui nenhum 5xx é aceito, nem simulado.
test('POR-S09 queda de rede: o portal continua tentando, não diz que a comanda foi encerrada e se atualiza na volta', async ({ ops, page }) => {
  const tenant = await portalAberto(ops);
  const comanda = await abrirNoPortal(page, tenant, 'Cliente Sem Rede Qa');
  await page.getByRole('button', { name: 'Resumo da conta' }).click();
  const feitas = consultas(page);
  const religar = await derrubar(page, /\/comanda$/);
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${comanda}/pedidos`, { itens: [tenant.item('lata', 1)], idempotencyKey: randomUUID() }), 201, 'equipe lança item');
  // Mais que uma rodada de 3 tentativas: a tela não desiste.
  await expect.poll(() => feitas.comanda, { timeout: 18_000 }).toBeGreaterThan(3);
  await expect(aviso(page)).toHaveCount(0);
  await expect(page.getByText('1x Lata QA')).toHaveCount(0);
  await religar();
  await expect(page.getByText('1x Lata QA')).toBeVisible(UM_CICLO);
});
