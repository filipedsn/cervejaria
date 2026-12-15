import { prismaClient } from '../support/fixtures';
import { expect, loginPage, test, todayIso } from '../support/ops';
import { derrubar, donoNaOperacao, escritas, indicador, irPeloMenu, reais } from './apoio';

test('TCX-S01 abrir o caixa pela tela: cardápio obrigatório, confirmação e lista atualizada', async ({ ops, page, evidence }) => {
  // Defeito conhecido, sem efeito para quem usa: grupos de "Montar agora" desenhados sem chave.
  evidence.allowConsole(/^Each child in a list should have a unique "key" prop/);
  const tenant = await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/operacao/caixa/abrir');
  await page.goto('/operacao/comandas');
  const abrir = page.locator('[data-onboarding-target="operacao-open-cash"]');
  await expect(abrir).toHaveAttribute('data-audit', 'operacao-caixa-abrir');
  await expect(page.getByText('Escolha um cardápio salvo ou monte a seleção de produtos deste caixa.')).toBeVisible();
  await expect(abrir).toBeDisabled();
  await expect(page.getByText('A montagem do chope deste turno fica disponível depois que o caixa for aberto.')).toBeVisible();
  await page.getByRole('button', { name: 'Montar agora' }).click();
  await expect(page.getByText('Selecione pelo menos um produto para abrir o caixa com esse cardápio.')).toBeVisible();
  await expect(abrir).toBeDisabled();
  await page.getByRole('button', { name: 'Cardápio salvo' }).click();
  await page.getByRole('radiogroup', { name: 'Cardápio salvo' }).getByRole('radio').first().click();
  await page.keyboard.press('Escape');
  await page.getByLabel('Troco inicial em reais').fill('80,00');
  await abrir.click();
  const confirmar = page.getByTestId('confirmar-abertura-caixa');
  await expect(confirmar).toContainText('Sem agendamento');
  await expect(confirmar).toContainText(reais(80));
  expect(envios, 'nada é enviado antes de confirmar').toHaveLength(0);
  await confirmar.getByRole('button', { name: 'Confirmar e abrir caixa' }).click();
  await expect(page.getByRole('button', { name: 'Mostrar painel do caixa' }), 'em Comandas o painel começa recolhido').toBeVisible();
  await expect(page.getByRole('button', { name: 'Abertas (0)' }), 'a lista já está pronta').toBeVisible();
  await expect(page.getByRole('link', { name: /Nova comanda/ }).first()).not.toHaveAttribute('aria-disabled', 'true');
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({ pontoVendaId: tenant.pointId, trocoInicial: 80, cardapioId: tenant.catalog!.cardapioId });
  await page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  await expect(indicador(page, 'Gaveta')).toContainText(reais(80));
  await page.getByRole('button', { name: 'Suprimir painel do caixa' }).click();
  await expect(page.getByText('Gaveta', { exact: true })).toHaveCount(0);
});

test('TCX-S02 falha ao consultar nunca vira "caixa fechado", e falha na agenda barra a abertura', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  let religar = await derrubar(page, /\/api\/operacao\/caixa\?pontoVendaId=/);
  await page.goto('/operacao/caixa');
  await expect(page.getByText(/ausencia de resposta nao confirma que o caixa esta fechado/)).toBeVisible({ timeout: 25_000 });
  await expect(page.locator('[data-audit="operacao-caixa-abrir"]'), 'não oferece abrir').toHaveCount(0);
  await expect(page.getByText('Caixa do dia')).toHaveCount(0);
  await religar();
  await page.getByRole('button', { name: 'Tentar novamente' }).first().click();
  await expect(page.getByRole('heading', { name: 'Caixa aberto' })).toBeVisible();
  await tenant.closeCash();
  religar = await derrubar(page, /\/api\/operacao\/agenda/);
  await page.goto('/operacao/comandas');
  await expect(page.getByText('Não foi possível carregar os agendamentos. Resolva a consulta antes de abrir o caixa.')).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: 'Cardápio salvo' }).click();
  await page.getByRole('radiogroup', { name: 'Cardápio salvo' }).getByRole('radio').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-audit="operacao-caixa-abrir"]')).toBeDisabled();
  await religar();
  await page.getByRole('button', { name: 'Tentar novamente' }).first().click();
  await expect(page.locator('[data-audit="operacao-caixa-abrir"]')).toBeEnabled();
});

