import { expect, loginPage, test, type Tenant } from '../support/ops';
import { derrubar, donoNaOperacao, escritas, interceptarWhatsApp, reais } from './apoio';

async function fiado(tenant: Tenant, nome: string, telefone: string, itens: unknown[]) {
  const comanda = await tenant.openComanda(tenant.owner, itens, { clienteNome: nome, clienteTelefone: telefone });
  await tenant.owner.expect(tenant.pay(tenant.owner, comanda.id, [], true), 200, 'deixar pendente');
}

test('TDV-S01 contas pendentes: agrupa por cliente, filtra, busca e cobra com a chave Pix', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    await fiado(t, 'Ana Lima', '11987650041', [t.item('agua')]);
    await t.closeCash();
    await t.openCash();
    await fiado(t, 'Ana Lima', '11987650041', [t.item('lata')]);
    await fiado(t, 'Beto Luz', '11987650042', [t.item('lata', 4)]);
    await t.owner.expect(t.owner.patch('/api/cervejaria/chave-pix', { chavePix: 'pix-de-teste@qa.local' }), 200, 'chave pix');
  } });
  const mensagens = await interceptarWhatsApp(page);
  await page.goto('/operacao/contas-pendentes');
  const resumo = page.getByRole('region', { name: 'Resumo das contas pendentes' });
  await expect(resumo.getByText('Clientes pendentes').locator('xpath=..')).toContainText('2');
  await expect(resumo.getByText('Valor pendente').locator('xpath=..')).toContainText(reais(45));
  const lista = page.getByRole('region', { name: 'Lista de contas pendentes' });
  const ana = lista.getByRole('article').filter({ hasText: 'Ana Lima' });
  await expect(lista.getByRole('article')).toHaveCount(2);
  await page.getByRole('button', { name: 'Maior valor' }).click();
  await expect(lista.getByRole('article').first()).toContainText('Beto Luz');
  await page.getByRole('button', { name: 'Atrasadas' }).click();
  await expect(page.getByText('Nenhuma conta encontrada')).toBeVisible();
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(lista.getByRole('article')).toHaveCount(2);
  await page.getByRole('button', { name: 'Todas' }).click();
  const busca = page.getByLabel('Buscar contas pendentes');
  for (const termo of ['(11) 98765-0042', '0042', 'béto', 'lata qa']) {
    await busca.fill(termo);
    await expect(lista.getByRole('article'), termo).toHaveCount(termo === 'lata qa' ? 2 : 1);
    await expect(lista, termo).toContainText('Beto Luz');
  }
  await busca.fill('ana lima');
  await expect(lista.getByRole('article')).toHaveCount(1);
  if (await ana.getByRole('button', { expanded: false }).count()) await ana.getByRole('button', { expanded: false }).first().click();
  await expect(ana).toContainText('2 turnos');
  await expect(ana).toContainText(reais(13));
  const receber = ana.getByRole('button', { name: 'Receber pagamento' });
  await expect(receber, 'dois turnos: precisa escolher um').toBeDisabled();
  await ana.getByRole('button', { name: 'Receber este turno' }).first().click();
  await expect(ana.getByText(/^Receber turno/), 'o primeiro é o mais antigo').toContainText(reais(5));
  await expect(receber).toBeEnabled();
  await ana.getByRole('button', { name: 'Enviar cobrança' }).click();
  await expect.poll(() => mensagens.length).toBe(1);
  expect(mensagens[0]).toContain('5511987650041');
  expect(mensagens[0]).toContain('pix-de-teste@qa.local');
});

test('TDV-S02 recebe uma parte, avisa o saldo e o dinheiro entra no turno aberto', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: (t) => fiado(t, 'Caio Reis', '11987650043', [t.item('lata', 2)]) });
  const envios = escritas(page, '/contas-pendentes/');
  await page.goto('/operacao/contas-pendentes');
  await page.getByRole('button', { name: 'Receber pagamento' }).click();
  const janela = page.getByRole('dialog', { name: 'Receber conta pendente' });
  await janela.getByPlaceholder('R$ 0,00').fill('6,00');
  await janela.getByRole('button', { name: /^Revisar recebimento/ }).click();
  await page.getByRole('button', { name: /^Registrar recebimento/ }).click();
  await expect(page.getByText(/registrado · saldo restante/)).toContainText(reais(10));
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({ pontoVendaId: tenant.pointId, pagamentos: [{ forma: 'PIX', valor: 6 }] });
  await tenant.closeCash();
  await page.reload();
  await expect(page.getByText(/Caixa fechado: o recebimento será registrado como/)).toBeVisible();
  await page.getByRole('button', { name: 'Receber pagamento' }).click();
  await page.getByRole('button', { name: /^Revisar recebimento/ }).click();
  await page.getByRole('button', { name: /^Registrar recebimento/ }).click();
  await expect(page.getByText(/Conta de Caio Reis quitada/)).toBeVisible();
  await expect(page.getByText('Nenhuma conta pendente')).toBeVisible();
});

