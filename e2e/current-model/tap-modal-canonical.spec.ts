import { entrarComo, expect, test, type Page, type Respostas } from './support/telas';

type Chope = { id: string; nome: string; precos: Record<number, number>; ativo?: boolean; noCardapio?: boolean };
const CHOPES: Chope[] = ['Vinho', 'IPA', 'Pilsen', 'Stout', 'Blend']
  .map((nome, indice) => ({ id: `chope-${nome.toLowerCase()}`, nome: `Chope ${nome}`, precos: { 300: 15 + indice, 473: 22 + indice } }));
const VENDEDOR = ['command.read', 'command.operate', 'payment.receive'];

/** Balcão com cinco torneiras; cada teste muda a montagem e o servidor de mentira responde com ela. */
async function abrirTorneiras(page: Page, respostas: Respostas, opcoes: { montagem?: Array<Chope | null>; pessoa?: 'DONO' | string[]; falhando?: boolean; contexto?: Record<string, unknown> } = {}) {
  const balcao = { montagem: opcoes.montagem ?? [...CHOPES], chopes: CHOPES.map((chope) => ({ ...chope })), consultas: [] as URL[], falhando: opcoes.falhando ?? false };
  const taps = respostas.de('GET', '/api/operacao/caixa/taps', undefined, (corpo) => corpo.taps.some((tap: any) => tap.chopeAtual));
  const tapReal = taps.taps.find((tap: any) => tap.chopeAtual);
  const produtos = respostas.de<any[]>('GET', '/api/operacao/produtos', undefined, (lista) => lista.some((item) => item.volumeMl > 1));
  const chopeReal = produtos.find((item) => item.volumeMl > 1);

  await entrarComo(page, respostas, opcoes.pessoa ?? 'DONO', { contexto: { controlaEstoque: false, ...opcoes.contexto } });
  await page.route('**/api/operacao/caixa/taps?*', (route) => {
    balcao.consultas.push(new URL(route.request().url()));
    if (balcao.falhando) return route.fulfill({ status: 503, json: { error: 'Serviço indisponível' } });
    return route.fulfill({ json: { ...taps, taps: balcao.montagem.map((chope, indice) => ({
      ...tapReal, id: `tap-${indice + 1}`, numero: indice + 1, ativo: true, temMontagemAtiva: Boolean(chope),
      chopeAtual: chope && { ...tapReal.chopeAtual, id: chope.id, nome: chope.nome, ativo: chope.ativo ?? true },
    })) } });
  });
  await page.route('**/api/operacao/produtos?*', (route) => route.fulfill({ json: [
    ...produtos.filter((item) => item.formato !== 'CHOPE'),
    ...balcao.chopes.filter((chope) => chope.ativo !== false && chope.noCardapio !== false).flatMap((chope) => Object.entries(chope.precos).map(([volume, preco]) => ({
      ...chopeReal, id: chope.id, nome: chope.nome, volumeMl: Number(volume), precoUnit: String(preco), precoEfetivo: preco,
    }))),
  ] }));
  await page.goto('/operacao/comandas/venda-avulsa');
  await page.getByRole('button', { name: '+ Item' }).click();
  await page.getByRole('dialog', { name: 'Adicionar item' }).getByRole('button', { name: 'Chopes', exact: true }).click();
  return balcao;
}

const torneira = (page: Page, numero: number, chope: string) => page.getByRole('button', { name: `Selecionar Tap 0${numero}, ${chope}` });
const volume = (page: Page, ml: number) => page.getByRole('button', { name: new RegExp(`^${ml} ml`) });
const adicionar = (page: Page) => page.getByRole('button', { name: 'Adicionar chope à lista' });

for (const width of [1280, 390]) {
  test(`cada torneira lança o próprio chope, volume, preço e quantidade em ${width}px`, async ({ page, respostas }) => {
    await page.setViewportSize({ width, height: 900 });
    const balcao = await abrirTorneiras(page, respostas);
    await expect(volume(page, 300)).toHaveCount(0);
    for (const [indice, chope] of CHOPES.entries()) {
      const botao = torneira(page, indice + 1, chope.nome);
      if (indice === 0) { await botao.focus(); await botao.press('Enter'); } else await botao.click();
      await expect(botao).toHaveAttribute('aria-pressed', 'true');
      await expect(adicionar(page), 'sem volume não adiciona').toBeDisabled();
      await volume(page, 473).click();
      await page.getByRole('button', { name: 'Aumentar quantidade' }).click();
      await expect(page.getByText(`${chope.nome} 473 ml`)).toBeVisible();
      await adicionar(page).click();
    }
    expect(balcao.consultas[0]!.searchParams.get('sessaoCaixaId'), 'a montagem é a do turno aberto').toBe(respostas.caixaAberto().sessao.id);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const vendas: any[] = [];
    await page.route('**/api/operacao/vendas', (route) => { vendas.push(route.request().postDataJSON()); return route.fulfill({ status: 409, json: { error: 'Venda interrompida pelo teste' } }); });
    await page.getByRole('button', { name: /Adicionar à venda/ }).click();
    await page.getByRole('button', { name: /Pagar/ }).click();
    await page.getByRole('button', { name: /Revisar pagamento/ }).click();
    await page.getByRole('button', { name: /Efetuar pagamento/ }).click();
    await expect.poll(() => vendas.length).toBe(1);
    expect(vendas[0].itens).toEqual(CHOPES.map((chope, indice) => expect.objectContaining({ produtoId: chope.id, quantidade: 2, tapId: `tap-${indice + 1}`, volumeMl: 473 })));
  });
}