test('TCX-S03 fechar: contagem começa em branco, branco só vale zero onde nada era esperado, pendente não entra', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const paga = await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Paga' });
    await t.owner.expect(t.pay(t.owner, paga.id, [{ forma: 'PIX', valor: 8 }]), 200, 'pagar');
    const fiado = await t.openComanda(t.owner, [t.item('agua')], { clienteNome: 'Fiado QA', clienteTelefone: '11987650021' });
    await t.owner.expect(t.pay(t.owner, fiado.id, [], true), 200, 'pendente');
  } });
  const aberta = await tenant.openComanda(tenant.owner, [], { identificador: 'Vazia' });
  // A tela propõe a hora atual sem segundos; o turno precisa ter começado antes desse minuto.
  await prismaClient().sessaoCaixaOperacao.updateMany({ where: { cervejariaId: tenant.id }, data: { abertoEm: new Date(Date.now() - 3_600_000) } });
  await prismaClient().comanda.updateMany({ where: { pontoVendaId: tenant.pointId }, data: { createdAt: new Date(Date.now() - 1_800_000), fechadaEm: new Date(Date.now() - 1_200_000) } });
  const envios = escritas(page, '/operacao/caixa/fechar');
  await page.goto('/operacao/caixa');
  const fechar = page.locator('[data-audit="operacao-caixa-fechar"]');
  await expect(fechar, 'com comanda aberta não fecha').toBeDisabled();
  await expect(page.getByText(/Há 1 comanda aberta/)).toBeVisible();
  await tenant.owner.expect(tenant.owner.post(`/api/operacao/comandas/${aberta.id}/cancelar`), 200, 'encerrar vazia');
  await page.reload();
  await fechar.click();
  const janela = page.getByRole('dialog', { name: 'Fechar caixa' });
  const campo = (nome: string) => janela.getByRole('textbox', { name: nome });
  for (const nome of ['Contado — Dinheiro', 'Conferido — PIX']) await expect(janela.getByRole('textbox', { name: new RegExp(nome, 'i') })).toHaveValue('');
  await expect(janela.getByText('Pendente do turno').locator('xpath=../..')).toContainText(reais(5));
  await campo('Contado — Dinheiro').fill('100,00');
  await expect(janela.getByText('Diferença', { exact: true }).locator('xpath=..'), 'sobra só o PIX não digitado').toContainText(/-\s?R\$\s8,00|R\$\s-8,00/);
  // Um valor diferente em cada forma: trocar um campo pelo outro precisa aparecer no envio.
  await janela.getByRole('textbox', { name: /débito/i }).fill('2,00');
  await janela.getByRole('button', { name: 'Confirmar fechamento' }).click();
  await expect(janela.getByRole('alert'), 'havia PIX esperado: em branco não vira zero calado').toHaveText(/Falta preencher/);
  const pix = janela.getByRole('textbox', { name: /pix/i });
  await expect(pix).toBeFocused();
  expect(envios, 'nada foi enviado').toHaveLength(0);
  await pix.fill('0');
  await expect(janela.getByRole('alert')).toHaveCount(0);
  await janela.getByRole('button', { name: 'Confirmar fechamento' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa do dia' }), 'pronto para abrir outro turno').toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({ contadoDinheiro: 100, contadoPix: 0, contadoCartaoDebito: 2, contadoCartaoCredito: 0 });
  expect(envios[0]!.corpo, 'observação vazia não é enviada').not.toHaveProperty('observacaoFechamento');
  expect(envios[0]!.corpo.fechadoEm).toContain(new Date().getUTCFullYear().toString());
});

