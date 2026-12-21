import { randomUUID } from 'node:crypto';
import { expect, test, todayIso } from '../support/ops';
import { derrubar, donoNaOperacao, escritas, irPeloMenu, janela } from './apoio';

const botao = (nome: string) => ({ name: nome, exact: true });

test('TAG-S01 agendar pela tela: rascunho protegido, conflito mantém o que foi digitado, envio único', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/agenda/ocorrencias', { nome: 'Samba', data: todayIso(), horaInicio: '18:00', horaFim: '20:00' }), 201, 'já marcado');
  } });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/agenda');
  await expect(page.getByRole('button', { name: /^18:00\s*Samba/ })).toBeVisible();
  await page.getByRole('button', botao('+ Novo agendamento')).click();
  const novo = janela(page, 'Novo agendamento');
  await novo.getByLabel('Nome').fill('Rock');
  await novo.getByLabel('Horário de início').fill('19:00');
  await novo.getByLabel('Horário de término').fill('21:00');
  await novo.getByRole('button', botao('Voltar')).click();
  const descartar = janela(page, 'Descartar alterações?');
  await descartar.getByRole('button', botao('Continuar editando')).click();
  await expect(novo.getByLabel('Nome')).toHaveValue('Rock');
  await novo.getByRole('button', botao('Salvar alterações')).click();
  await expect(novo.getByRole('alert')).toContainText(/Conflito com Samba/);
  await expect(novo.getByLabel('Horário de início'), 'o conflito não apaga o horário').toHaveValue('19:00');
  await novo.getByLabel('Horário de início').fill('20:30');
  await novo.getByRole('button', botao('Salvar alterações')).click();
  await expect(novo).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^20:30\s*Rock/ })).toBeVisible();
  expect(envios).toHaveLength(2);
});

test('TAG-S02 sair da página com rascunho pergunta antes; recusar mantém tudo', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/comandas');
  await irPeloMenu(page, 'Agenda');
  await page.getByRole('button', botao('+ Novo agendamento')).click();
  const novo = janela(page, 'Novo agendamento');
  await novo.getByLabel('Nome').fill('Jazz');
  await page.goBack();
  const descartar = janela(page, 'Descartar alterações?');
  await expect(descartar).toBeVisible();
  await descartar.getByRole('button', botao('Continuar editando')).click();
  await expect(page).toHaveURL(/\/operacao\/agenda/);
  await expect(novo.getByLabel('Nome')).toHaveValue('Jazz');
  await expect(descartar).toHaveCount(0);
  // O voltar seguinte precisa vir depois de a tela assentar, como no toque de uma pessoa.
  await page.waitForTimeout(300);
  await page.goBack();
  await descartar.getByRole('button', botao('Descartar')).click();
  await expect(page).toHaveURL(/\/operacao\/comandas/);
  expect(envios).toHaveLength(0);
});

test('TAG-S03 cancelar e restaurar o mesmo agendamento pela tela', async ({ ops, page }) => {
  const data = todayIso(1);
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/agenda/ocorrencias', { nome: 'Forró', data, horaInicio: '19:00', horaFim: '21:00' }), 201, 'marcar');
  } });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/agenda');
  if (data.slice(0, 7) !== todayIso().slice(0, 7)) await page.getByRole('button', botao('Próximo mês')).click();
  await page.getByRole('button', botao('Lista')).click();
  await page.getByRole('button', { name: /Forró/ }).click();
  const detalhe = janela(page, 'Agendamento');
  await detalhe.getByRole('button', botao('Cancelar agendamento')).click();
  await janela(page, 'Cancelar agendamento?').getByRole('button', botao('Voltar')).click();
  expect(envios, 'voltar não envia').toHaveLength(0);
  await detalhe.getByRole('button', botao('Cancelar agendamento')).click();
  await janela(page, 'Cancelar agendamento?').getByRole('button', botao('Cancelar agendamento')).click();
  await expect.poll(() => envios.length).toBe(1);
  await expect(detalhe).toHaveCount(0);
  await expect(page.getByText('Agendamento cancelado.', { exact: true })).toBeVisible();
  const cancelado = page.getByRole('button', { name: /Forró/ });
  await expect(cancelado, 'cancelado sai da lista').toHaveCount(0);
  await page.getByRole('button', botao('Mostrar histórico cancelado/arquivado (1)')).click();
  await cancelado.click();
  await detalhe.getByRole('button', botao('Restaurar agendamento')).click();
  await janela(page, 'Restaurar agendamento?').getByRole('button', botao('Restaurar agendamento')).click();
  await expect.poll(() => envios.length).toBe(2);
  expect(envios.map((envio) => envio.caminho.split('/').pop())).toEqual(['cancelar', 'restaurar']);
  await expect.poll(async () => {
    const lista = await tenant.owner.expect(tenant.owner.get(`/api/operacao/agenda/ocorrencias?inicio=${data}&fim=${data}`), 200, 'lista');
    return (lista.ocorrencias ?? lista).filter((item: { nome: string }) => item.nome === 'Forró').map((item: { status: string }) => item.status);
  }).toEqual(['PROGRAMADA']);
});

