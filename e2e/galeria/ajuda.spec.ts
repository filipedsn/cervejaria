/**
 * Galeria da aba Ajuda e da barra de ações da comanda, nos dois temas.
 *
 *   GALERIA_PASTA=ajuda npm run qa:galeria -- --grep "galeria da ajuda"
 */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from '../release/support/ops';
import { donoNaOperacao } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');

test('galeria da ajuda', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  let cheia = '';
  let vazia = '';
  let parcial = '';
  await donoNaOperacao(ops, page, { antes: async (t) => {
    cheia = (await t.openComanda(t.owner, [t.item('agua', 2), t.item('lata')], { identificador: 'Varanda', clienteNome: 'Carla Souza', clienteTelefone: '11987650021' })).id;
    const emParte = await t.openComanda(t.owner, [t.item('agua', 3)], { identificador: 'Vera' });
    parcial = emParte.id;
    await t.owner.expect(t.owner.post(`/api/operacao/comandas/${parcial}/pagar-itens`, { itens: [{ itemId: emParte.pedidos[0].itens[0].id, quantidade: 1 }], pagamentos: [{ forma: 'PIX', valor: 5 }], idempotencyKey: randomUUID() }), 200, 'pagar uma água');
    vazia = (await t.openComanda(t.owner, [], { identificador: 'Balcão', clienteNome: 'Rui Lima', clienteTelefone: '11987650022' })).id;
  } });
  for (const tema of ['claro', 'escuro'] as const) {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
    for (const [nome, rota, inteira] of [
      ['01 ajuda', '/operacao/configuracoes/ajuda', true],
      ['02 caixa e turno', '/operacao/configuracoes/ajuda?pagina=caixa', true],
      ['04 equipe', '/operacao/configuracoes/ajuda?pagina=equipe', true],
      ['05 comandas', '/operacao/configuracoes/ajuda?pagina=comandas', true],
      ['03 problemas comuns', '/operacao/configuracoes/ajuda?pagina=problemas', true],
      ['04 comanda', `/operacao/comandas/${cheia}`, false],
      ['05 comanda vazia', `/operacao/comandas/${vazia}`, false],
      ['06 comanda paga em parte', `/operacao/comandas/${parcial}`, false],
    ] as const) {
      await page.goto(rota, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled', fullPage: inteira });
      const achados = await page.evaluate(textosFracos);
      if (achados.length) fracos[`${tema} ${nome}`] = achados;
    }
  }
  await writeFile(path.join(RAIZ, `${info.project.name}-contraste.json`), JSON.stringify(fracos, null, 2));
});
