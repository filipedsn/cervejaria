import { entrarComo, expect, test, type Page, type Respostas } from './support/telas';

const GRUPOS = ['Atendimento', 'Caixa e pagamentos', 'Cozinha', 'Bar', 'Estoque', 'Catálogo', 'Clientes', 'Agenda e TAPs', 'Dashboard e relatórios'];
const TOTAL_DE_PERMISSOES = 31;
const NOME_LONGO = 'Atendente com nome extremamente longo para validar o layout responsivo';
const EMAIL_LONGO = 'email.de.usuario.muito.extenso.para.validar.ausencia.de.overflow@example.invalid';

async function setup(page: Page, respostas: Respostas) {
  let permissions = ['command.read'];
  let failNext = false;
  let release: (() => void) | undefined;
  let hold = false;
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const creates: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const equipe = respostas.de<any[]>('GET', '/api/usuarios');
  const dono = equipe.find((pessoa) => pessoa.papel === 'DONO');
  const atendente = equipe.find((pessoa) => pessoa.papel === 'ATENDENTE');
  const staff = () => ({ ...atendente, id: 'ui-staff', nome: 'Atendente QA', email: 'staff@example.invalid', permissoesOperacao: [...permissions] });
  await entrarComo(page, respostas, 'DONO');
  await page.route('**/api/usuarios', (route) => {
    if (route.request().method() === 'POST') {
      creates.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: respostas.de('POST', '/api/usuarios') });
    }
    return route.fulfill({ json: [dono, staff(), { ...staff(), id: 'ui-other', nome: NOME_LONGO, email: EMAIL_LONGO }] });
  });
  await page.route('**/api/usuarios/ui-staff/permissoes-operacao', async (route) => {
    const body = route.request().postDataJSON();
    writes.push({ path: new URL(route.request().url()).pathname, body });
    if (hold) await new Promise<void>((resolve) => { release = resolve; });
    if (failNext) { failNext = false; return route.fulfill({ status: 500, json: { error: 'Falha simulada ao salvar' } }); }
    permissions = [...body.permissoesOperacao];
    return route.fulfill({ json: respostas.de('PATCH', '/api/usuarios/ui-staff/permissoes-operacao', { id: 'ui-staff', permissoesOperacao: permissions }) });
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/operacao/configuracoes/equipe');
  await expect(page.getByText('Atendente QA', { exact: true })).toBeVisible();
  return { writes, creates, errors, fail: () => { failNext = true; }, hold: () => { hold = true; }, release: () => { hold = false; release?.(); } };
}

async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Gerenciar acessos de Atendente QA', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Gerenciar acessos', exact: true });
  await expect(editor).toBeVisible();
  return editor;
}

