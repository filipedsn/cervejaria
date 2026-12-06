/**
 * TAP-218 — conciliação do histórico do modelo por evento com as telas canônicas.
 *
 * Só leitura e só no DEV local. Para cada empresa e mês compara o que as telas
 * antigas mostram (as mesmas funções das rotas antigas) com o que o dashboard
 * canônico mostra para o mesmo período. Também confere os rankings antigos de
 * chope contra o ranking canônico por agenda/ocorrência e lista as comandas
 * antigas sem mapeamento para o modelo PDV.
 *
 * A saída é só agregada: ids, contagens e valores. Nenhum nome nem telefone.
 *
 * Uso (na pasta backend):
 *   NODE_ENV=development TZ=America/Sao_Paulo node --env-file=.env.development \
 *     --import ../scripts/node24-tsx-host.mjs --import tsx \
 *     scripts/conciliar-historico-legado.ts [--saida <arquivo.md>]
 */
import { writeFile } from 'node:fs/promises';
import {
  arredondar,
  brl,
  chaveMes,
  compararRanking,
  compararTotais,
  descreverDiferencas,
  explicarNaoMapeada,
  mesesEntre,
  porFormaDeLista,
  rankingTotais,
  somarTotais,
  totaisVazios,
  validarAmbienteConciliacao,
  type ComandaNaoMapeada,
  type Mes,
  type Totais,
} from './conciliar-historico-legado-lib.js';

// Valida antes de importar prisma.ts, que cria o client ao carregar o módulo.
validarAmbienteConciliacao(process.env);
// Uma conexão só, para a sessão somente leitura valer para todas as consultas.
delete process.env.PRISMA_SQL_CAPTURE;
{
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set('connection_limit', '1');
  process.env.DATABASE_URL = url.toString();
}

const { prisma } = await import('../src/lib/prisma.js');
const { buildCervejariaDashboard } = await import('../src/lib/cervejaria-dashboard.js');
const { buildOperacaoDashboard } = await import('../src/lib/operacao/dashboard.js');
const { buildEventoResumoExecutivo } = await import('../src/lib/evento-resumo-executivo.js');
const { parseCervejariaDashboardPeriodo } = await import('../src/lib/cervejaria-dashboard-periodo.js');
const { aggregateChopeRanking, mesToDateRange } = await import('../src/lib/chope-ranking.js');

const saidaIdx = process.argv.indexOf('--saida');
const saida = saidaIdx > 0 ? process.argv[saidaIdx + 1] : undefined;