test('TCX-S04 sangria, suprimento e correção pela tela chegam à gaveta', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const envios = escritas(page, '/operacao/caixa/movimentos');
  await page.goto('/operacao/caixa');
  await page.getByRole('button', { name: 'Sangria', exact: true }).click();
  let janela = page.getByRole('dialog', { name: 'Registrar sangria' });
  await janela.getByRole('button', { name: 'Confirmar' }).click();
  await expect(janela.getByText('Informe um valor válido')).toBeVisible();
  await janela.getByPlaceholder('R$ 0,00').fill('30,00');
  await expect(janela.getByRole('button', { name: 'Confirmar' })).toHaveAttribute('data-audit', 'operacao-caixa-sangria');
  await janela.getByRole('button', { name: 'Confirmar' }).click();
  await expect(janela).toHaveCount(0);
  await page.getByRole('button', { name: 'Suprimento', exact: true }).click();
  janela = page.getByRole('dialog', { name: 'Registrar suprimento' });
  await janela.getByPlaceholder('R$ 0,00').fill('12,00');
  await janela.getByRole('button', { name: 'Confirmar' }).click();
  await expect(janela).toHaveCount(0);
  await expect(page.getByText('Dinheiro esperado na gaveta').locator('xpath=..')).toContainText(reais(82));
  expect(envios.map((envio) => [envio.corpo.tipo, envio.corpo.valor])).toEqual([['SANGRIA', 30], ['SUPRIMENTO', 12]]);
  await page.getByRole('button', { name: 'Corrigir' }).first().click();
  janela = page.getByRole('dialog', { name: 'Corrigir movimentação' });
  await expect(janela.getByText('Autorização do responsável')).toBeVisible();
  await janela.getByRole('button', { name: 'Autorizar e corrigir' }).click();
  await expect(janela.getByText('Informe o motivo da correção')).toBeVisible();
  expect(envios).toHaveLength(2);
  expect((await tenant.cashState()).sessao.gaveta.esperadoDinheiro).toBe(82);
});

test('TCX-S05 contas pendentes e valores do caixa seguem a permissão', async ({ ops, page }) => {
  const tenant = await ops.tenant();
  await tenant.openCash();
  const consulta = await tenant.staff('consulta', ['command.read', 'cash.values.read']);
  await loginPage(page, consulta.email, consulta.senha);
  await page.goto('/operacao/caixa');
  await expect(page.getByRole('heading', { name: 'Caixa aberto' }), 'a página abre para qualquer pessoa').toBeVisible();
  for (const nome of ['Sangria', 'Suprimento', 'Fechar caixa', 'Encerrar administrativamente']) await expect(page.getByRole('button', { name: nome, exact: true }), nome).toHaveCount(0);
  await page.goto('/operacao/comandas');
  await page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  await expect(indicador(page, 'Gaveta')).toContainText(reais(100));
  await expect(page.getByRole('link', { name: /^Contas pendentes/ })).toHaveCount(0);
  for (const nome of ['Sangria', 'Suprimento', 'Fechar caixa']) await expect(page.getByRole('button', { name: nome, exact: true }), `${nome} no painel de Comandas`).toHaveCount(0);
  // Sem ver valores, o painel é outro, e as movimentações também dependem da permissão.
  const semValores = await tenant.staff('semvalores', ['command.read', 'cash.open']);
  await loginPage(page, semValores.email, semValores.senha);
  await page.goto('/operacao/caixa');
  await expect(page.getByText(/Os valores financeiros estão restritos/)).toBeVisible();
  for (const nome of ['Sangria', 'Suprimento']) await expect(page.getByRole('button', { name: nome, exact: true }), nome).toHaveCount(0);
  const fiado = await tenant.openComanda(tenant.owner, [tenant.item('agua')], { clienteNome: 'Devedor QA', clienteTelefone: '11987650031' });
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  const link = page.getByRole('link', { name: /^Contas pendentes/ });
  await page.goto('/operacao/comandas');
  await page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  await expect(link).toHaveAccessibleName('Contas pendentes');
  await tenant.owner.expect(tenant.pay(tenant.owner, fiado.id, [], true), 200, 'pendente');
  await page.reload();
  await page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  await expect(link).toHaveAccessibleName('Contas pendentes: há valores aguardando recebimento');
});

