import type { Page } from '@playwright/test';
import { expect, loginPage, seed, strongPassword, test, todayIso, uniquePhone, uniqueSuffix } from '../support/ops';
import { donoNaOperacao, janela } from './apoio';

/** Os rótulos desta tela não estão ligados aos campos; o campo é o primeiro depois do rótulo. */
const campo = (onde: ReturnType<Page['getByRole']>, rotulo: string) => onde.getByText(rotulo, { exact: true }).locator('xpath=following::input[1]');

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
