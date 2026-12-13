import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, loginPage, PERSONA_PERMISSIONS, randomUUID, seed, test, uniquePhone } from '../support/ops';

test('SEC-X01 dono B não lê nem escreve dados da A @api', async ({ ops, evidence }) => {
  const a = await ops.tenant();
  await a.openCash();
  const comanda = await a.openComanda(a.owner, [a.item('agua')]);
  const clienteA = await a.owner.expect(a.owner.post('/api/clientes', { nome: 'Cliente Da Empresa A', telefone: uniquePhone() }), 201, 'cliente da empresa A');
  const b = await ops.tenant();
  await evidence.checkpoint();
  await b.owner.expect(b.owner.get(`/api/operacao/comandas/${comanda.id}`), 404, 'ler comanda A');
  await b.owner.expect(b.owner.post(`/api/operacao/comandas/${comanda.id}/pedidos`, { itens: [a.item('agua')], idempotencyKey: randomUUID() }), 404, 'escrever comanda A');
  await b.owner.expect(b.owner.get(`/api/clientes/${clienteA.id}`), 404, 'cliente A');
  await b.owner.expect(b.owner.patch(`/api/clientes/${clienteA.id}`, { nome: 'Invasor Qa' }), 404, 'alterar cliente A');
  await evidence.assertNoDbChange();
});

test('SEC-X02 escritas de evento do modelo antigo não existem mais @api', async ({ ops, evidence }) => {
  const tenant = await ops.tenant();
  const caixa = await tenant.staff('Caixa', PERSONA_PERMISSIONS.caixa);
  await evidence.checkpoint();
  const eventoId = (seed.events as Record<string, string> | undefined)?.legacy
    ?? Object.values((seed.events as Record<string, string> | undefined) ?? {})[0]
    ?? 'inexistente';
  for (const api of [caixa, tenant.owner]) {
    for (const [method, url] of [['PATCH', `/api/eventos/${eventoId}/fechar`], ['POST', '/api/eventos']] as const) {
      const body = await api.expect(api.call(method, url, {}), 404, `${method} ${url}`);
      expect(body.error).toBe('Rota não encontrada');
    }
  }
  await evidence.assertNoDbChange();
});

test('SEC-X03 rotas de front legadas redirecionam no canônico', async ({ ops, page, evidence }) => {
  const tenant = await ops.tenant();
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  await evidence.checkpoint();
  for (const route of ['/eventos', '/comandas', '/trailer']) {
    await page.goto(route, { waitUntil: 'networkidle' });
    // TAP-217: page.url() é absoluta (http://host/eventos); a regex antiga `^/eventos$`
    // nunca casava e o teste passava sempre. Compara só o caminho e exige a operação canônica.
    await expect
      .poll(() => new URL(page.url()).pathname, { message: `${route} deve sair do modelo antigo para /operacao/*` })
      .toMatch(/^\/operacao\//);
    await expect(page.getByTestId('contexto-indisponivel')).toHaveCount(0);
  }
  await evidence.screenshot('rotas-legadas');
  await evidence.assertNoDbChange();
});

test('SEC-X04 write freeze dá 503 em escritas, exceto encerramento administrativo @api', async ({ ops, evidence }) => {
  const tenant = await ops.tenant();
  await tenant.seedCatalog();
  await evidence.checkpoint();
  const freezeFile = process.env.QUIVER_WRITE_FREEZE_FILE;
  if (!freezeFile) throw new Error('O runner descartável precisa definir QUIVER_WRITE_FREEZE_FILE.');
  const abrir = () => tenant.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: tenant.pointId, trocoInicial: 0, cardapioId: tenant.catalog!.cardapioId });
  const status = () => tenant.owner.expect(tenant.owner.get('/api/operacao/write-freeze-status'), 200, 'situação do bloqueio');
  expect(await status()).toMatchObject({ configured: true, blocked: false });
  writeFileSync(freezeFile, 'qa');
  try {
    expect(await status()).toMatchObject({ configured: true, blocked: true });
    const blocked = await tenant.owner.expect(abrir(), 503, 'abrir sob freeze');
    expect(blocked.code).toBe('WRITE_FREEZE_ACTIVE');
    // A exceção: o encerramento administrativo passa pelo bloqueio e é julgado pela própria regra.
    const encerramento = await tenant.owner.post('/api/operacao/caixa/sessoes/inexistente/encerramento-administrativo', { motivo: 'Encerramento durante manutenção QA' });
    expect(encerramento.status).not.toBe(503);
    expect(encerramento.body?.code).not.toBe('WRITE_FREEZE_ACTIVE');
    await evidence.assertNoDbChange();
  } finally {
    rmSync(freezeFile, { force: true });
  }
  await tenant.owner.expect(abrir(), 201, 'abrir depois de liberar');
});

test('SEC-X05 cookie da sessão é HttpOnly', async ({ ops, evidence }) => {
  const tenant = await ops.tenant();
  await evidence.checkpoint();
  const login = await ops.anonymous();
  const result = await login.call('POST', '/api/auth/login', { email: tenant.ownerEmail, senha: tenant.ownerPassword });
  expect(result.status).toBe(200);
  const setCookie = result.headers['set-cookie'] ?? '';
  expect(String(setCookie)).toMatch(/token=/);
  expect(String(setCookie).toLowerCase()).toMatch(/httponly/);
  await evidence.assertNoDbChange();
});

test('SEC-X06 nenhuma credencial fixa no código E2E', async () => {
  const authHelper = readFileSync(path.join(process.cwd(), 'e2e/helpers/auth.ts'), 'utf8');
  expect(authHelper).not.toMatch(/admin\s*:\s*\{\s*email\s*:\s*['"][^'"]+['"],\s*password\s*:\s*['"][^'"]+['"]\s*\}/i);
  expect(readFileSync(path.join(process.cwd(), 'e2e/release/support/ops.ts'), 'utf8')).not.toMatch(/senha:\s*'Admin123!'/);
});