async function garantirSomenteLeitura() {
  await prisma.$executeRawUnsafe('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
  const rows = await prisma.$queryRawUnsafe<Array<{ transaction_read_only: string }>>('SHOW transaction_read_only');
  if (rows[0]?.transaction_read_only !== 'on') throw new Error('Sessão não ficou somente leitura; conciliação abortada');
}

type Linha = string;
const out: Linha[] = [];
const log = (linha = '') => out.push(linha);

function totaisDashboardAntigo(d: Awaited<ReturnType<typeof buildCervejariaDashboard>>): Totais {
  // A tela antiga conta avulsas dentro de "Comandas atendidas".
  return { vendido: arredondar(d.resumo.receitaTotal), comandas: d.resumo.comandasAtendidas, porForma: porFormaDeLista(d.porPagamento) };
}

function totaisDashboardCanonico(d: Awaited<ReturnType<typeof buildOperacaoDashboard>>): Totais {
  // A tela canônica mostra "Comandas atendidas" sem as avulsas e "Vendas avulsas" à parte.
  return {
    vendido: arredondar(d.resumo.receitaTotal),
    comandas: d.resumo.comandasAtendidas + d.resumo.vendasAvulsas,
    porForma: porFormaDeLista(d.porPagamento.map((p) => ({ forma: String(p.forma), valor: p.valor }))),
  };
}

function mesDe(data: Date): Mes {
  return { ano: data.getFullYear(), mes: data.getMonth() + 1 };
}

/** Mesmo escopo de `personalClientScope` em routes/ranking.ts (ranking canônico). */
const personalClientScope = (cervejariaId: string) => ({
  tipo: { in: ['COMANDA', 'MESA', 'FICHA', 'APELIDO'] as Array<'COMANDA' | 'MESA' | 'FICHA' | 'APELIDO'> },
  cliente: { is: { cervejariaId, isSistema: false } },
  status: { not: 'CANCELADA' as const },
});

const incluirRanking = { cliente: true, itens: { include: { produto: true } } } as const;

async function main() {
  await garantirSomenteLeitura();
  const agora = new Date();
  const mesAtual = mesDe(agora);

  const empresas = await prisma.cervejaria.findMany({ select: { id: true, ativo: true }, orderBy: { id: 'asc' } });

  log('## 1. Quadro por empresa e mês');
  log();
  log('Antiga = `GET /api/cervejaria/dashboard` (`buildCervejariaDashboard`, tela `/dashboard`). ');
  log('Resumos = soma de `GET /api/eventos/:id/resumo-executivo` (`buildEventoResumoExecutivo`) dos eventos encerrados com data no mês. ');
  log('Canônica = `GET /api/operacao/dashboard` (`buildOperacaoDashboard`, tela `/operacao/dashboard`). ');
  log('"Comandas" = vendas fechadas (comandas + vendas avulsas). "Recebido" = pagamentos por forma.');
  log();

  const divergenciasQuadro: string[] = [];
  const divergenciasResumo: string[] = [];
  let mesesComparados = 0;

  for (const empresa of empresas) {
    const [primeiraComanda, primeiroEvento] = await Promise.all([
      prisma.comanda.findFirst({
        where: {
          status: 'FECHADA',
          fechadaEm: { not: null },
          OR: [{ evento: { cervejariaId: empresa.id } }, { pontoVenda: { cervejariaId: empresa.id } }],
        },
        orderBy: { fechadaEm: 'asc' },
        select: { fechadaEm: true },
      }),
      prisma.evento.findFirst({ where: { cervejariaId: empresa.id, data: { not: null } }, orderBy: { data: 'asc' }, select: { data: true } }),
    ]);
    const inicios = [primeiraComanda?.fechadaEm, primeiroEvento?.data].filter((d): d is Date => d instanceof Date);
    if (inicios.length === 0) continue;
    const inicio = mesDe(new Date(Math.min(...inicios.map((d) => d.getTime()))));

    const eventos = await prisma.evento.findMany({
      where: { cervejariaId: empresa.id, status: 'FECHADO', data: { not: null } },
      select: { id: true, data: true },
    });

    log(`### Empresa \`${empresa.id}\` (${empresa.ativo ? 'ativa' : 'inativa'})`);
    log();
    log('| Mês | Vendido antiga | Vendido canônica | Comandas antiga | Comandas canônica | Vendido resumos | Comandas resumos | Quadro bate? | Resumos batem? |');
    log('|---|---:|---:|---:|---:|---:|---:|---|---|');

    for (const mes of mesesEntre(inicio, mesAtual)) {
      const parsed = parseCervejariaDashboardPeriodo({ modo: 'mes', ano: String(mes.ano), mes: String(mes.mes) }, agora);
      if (!parsed.ok) throw new Error(`Período inválido ${chaveMes(mes)}: ${parsed.error}`);
      const antiga = totaisDashboardAntigo(await buildCervejariaDashboard(empresa.id, parsed.periodo, undefined, 'todos'));
      let canonica: Totais;
      let canonicaIndisponivel: string | null = null;
      try {
        canonica = totaisDashboardCanonico(await buildOperacaoDashboard(empresa.id, parsed.periodo));
      } catch (error) {
        // A tela canônica responde com erro (ex.: 409 sem configuração do PDV): ela mostra zero.
        canonicaIndisponivel = (error as { code?: string }).code ?? 'erro';
        canonica = totaisVazios();
      }

      let resumos = totaisVazios();
      const eventosDoMes = eventos.filter((e) => e.data && e.data.getUTCFullYear() === mes.ano && e.data.getUTCMonth() + 1 === mes.mes);
      for (const evento of eventosDoMes) {
        const r = await buildEventoResumoExecutivo(evento.id, empresa.id);
        if (!r || 'forbidden' in r) continue;
        resumos = somarTotais(resumos, {
          vendido: arredondar(r.resumo.receitaTotal),
          comandas: r.resumo.comandasAtendidas,
          porForma: porFormaDeLista(r.porPagamento.map((p: { forma: string; valor: number }) => ({ forma: String(p.forma), valor: p.valor }))),
        });
      }

      const vazio = antiga.vendido === 0 && canonica.vendido === 0 && antiga.comandas === 0 && canonica.comandas === 0
        && Object.keys(antiga.porForma).length === 0 && Object.keys(canonica.porForma).length === 0 && eventosDoMes.length === 0;
      if (vazio) continue;
      mesesComparados += 1;

      const quadro = compararTotais(antiga, canonica);
      // Os resumos só cobrem comandas de evento: compara com a canônica só nos meses sem caixa.
      const resumoComparavel = eventosDoMes.length > 0;
      const resumo = resumoComparavel ? compararTotais(resumos, canonica) : null;
      if (!quadro.igual) divergenciasQuadro.push(`\`${empresa.id}\` ${chaveMes(mes)}: ${descreverDiferencas(quadro.diferencas)}`);
      if (resumo && !resumo.igual) divergenciasResumo.push(`\`${empresa.id}\` ${chaveMes(mes)}: ${descreverDiferencas(resumo.diferencas)}`);

      log(`| ${chaveMes(mes)} | ${brl(antiga.vendido)} | ${canonicaIndisponivel ? `indisponível (${canonicaIndisponivel})` : brl(canonica.vendido)} | ${antiga.comandas} | ${canonica.comandas} | ${resumoComparavel ? brl(resumos.vendido) : '—'} | ${resumoComparavel ? resumos.comandas : '—'} | ${quadro.igual ? 'sim' : '**não**'} | ${resumo ? (resumo.igual ? 'sim' : '**não**') : '—'} |`);
    }
    log();
  }

  log(`Meses com movimento comparados: ${mesesComparados}.`);
  log();
  log('### Diferenças no quadro (antiga × canônica)');
  log();
  if (divergenciasQuadro.length === 0) log('Nenhuma.');
  for (const d of divergenciasQuadro) log(`- ${d}`);
  log();
  log('### Diferenças nos resumos executivos (soma do mês × canônica)');
  log();
  if (divergenciasResumo.length === 0) log('Nenhuma.');
  for (const d of divergenciasResumo) log(`- ${d}`);
  log();

  // 2. Rankings de chope.
  log('## 2. Rankings de chope');
  log();
  log('Antiga = consultas de `routes/ranking.ts` para `/api/ranking/serie/:serieId`, `/api/ranking/evento/:eventoId` e `/api/ranking/evento/:eventoId/periodo`. ');
  log('Canônica = consultas de `/api/ranking/pdv/:pontoVendaId/periodo?agendaId=` (agenda) e `/api/ranking/pdv/:pontoVendaId?ocorrenciaId=` (ocorrência). ');
  log('A comparação é por id de cliente: total de mL de chope de cada um.');
  log();

  // A migração PDV manteve os ids: a série virou a agenda com o mesmo id e cada
  // evento virou a ocorrência com o mesmo id. O mapa da migração
  // (PdvMigrationMap) saiu do banco no TAP-221; a correspondência vem dos ids.
  const [agendasMesmoId, ocorrenciasMesmoId] = await Promise.all([
    prisma.agendaOperacional.findMany({ select: { id: true, pontoVendaId: true } }),
    prisma.ocorrenciaOperacional.findMany({ select: { id: true, pontoVendaId: true } }),
  ]);
  type MapaEvento = { destinationType: 'AGENDA_OPERACIONAL' | 'OCORRENCIA_OPERACIONAL'; destinationId: string; pontoVendaId: string };
  const mapaPorEvento = new Map<string, MapaEvento>([
    ...agendasMesmoId.map((a) => [a.id, { destinationType: 'AGENDA_OPERACIONAL' as const, destinationId: a.id, pontoVendaId: a.pontoVendaId }] as const),
    ...ocorrenciasMesmoId.map((o) => [o.id, { destinationType: 'OCORRENCIA_OPERACIONAL' as const, destinationId: o.id, pontoVendaId: o.pontoVendaId }] as const),
  ]);

  const series = await prisma.evento.findMany({
    where: { recorrencia: { not: 'NENHUMA' }, serieId: null },
    select: { id: true, cervejariaId: true, trailerId: true },
    orderBy: { id: 'asc' },
  });
  const divergenciasRanking: string[] = [];
  const explicadasRanking: string[] = [];
  log('### Ranking por série (antiga) × ranking por agenda (canônica)');
  log();
  log('A coluna "Bate só no histórico?" refaz a canônica só com as comandas de origem EVENTO (as migradas): mostra se a diferença vem só das vendas novas da mesma agenda.');
  log();
  log('| Série | Agenda mapeada | Escopo | Participantes antiga | Participantes canônica | mL antiga | mL canônica | Clientes divergentes | Bate? | Bate só no histórico? |');
  log('|---|---|---|---:|---:|---:|---:|---:|---|---|');
  for (const serie of series) {
    const mapa = mapaPorEvento.get(serie.id);
    const sessoes = await prisma.evento.findMany({ where: { serieId: serie.id, cervejariaId: serie.cervejariaId }, select: { id: true, data: true } });
    const meses = [...new Set(sessoes.filter((s) => s.data).map((s) => s.data!.toISOString().slice(0, 7)))].sort();
    for (const escopo of ['geral', ...meses]) {
      const range = escopo === 'geral' ? null : mesToDateRange(escopo);
      const ids = sessoes.filter((s) => !range || (s.data && s.data >= range.gte && s.data < range.lt)).map((s) => s.id);
      const antigas = ids.length ? await prisma.comanda.findMany({ where: { eventoId: { in: ids }, tipo: 'COMANDA' }, include: incluirRanking }) : [];
      const a = rankingTotais(aggregateChopeRanking(antigas));
      let c = rankingTotais([]);
      let soHistorico = rankingTotais([]);
      if (mapa?.destinationType === 'AGENDA_OPERACIONAL' && mapa.pontoVendaId) {
        const occurrenceScope = {
          ocorrenciaId: { not: null },
          ocorrencia: { is: { cervejariaId: serie.cervejariaId, pontoVendaId: mapa.pontoVendaId, agendaId: mapa.destinationId, ...(range ? { data: { gte: range.gte, lt: range.lt } } : {}) } },
        };
        const canonicas = await prisma.comanda.findMany({
          where: {
            pontoVendaId: mapa.pontoVendaId,
            ...personalClientScope(serie.cervejariaId),
            OR: [{ origem: 'CAIXA', ...occurrenceScope }, { origem: 'EVENTO', ...occurrenceScope }],
          },
          include: incluirRanking,
        });
        c = rankingTotais(aggregateChopeRanking(canonicas));
        soHistorico = rankingTotais(aggregateChopeRanking(canonicas.filter((comanda) => comanda.origem === 'EVENTO')));
      }
      const cmp = compararRanking(a, c);
      const cmpHistorico = compararRanking(a, soHistorico);
      if (!cmp.igual && !cmpHistorico.igual) divergenciasRanking.push(`série \`${serie.id}\` ${escopo}: ${cmp.clientesDivergentes} cliente(s) com litragem diferente (antiga ${cmp.totalMl.antiga} mL, canônica ${cmp.totalMl.canonica} mL)`);
      log(`| \`${serie.id}\` | ${mapa ? `${mapa.destinationType} \`${mapa.destinationId}\`` : 'sem mapa'} | ${escopo} | ${cmp.participantes.antiga} | ${cmp.participantes.canonica} | ${cmp.totalMl.antiga} | ${cmp.totalMl.canonica} | ${cmp.clientesDivergentes} | ${cmp.igual ? 'sim' : '**não**'} | ${cmpHistorico.igual ? 'sim' : '**não**'} |`);
      if (!cmp.igual && cmpHistorico.igual) explicadasRanking.push(`série \`${serie.id}\` ${escopo}: a canônica soma ${cmp.totalMl.canonica - cmp.totalMl.antiga} mL de vendas novas (origem CAIXA) da mesma agenda; o histórico bate`);
    }
  }
  log();

  log('### Ranking por evento / TV antiga (antiga) × ranking por ocorrência (canônica)');
  log();
  const eventosComComanda = await prisma.evento.findMany({
    where: { recorrencia: 'NENHUMA', comandas: { some: {} } },
    select: { id: true, cervejariaId: true },
    orderBy: { id: 'asc' },
  });
  let eventosIguais = 0;
  let eventosSemOcorrencia = 0;
  for (const evento of eventosComComanda) {
    const mapa = mapaPorEvento.get(evento.id);
    const antigas = await prisma.comanda.findMany({ where: { eventoId: evento.id, tipo: 'COMANDA' }, include: incluirRanking });
    const a = rankingTotais(aggregateChopeRanking(antigas));
    let c = rankingTotais([]);
    if (mapa?.destinationType === 'OCORRENCIA_OPERACIONAL' && mapa.pontoVendaId) {
      const canonicas = await prisma.comanda.findMany({
        where: {
          ...personalClientScope(evento.cervejariaId),
          pontoVendaId: mapa.pontoVendaId,
          OR: [
            { origem: 'CAIXA', ocorrenciaId: mapa.destinationId },
            { origem: 'EVENTO', ocorrenciaId: mapa.destinationId, ocorrencia: { is: { cervejariaId: evento.cervejariaId, pontoVendaId: mapa.pontoVendaId } } },
          ],
        },
        include: incluirRanking,
      });
      c = rankingTotais(aggregateChopeRanking(canonicas));
    } else {
      eventosSemOcorrencia += 1;
    }
    const cmp = compararRanking(a, c);
    if (cmp.igual) eventosIguais += 1;
    else if (!mapa) explicadasRanking.push(`evento \`${evento.id}\`: sem mapeamento para o PDV (ver seção 3); a antiga tem ${cmp.totalMl.antiga} mL`);
    else divergenciasRanking.push(`evento \`${evento.id}\`${mapa ? '' : ' (sem mapa)'}: ${cmp.clientesDivergentes} cliente(s) com litragem diferente (antiga ${cmp.totalMl.antiga} mL, canônica ${cmp.totalMl.canonica} mL)`);
  }
  log(`Eventos com comanda: ${eventosComComanda.length}; ranking igual: ${eventosIguais}; sem ocorrência mapeada: ${eventosSemOcorrencia}.`);
  log();

  log('### Ranking por período do trailer (antiga, `/ranking/periodo/:eventoId`)');
  log();
  log('Junta todos os eventos do trailer (séries e avulsos) no mês ou no geral. A tela canônica só tem ranking por turno, ocorrência ou agenda: não há equivalente direto. Totais da antiga, por trailer:');
  log();
  const trailers = await prisma.evento.groupBy({ by: ['cervejariaId', 'trailerId'], where: { data: { not: null }, comandas: { some: {} } } });
  for (const t of trailers) {
    const ids = (await prisma.evento.findMany({ where: { cervejariaId: t.cervejariaId, trailerId: t.trailerId, data: { not: null } }, select: { id: true } })).map((e) => e.id);
    const antigas = await prisma.comanda.findMany({ where: { eventoId: { in: ids }, tipo: 'COMANDA' }, include: incluirRanking });
    const a = rankingTotais(aggregateChopeRanking(antigas));
    log(`- trailer \`${t.trailerId}\` (empresa \`${t.cervejariaId}\`): ${a.participantes} participantes, ${a.totalMl} mL no geral.`);
  }
  log();
  log('### Diferenças explicadas nos rankings');
  log();
  if (explicadasRanking.length === 0) log('Nenhuma.');
  for (const d of explicadasRanking) log(`- ${d}`);
  log();
  log('### Diferenças não explicadas pelo script nos rankings');
  log();
  if (divergenciasRanking.length === 0) log('Nenhuma.');
  for (const d of divergenciasRanking) log(`- ${d}`);
  log();

  // 3. Comandas antigas sem mapeamento.
  log('## 3. Comandas do modelo por evento sem mapeamento para o PDV');
  log();
  const comandasEvento = await prisma.comanda.findMany({
    where: { origem: 'EVENTO' },
    select: { id: true, status: true, total: true, fechadaEm: true, pontoVendaId: true, evento: { select: { cervejariaId: true, cervejaria: { select: { ativo: true } } } } },
  });
  const naoMapeadas: ComandaNaoMapeada[] = [];
  for (const comanda of comandasEvento) {
    // A migração manteve o id da comanda e preencheu o pontoVendaId: é o que marca a comanda como migrada.
    if (comanda.pontoVendaId) continue;
    const cervejariaId = comanda.evento?.cervejariaId ?? '';
    const temPontoVenda = cervejariaId ? (await prisma.pontoVenda.count({ where: { cervejariaId } })) > 0 : false;
    naoMapeadas.push({
      comandaId: comanda.id,
      cervejariaId,
      empresaAtiva: comanda.evento?.cervejaria.ativo ?? false,
      temPontoVenda,
      valor: arredondar(Number(comanda.total)),
      mesFechamento: comanda.fechadaEm ? chaveMes(mesDe(comanda.fechadaEm)) : null,
    });
  }
  log(`Comandas do modelo por evento: ${comandasEvento.length}; com mapa e ponto de venda: ${comandasEvento.length - naoMapeadas.length}; sem mapeamento: ${naoMapeadas.length}.`);
  log();
  if (naoMapeadas.length) {
    log('| Comanda | Empresa | Valor | Mês de fechamento | Motivo |');
    log('|---|---|---:|---|---|');
    for (const n of naoMapeadas) log(`| \`${n.comandaId}\` | \`${n.cervejariaId}\` | ${brl(n.valor)} | ${n.mesFechamento ?? '—'} | ${explicarNaoMapeada(n)} |`);
    log();
  }

  const final = await prisma.$queryRawUnsafe<Array<{ transaction_read_only: string }>>('SHOW transaction_read_only');
  log(`Sessão somente leitura até o fim: ${final[0]?.transaction_read_only === 'on' ? 'sim' : 'NÃO'}. Gerado em ${agora.toISOString()} (TZ do processo: ${Intl.DateTimeFormat().resolvedOptions().timeZone}).`);

  const texto = `${out.join('\n')}\n`;
  if (saida) await writeFile(saida, texto, 'utf8');
  else process.stdout.write(texto);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