test('TDV-S03 conta com três dias aparece em Atrasadas', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: (t) => fiado(t, 'Davi Melo', '11987650044', [t.item('agua')]) });
  await page.clock.setFixedTime(new Date(Date.now() + 3 * 86_400_000));
  await page.goto('/operacao/contas-pendentes');
  await page.getByRole('button', { name: 'Atrasadas' }).click();
  await expect(page.getByRole('article')).toContainText('3 dias em aberto');
});

test('TDV-S04 falha ao carregar avisa que não foi possível', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: (t) => fiado(t, 'Edu Paz', '11987650045', [t.item('agua')]) });
  await derrubar(page, /\/api\/operacao\/contas-pendentes$/);
  await page.goto('/operacao/contas-pendentes');
  await expect(page.getByText('Não foi possível carregar as contas pendentes.')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText('Nenhuma conta pendente'), 'erro não é "não há contas"').toHaveCount(0);
});

test('TDV-X01 recebimento recusado explica o motivo na própria janela', async ({ ops, page, evidence }) => {
  await donoNaOperacao(ops, page, { antes: (t) => fiado(t, 'Eva Sol', '11987650046', [t.item('agua')]) });
  await evidence.checkpoint();
  await page.route(/\/contas-pendentes\/[^/]+\/pagamentos$/, (rota) => rota.fulfill({ status: 409, json: { error: 'Esta conta já foi quitada' } }));
  await page.goto('/operacao/contas-pendentes');
  await page.getByRole('button', { name: 'Receber pagamento' }).click();
  await page.getByRole('button', { name: /^Revisar recebimento/ }).click();
  await page.getByRole('button', { name: /^Registrar recebimento/ }).click();
  await expect(page.getByRole('dialog').getByText('Esta conta já foi quitada')).toBeVisible();
});

test('TES-S01 estoque: ordem por urgência, busca com sugestões e teclado', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.put('/api/operacao/estoque/minimo', { pontoVendaId: t.pointId, produtoId: t.catalog!.porcao.id, estoqueMinimo: 25 }), 200, 'mínimo');
    await t.owner.expect(t.owner.post('/api/operacao/estoque/ajuste', { pontoVendaId: t.pointId, produtoId: t.catalog!.lata.id, quantidadeNova: 0 }), 201, 'zerar');
  } });
  await page.goto('/operacao/estoque');
  const nomes = page.getByText(/^(Lata|Porção|Pilsen) QA$/);
  await expect(nomes).toHaveText(['Lata QA', 'Porção QA', 'Pilsen QA']);
  const busca = page.getByRole('combobox', { name: 'Buscar produto pelo nome' });
  await busca.fill('porcao');
  await expect(page.getByText('1 produto encontrado')).toBeVisible();
  await expect(nomes.filter({ hasText: 'Lata' })).toHaveCount(0);
  await busca.fill('qa');
  const opcoes = page.getByRole('listbox', { name: 'Produtos encontrados' }).getByRole('option');
  await expect(opcoes).toHaveCount(3);
  await busca.press('ArrowDown');
  await expect(opcoes.nth(1)).toHaveAttribute('aria-selected', 'true');
  const escolhido = (await opcoes.nth(1).locator('span').first().innerText()).trim();
  await busca.press('Enter');
  await expect(busca).toHaveValue(escolhido);
  await expect(opcoes).toHaveCount(0);
  await busca.fill('qa');
  await busca.press('Escape');
  await expect(opcoes).toHaveCount(0);
  await page.getByRole('button', { name: 'Limpar busca de produto' }).click();
  await expect(busca).toHaveValue('');
  await busca.fill('não existe');
  await expect(page.getByText('Nenhum produto encontrado')).toBeVisible();
});

