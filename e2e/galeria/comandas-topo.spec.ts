/**
 * Galeria só do topo de Comandas e do Caixa, nos dois temas.
 *
 *   GALERIA_PASTA=comandas-topo npm run qa:galeria -- --grep "galeria do topo"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { prismaClient } from '../release/support/fixtures';
import { loginPage } from '../release/support/ops';
import { test } from '../release/support/ops';
import { donoNaOperacao } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');

test('galeria do topo de comandas', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const tenant = await donoNaOperacao(ops, page, { antes: async (t) => {
    for (const nome of ['Varanda', 'Rui Prado', 'Balcão']) await t.openComanda(t.owner, [t.item('agua', 2)], { identificador: nome });
  } });
  const { sessao } = await tenant.cashState();
  const voltar = async (dias: number) => {
    const ms = dias * 24 * 60 * 60 * 1000;
    await prismaClient().sessaoCaixaOperacao.update({ where: { id: sessao.id }, data: { diaOperacional: new Date(Date.parse(`${sessao.diaOperacional.slice(0, 10)}T00:00:00Z`) - ms), abertoEm: new Date(Date.parse(sessao.abertoEm) - ms) } });
  };
  const cena = async (tema: 'claro' | 'escuro', nome: string, url: string, abrir: () => Promise<unknown> = async () => {}) => {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
    await page.goto(url, { waitUntil: 'networkidle' });
    await abrir();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled' });
    const achados = await page.evaluate(textosFracos);
    if (achados.length) fracos[`${tema} ${nome}`] = achados;
  };
  const painel = () => page.getByRole('button', { name: 'Mostrar painel do caixa' }).click();
  for (const tema of ['claro', 'escuro'] as const) {
    await voltar(0);
    await cena(tema, '01 caixa de hoje', '/operacao/comandas');
    await voltar(5);
    await cena(tema, '02 caixa de outro dia', '/operacao/comandas');
    await cena(tema, '03 painel aberto', '/operacao/comandas', painel);
    await cena(tema, '04 tela do caixa', '/operacao/caixa');
  }
  const semValores = await tenant.staff('semvalores', ['command.read', 'command.operate', 'cash.open']);
  await loginPage(page, semValores.email, semValores.senha);
  await cena('claro', '05 sem ver valores', '/operacao/comandas');
  await writeFile(path.join(RAIZ, info.project.name, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA topo ${info.project.name}: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas`);
});