test('TAG-S04 repetição: com alteração não salva não deixa pausar; pausar mantém as datas', async ({ ops, page }) => {
  const hoje = todayIso();
  const tenant = await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/agenda/agendamentos', { requestId: randomUUID(), nome: 'Quinta do Chope', data: hoje, diaSemana: new Date(`${hoje}T00:00:00.000Z`).getUTCDay(), horaInicio: '18:00', horaFim: '22:00', local: null, repetirSemanalmente: true, fim: todayIso(28) }), 200, 'repetição');
  } });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/agenda');
  await page.getByRole('button', botao('Agendamentos recorrentes (1)')).click();
  const regras = janela(page, 'Repetições');
  await expect(regras.getByText('Ativa — próximas datas são geradas automaticamente')).toBeVisible();
  await regras.getByRole('button', botao('Editar repetição Quinta do Chope')).click();
  const editar = janela(page, 'Editar repetição');
  await expect(editar.getByRole('button', botao('Pausar repetição'))).toBeEnabled();
  await editar.getByLabel('Nome').fill('Quinta Nova');
  await expect(editar.getByRole('button', botao('Pausar repetição'))).toBeDisabled();
  await expect(editar.getByText('Salve as alterações antes de pausar a repetição.')).toBeVisible();
  await editar.getByLabel('Nome').fill('Quinta do Chope');
  await editar.getByRole('button', botao('Pausar repetição')).click();
  await janela(page, 'Pausar repetição?').getByRole('button', botao('Pausar repetição')).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0]!.caminho).toMatch(/\/interromper$/);
  const situacao = async () => {
    const agenda = await tenant.owner.expect(tenant.owner.get(`/api/operacao/agenda/ocorrencias?inicio=${hoje}&fim=${todayIso(28)}`), 200, 'agenda');
    return { ativas: agenda.agendas.map((item: { ativa: boolean }) => item.ativa), datas: agenda.ocorrencias.length };
  };
  await expect.poll(situacao).toEqual({ ativas: [false], datas: 5 });
});

test('TAG-S05 mês e lista, navegação e falha de consulta não gravam nada', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/agenda');
  await expect(page.getByText('Nenhum agendamento neste dia.')).toBeVisible();
  await page.getByRole('button', botao('Lista')).click();
  await expect(page.getByRole('button', botao('Lista'))).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Nenhum agendamento neste mês.')).toBeVisible();
  await page.getByRole('button', botao('Próximo mês')).click();
  await page.getByRole('button', botao('Hoje')).click();
  await page.getByRole('button', botao('Mês')).click();
  await expect(page.getByLabel('Dias do mês').getByRole('button', { pressed: true })).toHaveCount(1);
  const religar = await derrubar(page, /\/api\/operacao\/agenda/);
  await page.reload();
  await expect(page.getByText('Não foi possível carregar a agenda.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Nenhum agendamento neste dia.'), 'falha não vira "nada marcado"').toHaveCount(0);
  await religar();
  await page.getByRole('button', botao('Tentar novamente')).click();
  await expect(page.getByText('Nenhum agendamento neste dia.')).toBeVisible();
  expect(envios).toHaveLength(0);
});

