/**
 * Galeria das TVs (cozinha, bar e ranking) em TV, tablet e celular, com o app no claro e no escuro.
 *
 *   GALERIA_PASTA=tv npm run qa:galeria -- --project=galeria-computador --grep "galeria das TVs"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, uniquePhone } from '../release/support/ops';
import { abrirCaixaComAgenda, donoNaOperacao } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');
const TELAS = { tv: [1920, 1080], tablet: [1180, 820], celular: [390, 844] } as const;

test('galeria das TVs', async ({ ops, page, evidence }) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  let ranking = '';
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const o = t.owner;
    await t.configure({ barEnabled: true, whatsappPedidoProntoEnabled: true, whatsappPedidoProntoNaCozinha: true });
    const { categoriaId, opcional } = t.catalog!;
    const criar = (nome: string, estacaoPreparo = 'COZINHA') => o.expect(o.post('/api/operacao/produtos', { nome, categoriaPdvId: categoriaId, precoUnit: 25, exigePreparo: true, estacaoPreparo, controlaEstoque: false }), 201, nome);
    const [burger, fritas, coxinha, costela] = [await criar('Burger artesanal'), await criar('Porção de fritas'), await criar('Coxinha de frango'), await criar('Costela BBQ')];
    const [caipirinha, gin, mojito] = [await criar('Caipirinha de limão', 'BAR'), await criar('Gin tônica', 'BAR'), await criar('Mojito', 'BAR')];
    const { cardapioId, chope, porcao } = t.catalog!;
    await o.expect(o.put(`/api/operacao/cardapios/${cardapioId}`, { nome: 'Cardápio QA', produtoIds: [chope, porcao, burger, fritas, coxinha, costela, caipirinha, gin, mojito].map((produto) => produto.id) }), 200, 'cardápio');
    ranking = await abrirCaixaComAgenda(t);
    const item = (produto: { id: string }, quantidade = 1, extras = {}) => ({ produtoId: produto.id, quantidade, ...extras });
    const pedir = async (estacao: string, identificador: string, itens: unknown[], etapas: string[] = [], extras = {}) => {
      const { pedidos } = await t.openComanda(o, itens, { identificador, ...extras });
      let atual = 'RECEBIDO';
      for (const status of etapas) { await o.expect(o.patch(`/api/operacao/${estacao}/${pedidos[0].id}/status`, { status, expectedStatus: atual }), 200, status); atual = status; }
    };
    await pedir('cozinha', 'Mesa 1', [item(burger, 1, { paraViagem: true, observacao: 'Sem molho' }), t.porcaoItem(1, { opcionais: [{ opcionalId: opcional.id, quantidade: 1 }] })], ['EM_PREPARO', 'PRONTO'], { clienteNome: 'Marina', clienteTelefone: uniquePhone() });
    await pedir('cozinha', 'Mesa 4', [item(fritas), item(coxinha, 2)], ['EM_PREPARO']);
    await pedir('cozinha', 'Aniversário da turma do escritório', [item(costela, 2), item(fritas, 3)], ['EM_PREPARO']);
    await pedir('cozinha', 'Mesa 5', [item(costela)], ['CANCELAMENTO_PENDENTE']);
    await pedir('cozinha', 'Balcão', [item(burger, 2), item(fritas)]);
    await pedir('cozinha', 'Mesa 9', [item(coxinha, 1, { observacao: 'Bem passada' })]);
    await pedir('bar', 'Mesa 2', [item(caipirinha, 2, { observacao: 'Pouco gelo' })], ['EM_PREPARO']);
    await pedir('bar', 'Mesa 7', [item(gin), item(mojito)], ['EM_PREPARO', 'PRONTO']);
    await pedir('bar', 'Varanda', [item(mojito, 2)]);
    for (const [i, clienteNome] of ['Marina', 'Otávio', 'Marcos', 'Ana Clara', 'Ricardo', 'Juliana', 'Bruno', 'Camila', 'Diego', 'Fernanda', 'Gustavo', 'Helena', 'Igor', 'Larissa'].entries()) {
      await t.openComanda(o, [t.chopeItem(300, 15 - i)], { clienteNome, clienteTelefone: uniquePhone(), identificador: `Chope ${i + 1}` });
    }
  } });
  for (const tema of ['claro', 'escuro'] as const) {
    for (const [tela, [width, height]] of Object.entries(TELAS)) {
      const pasta = path.join(RAIZ, tela, tema);
      await mkdir(pasta, { recursive: true });
      await page.setViewportSize({ width, height });
      const passo = async (nome: string, rota: string, abrir: () => Promise<unknown> = async () => {}) => {
        try {
          await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
          await page.goto(rota, { waitUntil: 'networkidle' });
          await abrir();
          await page.waitForTimeout(300);
          await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled' });
          const achados = await page.evaluate(textosFracos);
          if (achados.length) fracos[`${tela} ${tema} ${nome}`] = achados;
        } catch (erro) { faltou.push(`${tela} ${tema} ${nome}: ${String(erro).split('\n')[0]}`); }
      };
      const botao = (nome: string | RegExp) => page.getByRole('button', { name: nome }).first().click({ timeout: 5_000 });
      await passo('01 cozinha', '/operacao/cozinha/tv');
      await passo('02 resumo', '/operacao/cozinha/tv', () => botao('Abrir resumo da fila por status'));
      await passo('03 cancelar pedido', '/operacao/cozinha/tv', () => botao('Cancelar pedido'));
      await passo('04 cancelar parte do item', '/operacao/cozinha/tv', () => botao('Cancelar Costela BBQ'));
      await passo('05 bar', '/operacao/bar/tv');
      await passo('06 ranking', ranking);
      await passo('07 ranking sem caixa', '/operacao/ranking/tv');
    }
  }
  await writeFile(path.join(RAIZ, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA TVs: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
