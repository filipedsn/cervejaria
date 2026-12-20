/** Fotos do Quadro com um mês cheio de números inventados: GALERIA_PASTA=quadro npm run qa:galeria -- --grep "fotos do Quadro" */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { donoNaOperacao } from '../release/telas/apoio';
import { test } from '../release/support/ops';
import { comQuadroCheio } from '../release/support/quadro-exemplo';
import { textosFracos } from './medir';

test('fotos do Quadro', async ({ ops, page, evidence }, info) => {
  test.setTimeout(180_000);
  evidence.allowConsole(/.*/);
  const pasta = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'quadro', info.project.name);
  await mkdir(pasta, { recursive: true });
  await donoNaOperacao(ops, page);
  await comQuadroCheio(page, { comPontos: true });
  for (const tema of ['claro', 'escuro']) {
    await page.evaluate((escuro) => (escuro ? localStorage.setItem('quiver:theme', 'dark') : localStorage.removeItem('quiver:theme')), tema === 'escuro');
    const foto = async (nome: string) => {
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(pasta, `${tema}-${nome}.png`), fullPage: true, animations: 'disabled' });
      const fracos = await page.evaluate(textosFracos);
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(`${info.project.name} ${tema} ${nome}: ${fracos.length} textos fracos, sobra ${sobra}`, fracos.length ? JSON.stringify(fracos).slice(0, 400) : '');
    };
    await page.goto('/operacao/dashboard', { waitUntil: 'networkidle' });
    await foto('visao');
    await page.getByRole('button', { name: /^Ver os \d+ turnos$/ }).click();
    await page.getByRole('button', { name: /^Ver os \d+ mais vendidos$/ }).click();
    await foto('visao-aberta');
    await page.getByRole('tab', { name: 'Produtos' }).click();
    await foto('produtos');
    await page.goto('/operacao/dashboard?modo=periodo&de=2026-11-01&ate=2026-11-20', { waitUntil: 'networkidle' });
    await foto('intervalo');
  }
});