test('TAG-X01 Esc com rascunho pergunta se quer descartar', async ({ ops, page, evidence }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  await evidence.checkpoint();
  await page.goto('/operacao/agenda');
  await page.getByRole('button', botao('+ Novo agendamento')).click();
  await janela(page, 'Novo agendamento').getByLabel('Nome').fill('Rascunho');
  await page.keyboard.press('Escape');
  await expect(janela(page, 'Descartar alterações?')).toBeVisible({ timeout: 3_000 });
  await page.keyboard.press('Escape');
  await expect(janela(page, 'Descartar alterações?'), 'Esc na pergunta volta ao rascunho').toHaveCount(0);
  await expect(janela(page, 'Novo agendamento').getByLabel('Nome')).toHaveValue('Rascunho');
});

test('TAG-S07 repetição sem data no período explica o motivo com acentos', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false });
  const data = todayIso(1);
  const outroDia = (new Date(`${data}T00:00:00.000Z`).getUTCDay() + 1) % 7;
  await page.goto('/operacao/agenda');
  await page.getByRole('button', botao('+ Novo agendamento')).click();
  const novo = janela(page, 'Novo agendamento');
  await novo.getByLabel('Nome').fill('Forró');
  await novo.getByLabel('Repetir semanalmente').check();
  await novo.getByLabel('Primeira data para iniciar a geração').fill(data);
  await novo.getByLabel('Dia da semana').selectOption(String(outroDia));
  await novo.getByLabel('Horário de término').fill('22:00');
  await novo.getByLabel('Sem data de término').uncheck();
  await novo.getByLabel('Última data inclusiva').fill(data);
  await novo.getByRole('button', botao('Salvar alterações')).click();
  await expect(page.getByRole('status').filter({ hasText: 'Regra salva.' })).toHaveText('Regra salva. 0 nova(s) data(s) criada(s). Não havia datas do dia da semana dentro do período.');
});

test('TAG-S06 data já usada por um caixa mostra o motivo e não deixa editar nem cancelar', async ({ ops, page }) => {
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const ocorrencia = await t.owner.expect(t.owner.post('/api/operacao/agenda/ocorrencias', { nome: 'Pagode', data: todayIso(), horaInicio: '10:00', horaFim: '23:00' }), 201, 'marcar');
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, cardapioId: t.catalog!.cardapioId, ocorrenciaId: ocorrencia.id }), 201, 'abrir com a data');
  } });
  await page.goto('/operacao/agenda');
  await page.getByRole('button', { name: /Pagode/ }).first().click();
  const detalhe = janela(page, 'Agendamento');
  await expect(detalhe.getByText(/possui histórico operacional ou de caixa/)).toBeVisible();
  await expect(detalhe.getByRole('button', botao('Editar'))).toBeDisabled();
  await expect(detalhe.getByRole('button', botao('Cancelar agendamento'))).toBeDisabled();
});

