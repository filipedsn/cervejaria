/**
 * Galeria da administração (empresas e configurações), nos dois temas.
 *
 *   GALERIA_PASTA=admin npm run qa:galeria -- --grep "galeria da administração"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loginPage, seed, strongPassword, test, uniqueSuffix } from '../release/support/ops';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');

test('galeria da administração', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  const admin = await ops.admin();
  const operando = await ops.tenant();
  await operando.openCash();
  await operando.openComanda(operando.owner, [operando.item('agua', 3)], { identificador: 'Varanda' });
  const inativa = await ops.tenant();
  await admin.expect(admin.patch(`/api/admin/cervejarias/${inativa.id}/ativo`, { ativo: false }), 200, 'desativar');
  const sufixo = uniqueSuffix();
  const vence = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).getDate();
  await admin.expect(admin.post('/api/admin/cervejarias/provision', {
    nome: `Bar do Porto ${sufixo}`, dono: { nome: 'Marta Reis', email: `marta-${sufixo}@example.invalid`, senha: strongPassword() },
    dataInicioContrato: '2026-03-10', diaVencimento: vence,
  }), 201, 'empresa com contrato');
  await loginPage(page, seed.admin.email, seed.admin.password);
  for (const tema of ['claro', 'escuro'] as const) {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
    const passo = async (nome: string, abrir: () => Promise<unknown>) => {
      try {
        await abrir();
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled', fullPage: true });
        const achados = await page.evaluate(textosFracos);
        if (achados.length) fracos[`${tema} ${nome}`] = achados;
      } catch (erro) { faltou.push(`${tema} ${nome}: ${String(erro).split('\n')[0]}`); }
    };
    const ir = (rota: string) => page.goto(rota, { waitUntil: 'networkidle' });
    await passo('01 empresas', () => ir('/admin/cervejarias'));
    await passo('02 nova empresa', () => page.getByRole('button', { name: '+ Nova Empresa' }).click({ timeout: 5_000 }));
    await passo('03 editar', async () => { await ir('/admin/cervejarias'); await page.getByRole('button', { name: 'Editar' }).filter({ visible: true }).first().click({ timeout: 5_000 }); });
    await passo('04 geral', () => ir('/admin/configuracoes'));
    await passo('05 email', () => page.getByRole('button', { name: /E-mail \(SMTP\)/ }).click({ timeout: 5_000 }));
    await passo('06 backup', () => page.getByRole('button', { name: /Backup$/ }).click({ timeout: 5_000 }));
  }
  await writeFile(path.join(RAIZ, `${info.project.name}-contraste.json`), JSON.stringify(fracos, null, 1));
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
