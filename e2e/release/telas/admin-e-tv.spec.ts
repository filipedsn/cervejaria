import type { Page } from '@playwright/test';
import { expect, loginPage, seed, strongPassword, test, todayIso, uniquePhone, uniqueSuffix } from '../support/ops';
import { abrirCaixaComAgenda, donoNaOperacao, escritas, janela } from './apoio';

const campo = (onde: ReturnType<Page['getByRole']>, rotulo: string) => onde.getByLabel(rotulo, { exact: true });

test('TAD-S01 administrador cadastra a empresa pela tela, edita o nome e a desativa', async ({ ops, page }) => {
  const admin = await ops.admin();
  const sufixo = uniqueSuffix();
  const nome = `Empresa Tela ${sufixo}`;
  const senha = strongPassword();
  await loginPage(page, seed.admin.email, seed.admin.password);
  await page.goto('/admin/cervejarias');
  await page.getByRole('button', { name: '+ Nova Empresa' }).click();
  const cadastro = janela(page, 'Cadastrar Empresa');
  await campo(cadastro, 'Nome da empresa').fill(nome);
  await campo(cadastro, 'Nome do proprietário').fill('Dono Tela');
  await campo(cadastro, 'E-mail do proprietário').fill(`dono-${sufixo}@example.invalid`);
  const senhas = cadastro.locator('input[type="password"]');
  await senhas.nth(0).fill(senha);
  await senhas.nth(1).fill(senha);
  await cadastro.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect(cadastro).toHaveCount(0);
  const empresa = async () => (await admin.expect(admin.get('/api/admin/cervejarias'), 200, 'listar')).find((item: { nome: string }) => item.nome.includes(sufixo));
  expect(await empresa()).toMatchObject({ nome, ativo: true });

  // A mesma empresa aparece em tabela (tela larga) ou em cartão (celular).
  const bloco = page.getByText(new RegExp(sufixo)).filter({ visible: true }).first().locator('xpath=ancestor::*[.//button[normalize-space()="Editar"]][1]');
  await bloco.getByRole('button', { name: 'Editar' }).click();
  const edicao = page.getByRole('dialog').filter({ visible: true });
  await campo(edicao, 'Nome da empresa').fill(`${nome} Nova`);
  await edicao.getByRole('button', { name: /^Salvar/ }).click();
  await expect(edicao).toHaveCount(0);
  await expect.poll(async () => (await empresa()).nome).toBe(`${nome} Nova`);

  const pergunta = page.getByRole('alertdialog', { name: /^Desativar/ });
  await bloco.getByRole('button', { name: 'Desativar empresa' }).click();
  await pergunta.getByRole('button', { name: 'Voltar' }).click();
  await expect(pergunta).toHaveCount(0);
  expect((await empresa()).ativo, 'desistiu: continua ativa').toBe(true);
  await bloco.getByRole('button', { name: 'Desativar empresa' }).click();
  await pergunta.getByRole('button', { name: 'Desativar' }).click();
  await expect.poll(async () => (await empresa()).ativo).toBe(false);
});

test('TTV-S01 ranking na TV mostra o consumo do turno, atualiza sozinho e entra em tela cheia', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page);
  const sessao = (await tenant.cashState()).sessao.id;
  await tenant.openComanda(tenant.owner, [tenant.chopeItem(500, 2)], { clienteNome: 'Primeira Caneca', clienteTelefone: uniquePhone() });
  await page.goto(`/operacao/ranking/tv?pontoVendaId=${tenant.pointId}&dia=${todayIso()}&sessaoCaixaId=${sessao}`);
  await expect(page.getByText(/Primeira Caneca/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' }), 'a TV não tem menu').toHaveCount(0);
  await tenant.openComanda(tenant.owner, [tenant.chopeItem(700, 3)], { clienteNome: 'Segunda Caneca', clienteTelefone: uniquePhone() });
  await expect(page.getByText(/Segunda Caneca/).filter({ visible: true }).first(), 'sem recarregar').toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Tela cheia do navegador' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.getByRole('button', { name: 'Sair da tela cheia do navegador' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
});