test('TAG-S08 calendário não sai do lugar ao trocar de dia, e a lista mostra término e local', async ({ ops, page }) => {
  const hoje = todayIso();
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    for (const [nome, horaInicio, horaFim] of [['Almoço', '11:00', '13:00'], ['Samba', '16:00', '20:00'], ['Festa', '21:00', '23:00']])
      await t.owner.expect(t.owner.post('/api/operacao/agenda/ocorrencias', { nome, data: hoje, horaInicio, horaFim, ...(nome === 'Samba' ? { local: 'Jardim' } : {}) }), 201, nome!);
  } });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/operacao/agenda');
  const samba = page.getByRole('button', { name: /^16:00\s*Samba/ });
  await expect(samba).toContainText('até 20:00');
  await expect(samba).toContainText('Jardim');
  await expect(samba, 'o nome do clique na trilha não muda').toHaveAttribute('data-audit', '16:00 Samba Programada ›');
  const dias = page.getByLabel('Dias do mês');
  const marcado = dias.locator('[aria-current="date"]');
  await expect(marcado).toHaveAttribute('aria-pressed', 'true');
  await expect(marcado.locator('i'), 'um ponto por agendamento').toHaveCount(3);
  const antes = (await dias.boundingBox())!;
  const lista = (await samba.boundingBox())!;
  expect(lista.y, 'no celular o dia fica embaixo do calendário').toBeGreaterThan(antes.y + antes.height);
  const criar = (await page.getByRole('button', botao('+ Novo agendamento')).boundingBox())!;
  expect(criar.y, 'criar fica ao alcance do polegar').toBeGreaterThan(740 / 2);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const recorrentes = (await page.getByRole('button', { name: 'Agendamentos recorrentes (0)' }).filter({ visible: true }).boundingBox())!;
  expect(recorrentes.y + recorrentes.height, 'no fim da tela, os recorrentes ficam livres do botão de criar').toBeLessThanOrEqual(criar.y);
  await page.evaluate(() => window.scrollTo(0, 0));
  await dias.getByRole('button', { name: /, 0 agendamentos/ }).first().click();
  await expect(page.getByText('Nenhum agendamento neste dia.')).toBeVisible();
  expect((await dias.boundingBox())!.y, 'o calendário não pula').toBe(antes.y);
  for (const nome of ['Mês anterior', 'Próximo mês', 'Hoje']) expect((await page.getByRole('button', botao(nome)).boundingBox())!.height, nome).toBeGreaterThanOrEqual(44);
  await page.setViewportSize({ width: 1440, height: 900 });
  const vazio = (await page.getByText('Nenhum agendamento neste dia.').boundingBox())!;
  const largo = (await dias.boundingBox())!;
  expect(vazio.x, 'no computador o dia fica ao lado do calendário').toBeGreaterThan(largo.x + largo.width);
  await expect(page.getByRole('button', botao('Agendamentos recorrentes (0)')), 'um botão só').toHaveCount(1);
});

test('TAG-S09 repetições: datas no formato do Brasil, pausada em destaque e término só quando existe', async ({ ops, page }) => {
  const inicio = todayIso(1); const fim = todayIso(29);
  const br = (data: string) => data.split('-').reverse().join('/');
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    await t.owner.expect(t.owner.post('/api/operacao/agenda/agendamentos', { requestId: randomUUID(), nome: 'Noite da IPA', data: inicio, diaSemana: new Date(`${inicio}T00:00:00.000Z`).getUTCDay(), horaInicio: '18:00', horaFim: '22:00', local: null, repetirSemanalmente: true, fim }), 200, 'repetição');
    const { agendas } = await t.owner.expect(t.owner.get(`/api/operacao/agenda/ocorrencias?inicio=${inicio}&fim=${fim}`), 200, 'agenda');
    await t.owner.expect(t.owner.post(`/api/operacao/agenda/agendas/${agendas[0].id}/interromper`, {}), 200, 'pausar');
  } });
  const envios = escritas(page, '/operacao/agenda/');
  await page.goto('/operacao/agenda');
  await page.getByRole('button', botao('Agendamentos recorrentes (1)')).click();
  const regras = janela(page, 'Repetições');
  await expect(regras.getByText(`Período: ${br(inicio)} até ${br(fim)}.`)).toBeVisible();
  const pausada = regras.getByText('Pausada — nenhuma nova data será gerada');
  const cor = (alvo: typeof pausada) => alvo.evaluate((el) => getComputedStyle(el).color);
  expect(await cor(pausada), 'pausada não se confunde com o texto comum').not.toBe(await cor(regras.getByText('Noite da IPA', { exact: true })));
  await regras.getByRole('button', botao('Editar repetição Noite da IPA')).click();
  const editar = janela(page, 'Editar repetição');
  const ultima = editar.getByLabel('Última data inclusiva');
  await expect(ultima, 'a data salva aparece').toHaveValue(fim);
  await editar.getByLabel('Sem data de término').check();
  await expect(ultima).toHaveCount(0);
  await editar.getByLabel('Sem data de término').uncheck();
  await expect(ultima, 'desistir devolve a data').toHaveValue(fim);
  await editar.getByLabel('Sem data de término').check();
  await editar.getByRole('button', botao('Salvar alterações')).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0]!.metodo).toBe('PATCH');
  expect(envios[0]!.corpo.ultimaData, 'sem término vai vazio').toBeNull();
});