test('TCX-S06 cardápio do turno: salvar só com mudança, preços travados até salvar', async ({ ops, page }) => {
  let outro = { id: '', nome: '' };
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    outro = await t.owner.expect(t.owner.post('/api/operacao/cardapios', { nome: 'Só bebidas', produtoIds: [t.catalog!.lata.id, t.catalog!.agua.id] }), 201, 'outro cardápio');
    await t.owner.expect(t.owner.patch(`/api/operacao/caixa/cardapio/preco?pontoVendaId=${t.pointId}`, { produtoId: t.catalog!.lata.id, volumeMl: 0, precoUnit: 9.5, escopo: 'TURNO' }), 200, 'preço do turno');
  } });
  const envios = escritas(page, '/operacao/caixa/cardapio');
  await page.goto('/operacao/caixa');
  const salvar = page.getByRole('button', { name: 'Salvar cardápio' });
  await expect(page.getByRole('heading', { name: /^Preços neste turno/ })).toBeVisible();
  await expect(page.getByText(/preço só deste turno/)).toBeVisible();
  await expect(salvar, 'reaplicar o mesmo apagaria o preço ajustado').toBeDisabled();
  await page.getByRole('button', { name: 'Cardápio salvo' }).click();
  await page.getByRole('radiogroup', { name: 'Cardápio salvo' }).getByRole('radio', { name: /Só bebidas/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Salve o cardápio para aplicar no turno e liberar a edição de preços.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Preços neste turno/ })).toHaveCount(0);
  expect(envios).toHaveLength(0);
  await salvar.click();
  await expect(page.getByRole('heading', { name: /^Preços neste turno/ })).toContainText('Só bebidas');
  await expect(salvar).toBeDisabled();
  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({ metodo: 'PUT', corpo: { cardapioId: outro.id } });
  const turno = await tenant.owner.expect(tenant.owner.get(`/api/operacao/caixa/cardapio?pontoVendaId=${tenant.pointId}`), 200, 'cardápio do turno');
  expect(turno.produtoIds.sort()).toEqual([tenant.catalog!.lata.id, tenant.catalog!.agua.id].sort());
});

test('TCX-S07 encerramento administrativo exige motivo e o resumo volta ao quadro com o filtro', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const sessaoId = (await tenant.cashState()).sessao.id;
  await page.goto('/operacao/caixa');
  await page.locator('[data-audit="operacao-caixa-encerrar-administrativamente"]').click();
  const janela = page.getByRole('dialog', { name: 'Encerramento administrativo' });
  const envios = escritas(page, '/operacao/caixa');
  // Só espaços passa pela trava do navegador e precisa parar na regra da tela.
  await janela.getByLabel('Motivo').fill('          ');
  await janela.getByRole('button', { name: 'Confirmar encerramento administrativo' }).click();
  await expect(janela.getByText('Informe o motivo com pelo menos 8 caracteres')).toBeVisible();
  expect(envios, 'sem motivo nem sai do aparelho').toHaveLength(0);
  await janela.getByLabel('Motivo').fill('Turno esquecido aberto');
  await janela.getByRole('button', { name: 'Confirmar encerramento administrativo' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa do dia' })).toBeVisible();
  const filtro = `periodo=mes&mes=${todayIso().slice(0, 7)}`;
  await page.goto(`/operacao/turnos/${sessaoId}?${filtro}`);
  await expect(page.getByText('Motivo: Turno esquecido aberto')).toBeVisible();
  await expect(page.getByText('Conferência de fechamento')).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Voltar ao dashboard' }).click();
  await expect(page).toHaveURL(new RegExp(`/operacao/dashboard\\?${filtro}`));
});

test('TCX-X01 caixa fora do ar ao abrir Comandas mostra o aviso em vez de carregar para sempre', async ({ ops, page, evidence }) => {
  await donoNaOperacao(ops, page);
  await evidence.checkpoint();
  const religar = await derrubar(page, /\/api\/operacao\/caixa\?pontoVendaId=/);
  await page.goto('/operacao/comandas');
  await expect(page.getByText(/Nao foi possivel consultar o caixa/).first()).toBeVisible({ timeout: 12_000 });
  await page.waitForTimeout(1_000);
  await expect(page.getByText(/Nao foi possivel consultar o caixa/).first()).toBeVisible({ timeout: 500 });
  await expect(page.getByText('Nenhuma comanda aberta neste turno'), 'falha não é "nenhuma comanda"').toHaveCount(0);
  await religar();
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByText('Nenhuma comanda aberta neste turno')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Nao foi possivel consultar o caixa/)).toHaveCount(0);
});

