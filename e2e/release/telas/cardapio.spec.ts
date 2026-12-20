import { expect, loginPage, test, uniqueSuffix } from '../support/ops';
import { derrubar, donoNaOperacao, escritas, janela } from './apoio';

const aba = (nome: string) => ({ name: nome, exact: true });

test('TCT-S01 selos, preço por volume e ações seguem o produto e a permissão', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.configure({ barEnabled: true });
    await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Caipirinha QA', categoriaPdvId: t.catalog!.categoriaId, precoUnit: 18, exigePreparo: true, estacaoPreparo: 'BAR', controlaEstoque: false }), 201, 'bar');
    await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: 'Combo QA', categoriaPdvId: t.catalog!.categoriaId, combo: true }), 201, 'combo');
  } });
  await page.goto('/operacao/catalogo');
  const linha = (nome: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${nome}`) });
  await expect(linha('Pilsen QA')).toContainText(/300ml: R\$\s12,00/);
  await expect(linha('Pilsen QA')).toContainText(/500ml: R\$\s18,00/);
  await expect(linha('Porção QA')).toContainText('cozinha');
  await expect(linha('Caipirinha QA')).toContainText('bar');
  await expect(linha('Caipirinha QA')).toContainText('sem estoque');
  await expect(linha('Combo QA')).toContainText('combo');
  await expect(linha('Combo QA')).toContainText('a partir de');
  await expect(page.getByRole('button', aba('Composição'))).toHaveCount(1);
  await expect(page.locator('[data-onboarding-target="operacao-add-product"]')).toBeVisible();
  await expect(linha('Lata QA')).toBeVisible();
  expect(tenant.catalog).toBeTruthy();
});

test('TCT-S02 não mostra o cardápio sem saber a configuração do PDV', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const religar = await derrubar(page, /\/api\/operacao\/contexto/);
  await page.goto('/operacao/catalogo');
  // Dá tempo de a tela montar: o que não pode aparecer tem de continuar ausente depois disso.
  await page.waitForTimeout(1_500);
  await expect(page.getByRole('button', aba('Cardápios salvos'))).toHaveCount(0);
  await expect(page.locator('[data-onboarding-target="operacao-add-product"]')).toHaveCount(0);
  await religar();
  await page.reload();
  await expect(page.getByRole('button', aba('Cardápios salvos'))).toBeVisible();
});

test('TCT-S03 produto novo: valida, avisa erro e grava pela tela; fechar descarta (comportamento de hoje)', async ({ ops, page }) => {
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/produtos/categorias', { nome: 'Bebidas QA' }), 201, 'categoria');
  } });
  const envios = escritas(page, '/api/operacao/produtos');
  const nome = `Suco ${uniqueSuffix()}`;
  await page.goto('/operacao/catalogo');
  await page.getByRole('button', aba('+ Produto')).click();
  const novo = janela(page, 'Novo produto');
  await novo.getByLabel('Nome', { exact: true }).fill('rascunho');
  await novo.getByRole('button', aba('Fechar')).click();
  await expect(novo, 'fecha sem perguntar').toHaveCount(0);
  await page.getByRole('button', aba('+ Produto')).click();
  await expect(novo.getByLabel('Nome', { exact: true }), 'o rascunho não volta').toHaveValue('');
  await novo.getByLabel('Nome', { exact: true }).fill(nome);
  // Categoria que já tem chope pede preço por volume; a comum pede um preço só.
  await novo.getByRole('group', { name: 'Categoria do produto' }).getByRole('button', { name: /^Cardápio/ }).click();
  await expect(novo.getByText('Preços por volume')).toBeVisible();
  await novo.getByRole('group', { name: 'Categoria do produto' }).getByRole('button', aba('Bebidas QA')).click();
  await novo.getByLabel('Preço', { exact: true }).fill('0,00');
  await novo.getByRole('button', aba('Salvar')).click();
  await expect(novo.getByText('Informe um preço maior que zero')).toBeVisible();
  expect(envios).toHaveLength(0);
  await novo.getByLabel('Preço', { exact: true }).fill('7,50');
  await novo.getByRole('button', aba('Salvar')).click();
  await expect(novo).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('button', { name: new RegExp(nome) })).toContainText(/R\$\s7,50/);
  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({ metodo: 'POST', corpo: { nome, precoUnit: 7.5, formato: 'OUTRO' } });
  // Renomear não reclassifica o produto.
  await page.getByRole('main').getByRole('button', { name: new RegExp(nome) }).click();
  const editar = janela(page, `Editar — ${nome}`);
  await editar.getByLabel('Nome', { exact: true }).fill(`${nome} novo`);
  await editar.getByRole('button', aba('Salvar')).click();
  await expect(editar).toHaveCount(0);
  expect(envios[1]!.metodo).toBe('PUT');
  expect(envios[1]!.corpo).not.toHaveProperty('tipo');
  expect(envios[1]!.corpo).not.toHaveProperty('formato');
  expect(tenant.catalog).toBeTruthy();
});

test('TCT-S04 combo novo abre a composição em seguida e só grava completo', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/api/operacao/produtos');
  await page.goto('/operacao/catalogo');
  await page.getByRole('button', aba('+ Produto')).click();
  const novo = janela(page, 'Novo produto');
  await novo.getByRole('group', { name: 'Tipo de cadastro' }).getByRole('button', aba('Combo')).click();
  await novo.getByLabel('Nome', { exact: true }).fill('Kit QA');
  await novo.getByRole('button', aba('Salvar')).click();
  await expect(novo.getByText('Selecione uma categoria cadastrada')).toBeVisible();
  envios.length = 0;
  await novo.getByRole('group', { name: 'Categoria do produto' }).getByRole('button').first().click();
  await novo.getByRole('button', aba('Salvar')).click();
  const composicao = janela(page, 'Combo Kit QA');
  await expect(composicao, 'abre sozinha depois de criar').toBeVisible();
  await composicao.getByRole('button', { name: 'Salvar composição' }).click();
  await expect(composicao.getByRole('alert').first()).toBeVisible();
  expect(envios, 'composição incompleta não é enviada').toHaveLength(1);
  await composicao.getByRole('button', aba('Fechado')).click();
  await expect(composicao.getByText('Sempre os mesmos itens. O cliente não escolhe.')).toBeVisible();
});

test('TCT-S05 categorias: rascunho pergunta antes de sair, ordem única e exclusão protegida', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/categorias');
  const nome = `Especiais ${uniqueSuffix()}`;
  await page.goto('/operacao/catalogo');
  await page.getByRole('button', aba('Categorias')).click();
  await page.getByRole('button', aba('+ Categoria')).click();
  const nova = janela(page, 'Nova categoria');
  await nova.getByLabel('Nome', { exact: true }).fill(nome);
  await nova.getByRole('button', aba('Voltar')).click();
  const descartar = janela(page, 'Descartar alterações?');
  await descartar.getByRole('button', aba('Continuar editando')).click();
  await expect(nova.getByLabel('Nome', { exact: true }), 'o rascunho continua').toHaveValue(nome);
  await nova.getByRole('button', aba('Salvar')).click();
  await expect(nova).toHaveCount(0);
  expect(envios).toHaveLength(1);
  expect(envios[0]!.corpo).toEqual({ nome, gamificada: false });
  // Defeito pequeno de hoje: a categoria recém-criada só entra na lista de ordem depois de recarregar.
  await page.reload();
  await page.getByRole('button', aba('Categorias')).click();
  const ordem = page.getByRole('heading', { name: 'Organizar categorias' }).locator('xpath=../..');
  const salvarOrdem = ordem.getByRole('button', aba('Salvar ordem'));
  await expect(salvarOrdem).toBeDisabled();
  await ordem.getByRole('button', { name: `Mover ${nome} para cima` }).click();
  await ordem.getByRole('button', aba('Descartar rascunho')).click();
  await expect(salvarOrdem).toBeDisabled();
  expect(envios, 'mexer na ordem não envia nada').toHaveLength(1);
  await ordem.getByRole('button', { name: `Mover ${nome} para cima` }).click();
  await salvarOrdem.click();
  await expect(salvarOrdem).toBeDisabled();
  expect(envios).toHaveLength(2);
  expect(envios[1]!.metodo).toBe('PUT');
  // Categoria com produto não sai; vazia sai.
  const item = (texto: string | RegExp) => page.getByRole('listitem').filter({ hasText: texto }).filter({ has: page.getByRole('button', aba('Editar')) });
  const excluir = janela(page, 'Excluir categoria');
  const comProdutos = item(/[1-9]\d* produtos/).first();
  await comProdutos.getByRole('button', { name: 'Excluir' }).click();
  await excluir.getByRole('button', aba('Confirmar exclusão')).click();
  await expect(excluir.getByRole('alert')).toBeVisible();
  await excluir.getByRole('button', aba('Voltar')).click();
  await item(nome).getByRole('button', { name: 'Excluir' }).click();
  await excluir.getByRole('button', aba('Confirmar exclusão')).click();
  await expect(excluir).toHaveCount(0);
  await expect(item(nome)).toHaveCount(0);
});

test('TCT-S06 a ordem das categorias é a mesma na comanda e no portal', async ({ ops, page }) => {
  const nomes = ['Zebra QA', 'Alfa QA', 'Meio QA'];
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const ids: string[] = [t.catalog!.lata.id];
    for (const [indice, nome] of nomes.entries()) {
      const categoria = await t.owner.expect(t.owner.post('/api/operacao/produtos/categorias', { nome }), 201, nome);
      const produto = await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome: `Item ${indice}`, categoriaPdvId: categoria.id, precoUnit: 5, controlaEstoque: false }), 201, nome);
      ids.push(produto.id);
    }
    const atual = await t.owner.expect(t.owner.get('/api/produtos/categorias-comanda/ordem'), 200, 'ordem');
    await t.owner.expect(t.owner.put('/api/produtos/categorias-comanda/ordem', { ordem: [...nomes, ...atual.ordem.filter((nome: string) => !nomes.includes(nome))] }), 200, 'ordenar');
    const cardapio = await t.owner.expect(t.owner.post('/api/operacao/cardapios', { nome: 'Ordenado', produtoIds: ids }), 201, 'cardápio');
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, cardapioId: cardapio.id }), 201, 'abrir');
  } });
  const emOrdem = async (texto: string) => {
    const posicoes = nomes.map((nome) => texto.toLowerCase().indexOf(nome.toLowerCase()));
    expect(posicoes.every((posicao) => posicao >= 0), JSON.stringify(posicoes)).toBe(true);
    expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
  };
  const comanda = await tenant.openComanda(tenant.owner, [], { clienteNome: 'Ordem Qa', clienteTelefone: '11987650061' });
  await page.goto(`/operacao/comandas/${comanda.id}`);
  await page.getByRole('button', { name: '+ Itens' }).first().click();
  await expect(page.getByRole('dialog')).toContainText(/Meio QA/i);
  await emOrdem(await page.getByRole('dialog').innerText());
  await page.goto(`/c/${tenant.slug}/p/${tenant.pointId}`, { waitUntil: 'networkidle' });
  await page.locator('#portal-pdv-telefone').fill('11987650061');
  await page.getByRole('button', { name: 'Abrir comanda' }).click();
  await expect(page.getByRole('button', { name: 'Meio QA' })).toBeVisible();
  await emOrdem(await page.locator('body').innerText());
});

test('TCT-X01 funcionário sem acesso ao cardápio não vê manutenção', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  await tenant.openCash();
  const pessoa = await tenant.staff('turno', ['command.read', 'catalog.shift.manage']);
  await evidence.checkpoint();
  await loginPage(page, pessoa.email, pessoa.senha);
  await page.goto('/operacao/catalogo', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-onboarding-target="operacao-add-product"]')).toHaveCount(0);
  await expect(page.getByRole('button', aba('Editar'))).toHaveCount(0);
});

test('TCT-S07 no celular, nome longo aparece inteiro, por categoria, e as ações são fáceis de tocar', async ({ ops, page }) => {
  const nome = 'Caipirinha de limão com cachaça artesanal QA';
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/produtos', { nome, categoriaPdvId: t.catalog!.categoriaId, precoUnit: 18, controlaEstoque: false }), 201, 'nome longo');
  } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/catalogo', { waitUntil: 'networkidle' });
  await expect(page.getByRole('main').getByRole('heading', { name: /· \d+$/ }).first(), 'os produtos vêm agrupados por categoria').toBeVisible();
  const item = page.getByRole('listitem').filter({ hasText: nome });
  const titulo = item.getByText(nome, { exact: true });
  expect(await titulo.evaluate((texto) => texto.scrollWidth <= texto.clientWidth), 'o nome aparece inteiro').toBe(true);
  for (const acao of ['Desativar', 'Editar', 'Opcionais']) {
    const caixa = await item.getByRole('button', aba(acao)).boundingBox();
    expect(caixa!.height, `${acao}: 44 px ou mais`).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nada sai para o lado').toBe(true);
});
