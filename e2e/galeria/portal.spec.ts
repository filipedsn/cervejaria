/**
 * Galeria só do portal do cliente: o caminho inteiro de quem pede pelo celular.
 *
 *   GALERIA_PASTA=portal npm run qa:galeria -- --grep "galeria do portal"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from '../release/support/ops';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');

test('galeria do portal do cliente', async ({ ops, page, evidence }, info) => {
  test.setTimeout(240_000);
  evidence.allowConsole(/.*/);
  const pasta = path.join(RAIZ, info.project.name, 'portal');
  await mkdir(pasta, { recursive: true });
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  const passo = async (nome: string, abrir: () => Promise<unknown>) => {
    try {
      await abrir();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled' });
      const achados = await page.evaluate(textosFracos);
      if (achados.length) fracos[nome] = achados;
    } catch (erro) { faltou.push(`${nome}: ${String(erro).split('\n')[0]}`); }
  };
  const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome }).first().click({ timeout: 5_000 });

  const tenant = await ops.tenant();
  const itens = await tenant.seedCatalog();
  const opcional = await tenant.owner.expect(tenant.owner.post('/api/operacao/produtos', { nome: 'Hambúrguer artesanal da casa com queijo QA', descricao: 'Pão brioche, 180 g de carne e molho', categoriaPdvId: itens.categoriaId, precoUnit: 38, exigePreparo: true, controlaEstoque: false }), 201, 'hambúrguer');
  await tenant.owner.expect(tenant.owner.put(`/api/operacao/cardapios/${itens.cardapioId}`, { nome: 'Cardápio QA', produtoIds: [itens.chope.id, itens.porcao.id, itens.lata.id, itens.agua.id, opcional.id] }), 200, 'cardápio');
  const endereco = `/c/${tenant.slug}/p/${tenant.pointId}`;
  const ir = (rota: string) => page.goto(rota, { waitUntil: 'networkidle' });

  await passo('01 fechado', () => ir(endereco));
  await passo('02 QR inválido', async () => { await ir(`/c/endereco-que-nao-existe/p/${tenant.pointId}`); await page.getByText('Este QR Code não é válido.').waitFor({ timeout: 12_000 }); });
  await passo('03 trailer antigo', () => ir(`/c/${tenant.slug}/t/trailer-inexistente`));
  await passo('04 cadastro antigo', () => ir(`/c/${tenant.slug}/cadastro`));
  await tenant.openCash();
  await tenant.owner.expect(tenant.owner.post('/api/clientes', { nome: 'Ana Souza', telefone: '11987650081' }), 201, 'cliente');
  await passo('05 abrir', () => ir(endereco));
  await passo('06 telefone conhecido', async () => {
    await page.locator('#portal-pdv-telefone').fill('11987650081');
    await page.getByText('Telefone já cadastrado').waitFor({ timeout: 5_000 });
  });
  await passo('07 telefone novo', async () => {
    const busca = page.waitForResponse((resposta) => resposta.url().includes('/cliente-por-telefone'));
    await page.locator('#portal-pdv-telefone').fill('11987650082');
    await busca;
    await page.locator('#portal-pdv-nome').fill('Carla do Portal');
  });
  await passo('08 chopes', async () => { await botao('Abrir comanda'); await page.getByText(/Comanda aberta/).waitFor({ timeout: 5_000 }); await page.getByRole('button', { name: /^Selecionar Tap 01/ }).waitFor({ timeout: 5_000 }); });
  await passo('09 volume', () => botao(/^Selecionar Tap 01/));
  await passo('10 chope escolhido', async () => { await botao(/500 ml/); await botao('Aumentar quantidade'); });
  await passo('11 carrinho', () => botao('Adicionar ao pedido'));
  await passo('12 produtos', () => botao(/^Cardápio /));
  await passo('13 item', () => page.locator('.portal-pdv-product').filter({ hasText: 'Hambúrguer' }).click({ timeout: 5_000 }));
  await passo('14 carrinho cheio', async () => {
    await botao('Adicionar item');
    for (const nome of [/Porção QA/, /Lata QA/, /Água QA/]) { await page.locator('.portal-pdv-product').filter({ hasText: nome }).click({ timeout: 5_000 }); await botao('Adicionar item'); }
  });
  await passo('15 resumo', async () => {
    await botao('Enviar pedido');
    await page.getByRole('button', { name: 'Pedidos (0)' }).waitFor({ timeout: 5_000 });
    await botao('Resumo da conta');
  });
  await passo('16 pagamento pedido', async () => { await botao('Solicitar pagamento'); await page.getByText(/Pagamento solicitado/).first().waitFor({ timeout: 5_000 }); });
  await passo('17 fim do resumo', () => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)));
  await passo('18 sessão expirada', async () => { await page.context().clearCookies(); await page.getByText('Sua sessão expirou').waitFor({ timeout: 8_000 }); });

  // A casa com logo e uma foto clara de fundo: o pior caso para ler o texto que fica fora dos cartões.
  const imagem = async (largura: number, altura: number, claro: boolean) => Buffer.from((await page.evaluate(([w, h, dia]) => {
    const tela = document.createElement('canvas'); tela.width = w as number; tela.height = h as number;
    const c = tela.getContext('2d')!;
    const ceu = c.createLinearGradient(0, 0, 0, tela.height);
    for (const [ponto, cor] of (dia ? [[0, '#ffffff'], [0.5, '#ffe9a8'], [1, '#f2a541']] : [[0, '#0b3d2e'], [1, '#1f8a5b']]) as Array<[number, string]>) ceu.addColorStop(ponto, cor);
    c.fillStyle = ceu; c.fillRect(0, 0, tela.width, tela.height);
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(tela.width / 2, tela.height / 2, tela.width / 3.2, 0, 7); c.fill();
    return tela.toDataURL('image/png').split(',')[1]!;
  }, [largura, altura, claro] as const)), 'base64');
  const enviar = async (rota: string, campo: string, buffer: Buffer) => {
    const resposta = await tenant.owner.ctx.fetch(rota, { method: 'POST', timeout: 15_000, multipart: { [campo]: { name: 'imagem.png', mimeType: 'image/png', buffer } } });
    if (!resposta.ok()) throw new Error(`${rota}: ${resposta.status()}`);
  };
  await passo('19 com logo e foto, abrir', async () => {
    await enviar('/api/cervejaria/branding/logo', 'logo', await imagem(320, 320, false));
    await enviar('/api/cervejaria/branding/portal-background', 'background', await imagem(900, 1600, true));
    await ir(endereco);
    await page.locator('.portal-background-image img').waitFor({ timeout: 5_000 });
  });
  await passo('20 com logo e foto, cardápio', async () => {
    await page.locator('#portal-pdv-telefone').fill('11987650081');
    await page.getByText('Telefone já cadastrado').waitFor({ timeout: 5_000 });
    await botao('Abrir comanda');
    await botao(/^Cardápio /);
  });

  await writeFile(path.join(pasta, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA portal ${info.project.name}: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