test('TAD-S02 administração: cartões no celular, tabela no computador e configurações sem perder o que foi digitado', async ({ ops, page }) => {
  const admin = await ops.admin();
  const sufixo = uniqueSuffix();
  const daquiDoisDias = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).getDate();
  const { cervejaria } = await admin.expect(admin.post('/api/admin/cervejarias/provision', {
    nome: `Bar Parado ${sufixo}`, dono: { nome: 'Dona Parada', email: `parada-${sufixo}@example.invalid`, senha: strongPassword() },
    dataInicioContrato: '2026-03-10', diaVencimento: daquiDoisDias,
  }), 201, 'empresa com contrato');
  await admin.expect(admin.patch(`/api/admin/cervejarias/${cervejaria.id}/ativo`, { ativo: false }), 200, 'desativar');
  const nadaSai = (onde: string) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${onde}: nada sai para o lado`).toBe(true);

  // O ambiente de teste só tem o mês corrente: a lista ganha um mês anterior para poder escolher.
  await page.route('**/api/admin/metricas/meses', (rota) => rota.fulfill({ json: { meses: [{ chave: '2026-12', label: 'dez. de 2026' }, { chave: '2026-11', label: 'nov. de 2026' }] } }));
  await page.setViewportSize({ width: 360, height: 740 });
  await loginPage(page, seed.admin.email, seed.admin.password);
  await page.goto('/admin/cervejarias', { waitUntil: 'networkidle' });
  const cartao = page.getByRole('article').filter({ has: page.getByRole('heading', { name: `Bar Parado ${sufixo}` }) });
  await expect(cartao).toContainText('Inativa');
  await expect(cartao).toContainText('Fechado');
  await expect(cartao).toContainText(/Vence em [123] dias|Vence amanhã/);
  await expect(cartao).toContainText('Desde 10/03/2026');
  await expect(cartao.getByRole('button', { name: 'Ativar empresa' })).toHaveAttribute('aria-pressed', 'false');
  for (const alvo of [page.getByRole('button', { name: 'Sair' }), page.getByLabel('Mês das métricas'), page.getByRole('button', { name: '+ Nova Empresa' }), cartao.getByRole('button', { name: 'Editar' })]) {
    expect((await alvo.filter({ visible: true }).boundingBox())!.height, 'fácil de tocar').toBeGreaterThanOrEqual(44);
  }
  await nadaSai('empresas');

  const outroMes = page.waitForRequest((pedido) => /cervejarias\?mes=2026-11/.test(pedido.url()));
  await page.getByLabel('Mês das métricas').selectOption({ index: 1 });
  await outroMes;

  await page.getByRole('button', { name: '+ Nova Empresa' }).click();
  const cadastro = janela(page, 'Cadastrar Empresa');
  for (const rotulo of ['Nome da empresa', 'Nome do proprietário', 'E-mail do proprietário', 'Senha inicial', 'Confirmar senha', 'Início do contrato', 'Dia de vencimento']) {
    await expect(cadastro.getByLabel(rotulo, { exact: true }), rotulo).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(cadastro).toHaveCount(0);

  // As configurações valem para todo o ambiente de teste: o envio é conferido e respondido aqui mesmo.
  const atuais = await admin.expect(admin.get('/api/admin/settings'), 200, 'configurações');
  const envios = escritas(page, '/api/admin/settings');
  await page.route('**/api/admin/settings', (rota) => (rota.request().method() === 'PATCH' ? rota.fulfill({ json: atuais }) : rota.fallback()));
  await page.getByRole('link', { name: 'Configurações' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Escuro' }).filter({ visible: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'E-mail (SMTP)' }).click();
  await page.getByRole('button', { name: 'Habilitar envio de e-mails via SMTP' }).click();
  await page.getByLabel('Servidor (host)').fill('smtp.exemplo.invalid');
  await page.getByLabel('Porta', { exact: true }).fill('465');
  await page.getByRole('button', { name: 'SSL/TLS (porta 465)' }).click();
  await nadaSai('e-mail');
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  await page.getByRole('button', { name: 'Backups habilitados' }).click();
  await page.getByLabel('Guardar por (dias)').fill('21');
  await page.getByLabel('Horário (0 a 23 h)').fill('5');
  await nadaSai('backup');
  await page.getByRole('button', { name: 'Salvar configurações' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Configurações salvas com sucesso.' })).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toMatchObject({
    smtp: { enabled: !atuais.smtp.enabled, host: 'smtp.exemplo.invalid', port: 465, secure: !atuais.smtp.secure },
    backup: { enabled: !atuais.backup.enabled, retentionDays: 21, scheduleHour: 5 },
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/admin/cervejarias', { waitUntil: 'networkidle' });
  const linha = page.getByRole('row').filter({ hasText: `Bar Parado ${sufixo}` });
  await expect(linha).toContainText(`Dona Parada · parada-${sufixo}@example.invalid`);
  await expect(linha.getByRole('button', { name: 'Editar' })).toBeVisible();
  await expect(cartao, 'no computador é só a tabela').toBeHidden();
  await nadaSai('tabela');
});

test('TTV-S02 ranking no celular: rodapé não cobre a lista, pódio em destaque e período fácil de tocar', async ({ ops, page }) => {
  const nomes = ['Primeira', 'Segunda', 'Terceira', 'Quarta', 'Quinta', 'Sexta', 'Sétima', 'Oitava', 'Nona', 'Décima'].map((nome) => `${nome} Caneca`);
  let endereco = '';
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    endereco = await abrirCaixaComAgenda(t);
    for (const [i, clienteNome] of nomes.entries()) await t.openComanda(t.owner, [t.chopeItem(300, nomes.length + 1 - i)], { clienteNome, clienteTelefone: uniquePhone() });
  } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const tela of [{ width: 390, height: 844 }, { width: 360, height: 600 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(tela);
    await page.goto(endereco, { waitUntil: 'networkidle' });
    const lugar = (i: number) => page.getByRole('article', { name: `${i + 1}º lugar: ${nomes[i]}` });
    await expect(lugar(0)).toContainText('Líder do ranking');
    await expect(page.getByText('3,30 L', { exact: true }), 'o consumo do líder aparece uma vez só').toHaveCount(1);
    await expect(lugar(1)).toContainText('91% do líder');
    await expect(lugar(3)).toContainText(/4º\s*Quarta Caneca\s*2,40 L/);
    await expect(page.getByRole('region', { name: 'Indicadores do ranking' })).toContainText(/10\s*participantes.*19,5 L\s*consumidos.*0,30 L.*do 1º para o 2º/);
    await lugar(9).scrollIntoViewIfNeeded();
    const [ultimo, rodape] = [(await lugar(9).boundingBox())!, (await page.getByRole('contentinfo').boundingBox())!];
    expect(ultimo.y + ultimo.height, 'a última posição aparece inteira, acima do rodapé').toBeLessThanOrEqual(rodape.y);
    expect(rodape.y + rodape.height, 'o rodapé cabe na tela').toBeLessThanOrEqual(tela.height);
    const periodos = page.getByRole('group', { name: 'Período do ranking' }).getByRole('button');
    await expect(periodos).toHaveText(['Turno', 'Dia', 'Mensal', 'Geral']);
    for (const periodo of await periodos.all()) {
      expect((await periodo.boundingBox())!.height, 'fácil de tocar').toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => [...document.querySelectorAll('.qt-tv *')].filter((parte) => parte.getBoundingClientRect().right > window.innerWidth + 1).length), 'nada sai para o lado').toBe(0);
  }
  await page.getByRole('link', { name: 'Voltar para Comandas' }).click();
  await expect(page).toHaveURL(/\/operacao\/comandas/);
});