test('TES-S02 repor, dar saída e ajustar pela tela; o botão trava durante o envio', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  const saldo = async () => Number((await tenant.owner.expect(tenant.owner.get(`/api/operacao/estoque?pontoVendaId=${tenant.pointId}`), 200, 'saldos')).find((item: { produtoId: string }) => item.produtoId === tenant.catalog!.lata.id).quantidade);
  const envios = escritas(page, '/operacao/estoque/');
  await page.goto('/operacao/estoque');
  await page.getByRole('combobox', { name: 'Buscar produto pelo nome' }).fill('Lata QA');
  await page.keyboard.press('Escape');
  const acao = async (botao: string, janela: string, valor: string, confirmar: string) => {
    await page.getByRole('button', { name: botao, exact: true }).click();
    const dialogo = page.getByRole('dialog', { name: `${janela} — Lata QA` });
    await dialogo.getByRole('textbox').first().fill(valor);
    return { dialogo, confirmar: dialogo.getByRole('button', { name: confirmar }) };
  };
  let passo = await acao('Repor', 'Repor', '0', 'Confirmar reposição');
  await passo.confirmar.click();
  await expect(passo.dialogo.getByText('Informe a quantidade')).toBeVisible();
  await passo.dialogo.getByRole('textbox').first().fill('5');
  let liberar = () => {};
  const segurar = new Promise<void>((resolve) => { liberar = resolve; });
  await page.route('**/api/operacao/estoque/entrada', async (rota) => { await segurar; await rota.continue(); });
  await passo.confirmar.click();
  await expect(passo.dialogo.getByRole('button', { name: 'Salvando...' })).toBeDisabled();
  liberar();
  await expect(passo.dialogo).toHaveCount(0);
  expect(await saldo()).toBe(15);
  passo = await acao('Saída', 'Saída', '2', 'Registrar saída');
  await passo.confirmar.click();
  await expect(passo.dialogo).toHaveCount(0);
  expect(await saldo()).toBe(13);
  passo = await acao('Ajustar', 'Ajustar', '7', 'Confirmar ajuste');
  await passo.confirmar.click();
  await expect(passo.dialogo).toHaveCount(0);
  expect(await saldo()).toBe(7);
  expect(envios.map((envio) => envio.caminho.split('/').pop())).toEqual(['entrada', 'saida', 'ajuste']);
});

test('TES-S03 o mínimo é do dono; sem produtos com estoque há texto próprio', async ({ ops, page }) => {
  const tenant = await ops.tenant();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await page.goto('/operacao/estoque');
  await expect(page.getByText('Nenhum produto com estoque')).toBeVisible();
  await tenant.seedCatalog();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Definir aviso de estoque baixo' })).toHaveCount(3);
  const estoquista = await tenant.staff('estoquista', ['inventory.read', 'inventory.adjust']);
  await loginPage(page, estoquista.email, estoquista.senha);
  await page.goto('/operacao/estoque');
  await expect(page.getByRole('button', { name: 'Repor' })).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Definir aviso de estoque baixo' })).toHaveCount(0);
});

test('TES-S04 no celular, Repor, Saída e Ajustar cabem numa linha e a janela mostra o saldo depois', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  const saldos = await tenant.owner.expect(tenant.owner.get(`/api/operacao/estoque?pontoVendaId=${tenant.pointId}`), 200, 'saldos');
  const lata = saldos.find((item: { produtoId: string }) => item.produtoId === tenant.catalog!.lata.id) as { quantidade: number; unidadeEstoque: string };
  const envios = escritas(page, '/operacao/estoque');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/estoque', { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: 'Buscar produto pelo nome' }).fill('Lata QA');
  await page.keyboard.press('Escape');
  const caixas = await Promise.all(['Repor', 'Saída', 'Ajustar'].map((nome) => page.getByRole('button', { name: nome, exact: true }).first().boundingBox()));
  for (const caixa of caixas) expect(caixa!.height, 'fácil de tocar: 44 px ou mais').toBeGreaterThanOrEqual(44);
  expect(Math.max(...caixas.map((caixa) => caixa!.y)) - Math.min(...caixas.map((caixa) => caixa!.y)), 'os três na mesma linha').toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
  await page.getByRole('button', { name: 'Repor', exact: true }).first().click();
  const janela = page.getByRole('dialog', { name: 'Repor — Lata QA' });
  await janela.getByRole('textbox').first().fill('5');
  await expect(janela.getByText('Saldo atual').locator('xpath=..')).toContainText(`${lata.quantidade} ${lata.unidadeEstoque}`);
  await expect(janela.getByText('Saldo depois').locator('xpath=..'), 'a conta aparece antes de confirmar').toContainText(`${lata.quantidade + 5} ${lata.unidadeEstoque}`);
  await page.keyboard.press('Escape');
  expect(envios, 'só olhar não grava nada').toHaveLength(0);
});