test('TCX-S08 rede que cai no meio do uso avisa sem dizer que o caixa fechou', async ({ ops, page }) => {
  await donoNaOperacao(ops, page);
  // A rede cai no meio do uso: avisa, e o que já estava na tela fica.
  await page.goto('/operacao/comandas');
  await expect(page.getByRole('button', { name: 'Abertas (0)' })).toBeVisible();
  const religar = await derrubar(page, /\/api\/operacao\/caixa\?pontoVendaId=/);
  await irPeloMenu(page, 'Quadro');
  await expect(page).toHaveURL(/dashboard/);
  await page.waitForTimeout(5_500); // passa da validade do dado guardado (5 s), para consultar de novo
  await irPeloMenu(page, 'Comandas');
  await expect(page.getByText(/Nao foi possivel consultar o caixa/).first()).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('Abra o caixa para iniciar um novo turno.')).toHaveCount(0);
  await religar();
});

test('TCX-S09 no celular, o caixa aberto mostra o total e as ações cabem sem rolar para o lado', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    const paga = await t.openComanda(t.owner, [t.item('lata')], { identificador: 'Paga' });
    await t.owner.expect(t.pay(t.owner, paga.id, [{ forma: 'PIX', valor: 8 }]), 200, 'pagar');
  } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/caixa', { waitUntil: 'networkidle' });
  await expect(page.getByText('Recebido no turno').locator('xpath=..'), 'o total aparece em destaque').toContainText(reais(8));
  const sangria = page.getByRole('button', { name: 'Sangria', exact: true });
  const suprimento = page.getByRole('button', { name: 'Suprimento', exact: true });
  const [a, b] = [await sangria.boundingBox(), await suprimento.boundingBox()];
  expect(a!.height, 'Sangria fácil de tocar').toBeGreaterThanOrEqual(44);
  expect(Math.abs(a!.y - b!.y), 'Sangria e Suprimento lado a lado').toBeLessThan(2);
  const fechar = page.locator('[data-audit="operacao-caixa-fechar"]');
  const caixaFechar = await fechar.boundingBox();
  expect(caixaFechar!.width, '"Fechar caixa" ocupa a largura').toBeGreaterThan(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
  await fechar.click();
  const janela = page.getByRole('dialog', { name: 'Fechar caixa' });
  await expect(janela.getByRole('textbox', { name: /pix/i })).toBeVisible();
  expect(await janela.evaluate((el) => el.scrollWidth <= el.clientWidth), 'a janela de fechar cabe na tela').toBe(true);
  await janela.getByRole('button', { name: 'Cancelar' }).click();
  await tenant.closeCash();
  await page.reload({ waitUntil: 'networkidle' });
  const abrir = page.locator('[data-audit="operacao-caixa-abrir"]');
  const caixaAbrir = await abrir.boundingBox();
  expect(caixaAbrir!.height, '"Abrir caixa" grande').toBeGreaterThanOrEqual(48);
  expect(caixaAbrir!.width, '"Abrir caixa" ocupa a largura do cartão').toBeGreaterThan(280);
});