async function checkLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const editor = page.getByRole('dialog');
  const bounds = await editor.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  for (const button of await editor.locator('footer button').all()) {
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = await button.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  expect(await editor.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
}

for (const width of [390, 768]) {
  test.describe(width + 'px', () => {
    test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });

    test('lista compacta, todos os grupos e cancelamento sem PATCH', async ({ page, respostas }, testInfo) => {
      const api = await setup(page, respostas);
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Gerenciar acessos de/ })).toHaveCount(2);
      await expect(page.getByRole('button', { name: /Gerenciar acessos de Owner/ })).toHaveCount(0);
      await expect(page.getByText(/Acesso integral/)).toHaveCount(0);
      await expect(page.getByText('Proprietário', { exact: true })).toBeVisible();
      await expect(page.getByText('Atendente', { exact: true })).toHaveCount(0);
      await expect(page.getByText('Gerenciar acessos', { exact: true })).toHaveCount(0);
      const longNameButton = page.getByRole('button', { name: `Gerenciar acessos de ${NOME_LONGO}`, exact: true });
      await expect(longNameButton).toHaveText('Acessos');
      expect((await longNameButton.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect((await longNameButton.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const longNameRow = page.getByTestId('employee-list').locator('> div').filter({ has: longNameButton });
      const nameIsTruncated = await longNameRow.locator('p').first().evaluate(element => element.scrollWidth > element.clientWidth);
      if (width === 390) expect(nameIsTruncated).toBe(true);
      await longNameButton.click();
      const longNameEditor = page.getByRole('dialog', { name: 'Gerenciar acessos', exact: true });
      await expect(longNameEditor.getByText(NOME_LONGO, { exact: true })).toBeVisible();
      await expect(longNameEditor.locator('p').nth(1)).toContainText(EMAIL_LONGO);
      await longNameEditor.getByRole('button', { name: 'Voltar', exact: true }).click();
      await expect(longNameEditor).toHaveCount(0);
      expect((await page.getByRole('button', { name: '+ Novo Atendente' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const listScreenshot = testInfo.outputPath('compact-list.png');
      await page.screenshot({ path: listScreenshot, fullPage: true });
      await testInfo.attach('compact-list', { path: listScreenshot, contentType: 'image/png' });
      const editor = await openEditor(page);
      await expect(editor.getByText('staff@example.invalid', { exact: false })).toBeVisible();
      await expect(editor.getByRole('button', { name: 'Fechar', exact: true })).toHaveCount(0);
      const backButton = editor.getByRole('button', { name: 'Voltar', exact: true });
      await expect(backButton).toHaveClass(/touch-btn-orange/);
      await expect(editor.getByRole('button', { name: 'Cancelar', exact: true })).toHaveCount(0);
      await expect(editor.locator('summary')).toHaveCount(GRUPOS.length);
      for (const [index, group] of GRUPOS.entries()) {
        const summary = editor.locator('summary').nth(index);
        await expect(summary).toContainText(group);
        expect((await summary.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await summary.click();
      }
      await expect(editor.getByRole('checkbox')).toHaveCount(TOTAL_DE_PERMISSOES);
      expect(new Set(await editor.getByRole('checkbox').evaluateAll(elements => elements.map(element => element.getAttribute('aria-label')))).size).toBe(TOTAL_DE_PERMISSOES);
      for (const checkbox of await editor.getByRole('checkbox').all()) {
        expect((await checkbox.locator('..').boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await editor.getByRole('checkbox', { name: 'Fechar caixa', exact: true }).check();
      await expect(editor.getByRole('checkbox', { name: 'Visualizar valores do caixa' })).not.toBeChecked();
      await expect(editor.locator('summary').nth(1)).toContainText('(1/7)');
      await expect(editor.getByText(/Exige também Visualizar valores do caixa/)).toBeVisible();
      expect(api.writes).toEqual([]);
      await checkLayout(page);
      const editorScreenshot = testInfo.outputPath('grouped-editor.png');
      await editor.screenshot({ path: editorScreenshot });
      await testInfo.attach('grouped-editor', { path: editorScreenshot, contentType: 'image/png' });
      await backButton.click();
      await page.getByRole('alertdialog', { name: /^Descartar as alterações/ }).getByRole('button', { name: 'Continuar editando' }).click();
      await expect(editor).toBeVisible();
      await expect(editor.getByRole('checkbox', { name: 'Fechar caixa', exact: true })).toBeChecked();
      await backButton.click();
      await page.getByRole('alertdialog', { name: /^Descartar as alterações/ }).getByRole('button', { name: 'Descartar' }).click();
      await expect(editor).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Gerenciar acessos de Atendente QA', exact: true })).toBeFocused();
      const reopened = await openEditor(page);
      await reopened.locator('summary').nth(1).click();
      await expect(reopened.getByRole('checkbox', { name: 'Fechar caixa', exact: true })).not.toBeChecked();
      await reopened.locator('summary').nth(0).click();
      await expect(reopened.getByRole('checkbox', { name: 'Consultar comandas' })).toBeChecked();
      await reopened.getByRole('button', { name: 'Voltar', exact: true }).click();
      await expect(reopened).toHaveCount(0);
      expect(api.writes).toEqual([]);
      expect(api.errors).toEqual([]);
    });

    test('salva uma vez na pessoa certa, mantém o que já tinha e reabre confirmado', async ({ page, respostas }) => {
      const api = await setup(page, respostas);
      const editor = await openEditor(page);
      await editor.locator('summary').nth(1).click();
      await editor.getByRole('checkbox', { name: 'Abrir caixa', exact: true }).check();
      await editor.getByRole('checkbox', { name: 'Fechar caixa', exact: true }).check();
      expect(api.writes).toEqual([]);
      api.hold();
      await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
      await expect.poll(() => api.writes.length).toBe(1);
      await expect(editor.getByRole('button', { name: 'Salvando...' })).toBeDisabled();
      await expect(editor.getByRole('button', { name: 'Voltar' })).toBeDisabled();
      await editor.getByRole('button', { name: 'Salvando...' }).evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
      await page.keyboard.press('Escape');
      await expect(editor).toBeVisible();
      expect(api.writes).toEqual([{ path: '/api/usuarios/ui-staff/permissoes-operacao', body: { permissoesOperacao: ['command.read', 'cash.open', 'cash.close'] } }]);
      api.release();
      await expect(editor).toHaveCount(0);
      await page.reload();
      const reopened = await openEditor(page);
      await reopened.locator('summary').nth(1).click();
      await expect(reopened.getByRole('checkbox', { name: 'Abrir caixa', exact: true })).toBeChecked();
      await expect(reopened.getByRole('checkbox', { name: 'Fechar caixa', exact: true })).toBeChecked();
      await expect(reopened.getByRole('checkbox', { name: 'Visualizar valores do caixa' })).not.toBeChecked();
      expect(api.writes).toHaveLength(1);
      expect(api.errors).toEqual([]);
    });

    test('erro mantem rascunho e permite retry; fechar e Escape confirmam descarte', async ({ page, respostas }) => {
      const api = await setup(page, respostas);
      const editor = await openEditor(page);
      await editor.locator('summary').nth(0).click();
      await editor.getByRole('checkbox', { name: 'Consultar comandas' }).uncheck();
      api.fail();
      await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
      await expect(editor.getByRole('alert')).toContainText('Falha simulada');
      await expect(editor.getByRole('checkbox', { name: 'Consultar comandas' })).not.toBeChecked();
      await editor.getByRole('button', { name: 'Voltar', exact: true }).click();
      await page.getByRole('alertdialog', { name: /^Descartar as alterações/ }).getByRole('button', { name: 'Continuar editando' }).click();
      await expect(editor).toBeVisible();
      await expect(editor.getByRole('checkbox', { name: 'Consultar comandas' })).not.toBeChecked();
      await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
      await expect(editor).toHaveCount(0);
      expect(api.writes.map(write => write.body)).toEqual([{ permissoesOperacao: [] }, { permissoesOperacao: [] }]);
      const reopened = await openEditor(page);
      await reopened.locator('summary').nth(0).click();
      await expect(reopened.getByRole('checkbox', { name: 'Consultar comandas' })).not.toBeChecked();
      await reopened.getByRole('checkbox', { name: 'Consultar comandas' }).check();
      await page.keyboard.press('Escape');
      await page.getByRole('alertdialog', { name: /^Descartar as alterações/ }).getByRole('button', { name: 'Descartar' }).click();
      await expect(reopened).toHaveCount(0);
      expect(api.writes).toHaveLength(2);
      expect(api.errors).toEqual([]);
    });

    test('cadastro reutiliza grupos sem concessoes iniciais e acoes fixas', async ({ page, respostas }) => {
      const api = await setup(page, respostas);
      await page.getByRole('button', { name: '+ Novo Atendente' }).click();
      const editor = page.getByRole('dialog', { name: 'Novo Atendente' });
      await editor.getByLabel('Nome', { exact: true }).fill('Novo QA');
      await editor.getByLabel('E-mail', { exact: true }).fill('new@example.invalid');
      await editor.getByLabel('Senha inicial', { exact: true }).fill('Teste123!');
      await editor.getByLabel('Confirmar senha', { exact: true }).fill('Teste123!');
      for (const summary of await editor.locator('summary').all()) await summary.click();
      await expect(editor.getByRole('checkbox')).toHaveCount(TOTAL_DE_PERMISSOES);
      await expect(editor.locator('input[type=checkbox]:checked')).toHaveCount(0);
      await checkLayout(page);
      // A short viewport approximates the space remaining above a mobile keyboard.
      await page.setViewportSize({ width, height: 460 });
      await checkLayout(page);
      // Some browsers shrink only visualViewport while the layout viewport stays tall.
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 300 });
        Object.defineProperty(window.visualViewport!, 'offsetTop', { configurable: true, value: 30 });
        window.visualViewport!.dispatchEvent(new Event('resize'));
      });
      const footerBox = await editor.locator('footer').boundingBox();
      expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(330);
      await editor.getByRole('button', { name: 'Cadastrar', exact: true }).click();
      await expect(editor).toHaveCount(0);
      expect(api.creates).toEqual([{ nome: 'Novo QA', email: 'new@example.invalid', senha: 'Teste123!', permissoesOperacao: [] }]);
      expect(api.writes).toEqual([]);
      expect(api.errors).toEqual([]);
    });

    test('cadastro descarta selecoes locais e reabre vazio', async ({ page, respostas }) => {
      const api = await setup(page, respostas);
      await page.getByRole('button', { name: '+ Novo Atendente' }).click();
      const editor = page.getByRole('dialog', { name: 'Novo Atendente' });
      await editor.locator('summary').nth(1).click();
      await editor.getByRole('checkbox', { name: 'Abrir caixa', exact: true }).check();
      expect(api.writes).toEqual([]); expect(api.creates).toEqual([]);
      await editor.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await page.getByRole('button', { name: '+ Novo Atendente' }).click();
      await editor.locator('summary').nth(1).click();
      await expect(editor.getByRole('checkbox', { name: 'Abrir caixa', exact: true })).not.toBeChecked();
      await expect(editor.locator('summary').nth(1)).toContainText('(0/7)');
      expect(api.errors).toEqual([]);
    });
  });
}