test('sem torneira e sem chope montado têm avisos diferentes e não mostram atalho a quem não pode montar', async ({ page, respostas }) => {
  const balcao = await abrirTorneiras(page, respostas, { montagem: [], pessoa: VENDEDOR });
  await expect(page.getByText('Nenhuma tap ativa está configurada neste ponto de venda.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir montagem de taps' })).toHaveCount(0);
  balcao.montagem = [null, null, null, null, null];
  await expect(page.getByText('Há 5 taps configuradas, mas nenhuma tem chope montado neste turno.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'Abrir montagem de taps' })).toHaveCount(0);
  await expect(volume(page, 473)).toHaveCount(0);
});

test('quem opera as torneiras recebe o atalho para montar', async ({ page, respostas }) => {
  await abrirTorneiras(page, respostas, { montagem: [null], pessoa: [...VENDEDOR, 'taps.operate'] });
  await expect(page.getByRole('link', { name: 'Abrir montagem de taps' })).toHaveAttribute('href', '/operacao/caixa');
});

test('falha ao consultar as torneiras avisa, permite tentar de novo e não mostra preço', async ({ page, respostas }) => {
  const balcao = await abrirTorneiras(page, respostas, { falhando: true });
  // A tela tenta de novo sozinha antes de avisar.
  await expect(page.getByRole('alert')).toContainText('Não foi possível carregar as taps', { timeout: 20_000 });
  await expect(volume(page, 300)).toHaveCount(0);
  balcao.falhando = false;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(torneira(page, 1, 'Chope Vinho')).toBeVisible();
});

test('chope inativo, fora do cardápio ou sem preço não pode ser lançado', async ({ page, respostas }) => {
  const inativo = { ...CHOPES[0]!, ativo: false };
  const balcao = await abrirTorneiras(page, respostas, { montagem: [inativo, CHOPES[1]!, CHOPES[2]!], pessoa: VENDEDOR });
  balcao.chopes = [inativo, { ...CHOPES[1]!, noCardapio: false }, { ...CHOPES[2]!, precos: { 300: 0 } }];
  await page.reload();
  await page.getByRole('button', { name: '+ Item' }).click();
  await page.getByRole('button', { name: 'Chopes', exact: true }).click();
  for (const [numero, chope, aviso] of [
    [1, 'Chope Vinho', 'Chope Vinho está inativo no catálogo.'],
    [2, 'Chope IPA', 'Chope IPA está montado, mas não foi incluído no cardápio efetivo deste turno.'],
    [3, 'Chope Pilsen', 'Chope Pilsen está no cardápio do turno, mas não tem volume com preço positivo disponível.'],
  ] as const) {
    await torneira(page, numero, chope).click();
    await expect(page.getByText(aviso)).toBeVisible();
    await expect(volume(page, 300)).toHaveCount(0);
  }
});

test('no celular, sem cozinha: o botão da lista fica à vista e o nome não fala em cozinha', async ({ page, respostas }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await abrirTorneiras(page, respostas, { contexto: { temCozinha: false } });
  await torneira(page, 2, 'Chope IPA').click();
  await expect(adicionar(page), 'antes de escolher o volume').toBeInViewport({ ratio: 1 });
  await volume(page, 300).click();
  await expect(adicionar(page)).toBeInViewport({ ratio: 1 });
  await expect(adicionar(page)).toBeEnabled();
  await adicionar(page).click();
  await page.getByRole('button', { name: 'Adicionar à venda' }).click();
  await expect(page.getByText('Chope IPA · 300 ml')).toBeVisible();
  await expect(page.getByLabel('Nome do cliente', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Nome do cliente (cozinha)')).toHaveCount(0);
});

test('trocar de torneira limpa o volume, mesmo com o mesmo chope nas duas', async ({ page, respostas }) => {
  await abrirTorneiras(page, respostas, { montagem: [CHOPES[0]!, CHOPES[0]!] });
  await torneira(page, 1, 'Chope Vinho').click();
  await volume(page, 300).click();
  await expect(volume(page, 300)).toHaveAttribute('aria-pressed', 'true');
  await torneira(page, 2, 'Chope Vinho').click();
  await expect(volume(page, 300)).toHaveAttribute('aria-pressed', 'false');
  await expect(torneira(page, 2, 'Chope Vinho')).toHaveAttribute('aria-pressed', 'true');
  await expect(adicionar(page)).toBeDisabled();
});

test('se a montagem muda com a janela aberta, a escolha anterior é desfeita', async ({ page, respostas }) => {
  const balcao = await abrirTorneiras(page, respostas);
  await torneira(page, 2, 'Chope IPA').click();
  await volume(page, 473).click();
  balcao.montagem = [CHOPES[0]!, CHOPES[3]!];
  await expect(page.getByText(/A montagem ou os preços desta Tap mudaram/)).toBeVisible({ timeout: 20_000 });
  await expect(volume(page, 473)).toHaveCount(0);
  await torneira(page, 2, 'Chope Stout').click();
  await expect(volume(page, 473)).toBeVisible();
});
