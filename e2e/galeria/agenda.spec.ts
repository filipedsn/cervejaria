/**
 * Galeria só da Agenda: calendário, lista, detalhe, formulários, repetições e perguntas, nos dois temas.
 *
 *   GALERIA_PASTA=agenda npm run qa:galeria -- --grep "galeria da agenda"
 */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, todayIso } from '../release/support/ops';
import { donoNaOperacao, janela } from '../release/telas/apoio';
import { textosFracos, type TextoFraco } from './medir';

const RAIZ = path.resolve('artifacts/galeria', process.env.GALERIA_PASTA ?? 'atual');
const diaSemana = (data: string) => new Date(`${data}T00:00:00.000Z`).getUTCDay();

test('galeria da agenda', async ({ ops, page, evidence }, info) => {
  test.setTimeout(300_000);
  evidence.allowConsole(/.*/);
  const fracos: Record<string, TextoFraco[]> = {};
  const faltou: string[] = [];
  await donoNaOperacao(ops, page, { caixa: false, antes: async (t) => {
    const repetir = (nome: string, data: string, horaInicio: string, horaFim: string, local: string | null) => t.owner.expect(
      t.owner.post('/api/operacao/agenda/agendamentos', { requestId: randomUUID(), nome, data, diaSemana: diaSemana(data), horaInicio, horaFim, local, repetirSemanalmente: true, fim: todayIso(60) }), 200, nome);
    await repetir('Quinta do Chope', todayIso(5), '18:00', '22:00', 'Salão');
    await repetir('Samba de Sábado', todayIso(), '16:00', '20:00', 'Jardim');
    await repetir('Noite da IPA', todayIso(3), '19:00', '23:00', null);
    const lista = await t.owner.expect(t.owner.get(`/api/operacao/agenda/ocorrencias?inicio=${todayIso()}&fim=${todayIso(28)}`), 200, 'lista');
    const ipa = lista.agendas.find((item: { nome: string }) => item.nome === 'Noite da IPA');
    await t.owner.expect(t.owner.post(`/api/operacao/agenda/agendas/${ipa.id}/interromper`, {}), 200, 'pausar');
    const marcar = (nome: string, data: string, horaInicio: string, horaFim: string, local?: string) => t.owner.expect(
      t.owner.post('/api/operacao/agenda/ocorrencias', { nome, data, horaInicio, horaFim, ...(local ? { local } : {}) }), 201, nome);
    await marcar('Aniversário reservado', todayIso(), '20:30', '23:30', 'Mezanino');
    await marcar('Rock ao vivo', todayIso(1), '19:00', '23:00', 'Palco');
    const cancelado = await marcar('Degustação', todayIso(2), '18:00', '20:00');
    await t.owner.expect(t.owner.post(`/api/operacao/agenda/ocorrencias/${cancelado.id}/cancelar`, {}), 200, 'cancelar');
    const usado = await marcar('Almoço da equipe', todayIso(), '11:00', '14:00');
    await t.owner.expect(t.owner.post('/api/operacao/caixa/abrir', { pontoVendaId: t.pointId, trocoInicial: 0, cardapioId: t.catalog!.cardapioId, ocorrenciaId: usado.id }), 201, 'abrir com a data');
  } });
  for (const tema of ['claro', 'escuro'] as const) {
    const pasta = path.join(RAIZ, info.project.name, tema);
    await mkdir(pasta, { recursive: true });
    const botao = (nome: string | RegExp) => page.getByRole('button', typeof nome === 'string' ? { name: nome, exact: true } : { name: nome }).first().click({ timeout: 5_000 });
    const passo = async (nome: string, abrir: () => Promise<unknown>) => {
      try {
        await page.evaluate((escuro) => { if (escuro) localStorage.setItem('quiver:theme', 'dark'); else localStorage.removeItem('quiver:theme'); }, tema === 'escuro');
        await page.goto('/operacao/agenda', { waitUntil: 'networkidle' });
        await abrir();
        await page.waitForTimeout(300);
        const aberta = await page.getByRole('dialog').count();
        await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled', fullPage: !aberta });
        const achados = await page.evaluate(textosFracos);
        if (achados.length) fracos[`${tema} ${nome}`] = achados;
      } catch (erro) { faltou.push(`${tema} ${nome}: ${String(erro).split('\n')[0]}`); }
    };
    await passo('01 mês', async () => {});
    await passo('02 dia vazio', () => page.getByLabel('Dias do mês').getByRole('button', { name: /, 0 agendamentos/ }).first().click());
    await passo('03 lista', () => botao('Lista'));
    await passo('04 lista com histórico', async () => { await botao('Lista'); await botao(/^Mostrar histórico/); });
    await passo('05 detalhe', () => botao(/Aniversário reservado/));
    await passo('06 detalhe já usado', () => botao(/Almoço da equipe/));
    await passo('07 detalhe que repete', () => botao(/Samba de Sábado/));
    await passo('08 detalhe cancelado', async () => { await botao('Lista'); await botao(/^Mostrar histórico/); await botao(/Degustação/); });
    await passo('09 novo', () => botao('+ Novo agendamento'));
    await passo('10 novo que repete', async () => { await botao('+ Novo agendamento'); await janela(page, 'Novo agendamento').getByLabel('Repetir semanalmente').check(); });
    await passo('11 conflito', async () => {
      await botao('+ Novo agendamento');
      const novo = janela(page, 'Novo agendamento');
      await novo.getByLabel('Nome').fill('Pagode');
      await novo.getByLabel('Horário de início').fill('17:00');
      await novo.getByLabel('Horário de término').fill('19:00');
      await novo.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await novo.getByRole('alert').waitFor();
    });
    await passo('12 repetições', () => botao(/^Agendamentos recorrentes/));
    await passo('13 editar repetição', async () => { await botao(/^Agendamentos recorrentes/); await botao('Editar repetição Quinta do Chope'); });
    await passo('14 ativar repetição', async () => { await botao(/^Agendamentos recorrentes/); await botao('Ativar e gerar próximas datas'); });
    await passo('15 cancelar', async () => { await botao(/Aniversário reservado/); await botao('Cancelar agendamento'); });
    await passo('16 descartar', async () => { await botao('+ Novo agendamento'); await janela(page, 'Novo agendamento').getByLabel('Nome').fill('Pagode'); await janela(page, 'Novo agendamento').getByRole('button', { name: 'Voltar', exact: true }).click(); });
  }
  await writeFile(path.join(RAIZ, info.project.name, 'contraste.json'), JSON.stringify(fracos, null, 1));
  console.log(`GALERIA agenda ${info.project.name}: ${Object.values(fracos).flat().length} textos abaixo do contraste mínimo em ${Object.keys(fracos).length} telas; não abriram: ${faltou.length}`);
  for (const item of faltou) console.log(`  não abriu ${item}`);
});