test('TES-S05 as quatro janelas do estoque têm Cancelar ao lado de confirmar, e cancelar não grava nada', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/operacao/estoque');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/estoque', { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: 'Buscar produto pelo nome' }).fill('Lata QA');
  await page.keyboard.press('Escape');
  for (const [abrir, titulo, confirmar] of [
    [/^Repor$/, 'Repor — Lata QA', 'Confirmar reposição'],
    [/^Saída$/, 'Saída — Lata QA', 'Registrar saída'],
    [/^Ajustar$/, 'Ajustar — Lata QA', 'Confirmar ajuste'],
    [/estoque baixo|^Avisar quando/, 'Aviso de estoque — Lata QA', 'Salvar aviso'],
  ] as const) {
    await page.getByRole('button', { name: abrir }).first().click();
    const janela = page.getByRole('dialog', { name: titulo });
    await janela.getByRole('textbox').first().fill('7');
    const [cancelar, ok] = [janela.getByRole('button', { name: 'Cancelar', exact: true }), janela.getByRole('button', { name: confirmar })];
    await expect(ok).toBeInViewport({ ratio: 1 });
    const [caixaCancelar, caixaOk] = [(await cancelar.boundingBox())!, (await ok.boundingBox())!];
    expect(caixaCancelar.height, `${titulo}: Cancelar fácil de tocar`).toBeGreaterThanOrEqual(44);
    expect(caixaCancelar.y, `${titulo}: no celular, "${confirmar}" em cima e Cancelar embaixo`).toBeGreaterThan(caixaOk.y + caixaOk.height - 1);
    expect(caixaOk.height, `${titulo}: "${confirmar}" numa linha só`).toBeLessThan(caixaCancelar.height + 2);
    await expect(cancelar, `${titulo}: Cancelar em laranja, como nas outras janelas`).toHaveClass(/touch-btn-orange/);
    await cancelar.click();
    await expect(janela).toHaveCount(0);
  }
  await page.getByRole('button', { name: /^Repor$/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Repor — Lata QA' }).getByRole('textbox').first(), 'cancelar descarta o que foi digitado').toHaveValue('1');
  await page.setViewportSize({ width: 1280, height: 800 });
  const repor = page.getByRole('dialog', { name: 'Repor — Lata QA' });
  const lado = await repor.evaluate((el) => ['Cancelar', 'Confirmar reposição'].map((nome) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === nome)!.getBoundingClientRect().top));
  expect(Math.abs(lado[0] - lado[1]), 'em tela maior, lado a lado').toBeLessThan(2);
  await repor.getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect(envios, 'cancelar não grava nada').toHaveLength(0);
});

test('TDV-S05 no celular, o resumo aparece inteiro, os filtros cabem na tela e os botões são fáceis de tocar', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { antes: async (t) => {
    await fiado(t, 'Paula Reis', '11987650051', [t.item('lata', 2)]);
    await fiado(t, 'Caio Dias', '11987650052', [t.item('agua')]);
  } });
  const envios = escritas(page, '/contas-pendentes');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/contas-pendentes', { waitUntil: 'networkidle' });
  const resumo = page.getByRole('region', { name: 'Resumo das contas pendentes' });
  await expect(resumo.getByText('Valor pendente').locator('xpath=..')).toContainText(reais(21));
  const cortados = await resumo.locator('p').evaluateAll((linhas) => linhas.filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.textContent));
  expect(cortados, 'nenhum número cortado no resumo').toEqual([]);
  for (const nome of ['Todas', 'Hoje', 'Atrasadas', 'Maior valor']) {
    const caixa = (await page.getByRole('button', { name: nome, exact: true }).boundingBox())!;
    expect(caixa.x + caixa.width, `${nome}: dentro da tela`).toBeLessThanOrEqual(360);
    expect(caixa.height, `${nome}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  }
  const cartao = page.getByRole('region', { name: 'Lista de contas pendentes' }).getByRole('article').first();
  for (const nome of ['Itens', 'Receber pagamento', 'Enviar cobrança']) {
    const caixa = (await cartao.getByRole('button', { name: nome, exact: true }).boundingBox())!;
    expect(caixa.height, `${nome}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
  expect(envios, 'só olhar não grava nada').toHaveLength(0);
});
