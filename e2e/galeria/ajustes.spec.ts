/**
 * Galeria só das abas PDV e Aparência das Configurações, com cada grupo aberto, nos dois temas.
 *
 *   GALERIA_PASTA=ajustes npm run qa:galeria -- --grep "galeria dos ajustes"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from '../release/support/ops';
import { donoNaOperacao } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');
const GRUPOS = ['Recursos do PDV', 'Atendimento e comandas', 'Tela de comandas', 'Cozinha', 'Bar', 'Pagamentos e notificações', 'Portal do cliente', 'Torneiras'];

test('galeria dos ajustes', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  await donoNaOperacao(ops, page, { caixa: false, antes: (t) => t.configure({ barEnabled: true, kitchenItemsChargeAtLaunch: true, whatsappPedidoProntoEnabled: true }) });
  for (const tema of ['claro', 'escuro'] as const) {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    const passo = async (nome: string, abrir: () => Promise<unknown>) => {
      try {
        await abrir();
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled', fullPage: true });
        const achados = await page.evaluate(textosFracos);
        if (achados.length) fracos[`${tema} ${nome}`] = achados;
      } catch (erro) { faltou.push(`${tema} ${nome}: ${String(erro).split('\n')[0]}`); }
    };
    const ir = async (rota: string) => {
      await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
      await page.goto(rota, { waitUntil: 'networkidle' });
    };
    await passo('01 aparência', () => ir('/operacao/configuracoes/aparencia'));
    await passo('02 aparência tablet deitado', async () => {
      await page.getByRole('button', { name: 'Tablet', exact: true }).click({ timeout: 5_000 });
      await page.getByRole('button', { name: 'Orientação vertical' }).click({ timeout: 5_000 });
    });
    await passo('10 pdv', () => ir('/operacao/configuracoes/pdv'));
    for (const [indice, grupo] of GRUPOS.entries()) {
      await passo(`${11 + indice} ${grupo}`, async () => {
        await ir('/operacao/configuracoes/pdv');
        await page.locator('summary').filter({ hasText: new RegExp(`^\\s*${grupo}`) }).first().click({ timeout: 5_000 });
        await page.waitForLoadState('networkidle');
      });
    }
  }
  await writeFile(path.join(RAIZ, info.project.name, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA ajustes ${info.project.name}: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
