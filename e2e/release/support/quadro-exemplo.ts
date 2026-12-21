import type { Page } from '@playwright/test';

/**
 * Um mês cheio, com números inventados, para conferir o desenho do Quadro: criar doze turnos em dias
 * diferentes pela tela não dá, porque o servidor usa a hora de agora. As contas do servidor são
 * conferidas nos testes DSH, com vendas de verdade.
 */
// No turno, `comandas` é o total e já inclui as avulsas, como o servidor manda.
const TURNOS: Array<[dia: number, receita: number, comandas: number, avulsas: number, fiado: number]> = [
  [3, 1000, 18, 0, 0], [4, 3000, 52, 2, 0], [5, 1500, 27, 0, 0], [6, 2800, 47, 1, 0], [7, 2000, 33, 0, 0], [10, 1400, 25, 0, 0],
  [11, 3200, 55, 0, 85], [12, 1700, 30, 3, 0], [13, 3000, 49, 0, 0], [14, 2200, 38, 0, 0], [18, 3400, 58, 1, 0], [20, 2600, 44, 0, 0],
];
const PONTOS = [{ id: 'ponto-galpao', nome: 'Galpão' }, { id: 'ponto-truck', nome: 'Food truck da praça' }];
const PRODUTOS: Array<[nome: string, quantidade: number, receita: number, emCombo: number, saldo: number | null]> = [
  ['Pilsen 500 ml', 742, 8904, 96, 61.5], ['IPA 500 ml', 318, 5088, 40, 22], ['Porção de batata', 121, 4235, 0, 14],
  ['Hambúrguer artesanal da casa com queijo', 88, 3344, 30, 9], ['Weiss 300 ml', 163, 2119, 0, 35], ['Água sem gás', 210, 1050, 0, 84],
  ['Refrigerante lata', 96, 768, 12, 0], ['Couvert artístico', 60, 600, 0, null],
];
const data = (dia: number, hora: string) => `2026-11-${String(dia).padStart(2, '0')}T${hora}:00-03:00`;

export function quadroCheio({ comPontos = false } = {}) {
  const hoje = new Date();
  const [ano, mes] = [hoje.getFullYear(), hoje.getMonth() + 1];
  const receitaTotal = TURNOS.reduce((soma, [, receita]) => soma + receita, 0);
  const comandas = TURNOS.reduce((soma, [, , qtd]) => soma + qtd, 0);
  const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const parte = (valor: number) => Math.round((valor / receitaTotal) * 100);
  return {
    periodo: { tipo: 'mes', ano, mes, label: `${meses[mes - 1]}/${ano}` },
    resumo: {
      receitaTotal, totalRecebido: 26_930.5, historicoSemAtribuicao: { count: 0, total: 0, byForm: [] },
      totalPendente: 3_412.9, pendentePeriodo: 869.5, comandasAtendidas: comandas, vendasAvulsas: 7, receitaAvulsa: 154,
      ticketMedio: 57.68, itensVendidos: 1_798, combosVendidos: 59, receitaCombo: 2_655, percentualReceitaCombo: 10,
      receitaOpcionais: 412, unidadesOpcionais: 103, percentualReceitaOpcionais: 1, turnosCaixa: TURNOS.length, variacaoReceitaMesAnterior: -49,
    },
    evolucaoSemanal: [['Sem 1', 10_300], ['Sem 2', 11_500], ['Sem 3', 6_000], ['Sem 4', 0], ['Sem 5', 0]].map(([label, receita], i) =>
      ({ semana: i + 1, label, receita, comandas: Math.round(Number(receita) / 58) })),
    porPagamento: [['PIX', 14_200.5, 53], ['CARTAO_CREDITO', 7_310, 27], ['CARTAO_DEBITO', 3_920, 15], ['DINHEIRO', 1_500, 5]].map(
      ([forma, valor, percentual]) => ({ forma, valor, percentual })),
    porProduto: PRODUTOS.map(([nome, quantidade, receita, emCombo], i) => ({
      produtoId: `produto-${i}`, nome, quantidade, receita, percentual: parte(receita), quantidadeSolta: quantidade - emCombo,
      receitaSolta: receita - emCombo * 9, quantidadeEmCombo: emCombo, receitaEmCombo: emCombo * 9,
    })),
    porCombo: [['Balde com 5', 34, 1_700], ['Hambúrguer + chope', 25, 955]].map(([nome, quantidade, receita], i) => ({
      comboProdutoId: `combo-${i}`, nome, quantidade, receita, percentual: parte(Number(receita)) })),
    porOpcional: [['Bacon extra', 61, 305], ['Queijo extra', 42, 107]].map(([nome, quantidade, receita], i) => ({
      opcionalId: `opcional-${i}`, nome, quantidade, receita, percentual: parte(Number(receita)) })),
    porFuncionario: [['Bia', 231, 13_900], ['Caio', 158, 9_100], ['Duda', 87, 4_800]].map(([nome, qtd, receita]) => ({
      usuarioId: `usuario-${nome}`, nome, comandas: qtd, receita })),
    turnosRecentes: TURNOS.map(([dia, receita, qtd, avulsas, fiado], i) => {
      const ponto = PONTOS[comPontos && i % 3 === 1 ? 1 : 0];
      return {
        sessaoId: `turno-${dia}`, pontoVendaId: ponto.id, pontoNome: ponto.nome, diaOperacional: `2026-11-${String(dia).padStart(2, '0')}`,
        turnoDoDia: 1, turnosNoDia: 1, abertoPorNome: 'Bia', abertoEm: data(dia, '18:00'),
        // O turno do dia 20 fecha depois da meia-noite.
        fechadoEm: dia === 20 ? data(21, '00:40') : data(dia, '23:30'),
        receitaTotal: receita, totalRecebido: receita - fiado, fiadoQuitadoDepois: fiado, comandasAtendidas: qtd, vendasAvulsas: avulsas,
        receitaAvulsa: avulsas * 22, ticketMedio: receita / qtd, duracaoHoras: 5.5, receitaPorHora: receita / 5.5,
      };
    }),
    comparativoPontos: comPontos ? PONTOS.map((ponto, i) => ({
      pontoVendaId: ponto.id, nome: ponto.nome, turnos: i ? 4 : 8, receitaTotal: i ? 9_900 : 17_900, mediaPorTurno: 0,
      ticketMedio: 0, comandasAtendidas: i ? 172 : 304, vendasAvulsas: 0 })) : [],
    receitaAnual: meses.map((label, i) => {
      const receita = i + 1 > mes ? 0 : i + 1 === mes ? receitaTotal : [31_200, 35_800, 33_100, 38_900, 41_300, 39_700, 44_200, 46_800, 45_100, 52_300, 55_400][i];
      return { mes: i + 1, label, receita, comandas: Math.round(receita / 58) };
    }),
    anoVigente: ano,
  };
}

export function produtosDoQuadro() {
  return {
    periodo: { tipo: 'mes', label: 'Mês' }, controlaEstoque: true, pontoVendaId: null, escopoEstoque: 'ponto',
    produtos: PRODUTOS.map(([nome, quantidade, receita, , saldo], i) => ({
      produtoId: `produto-${i}`, nome, quantidadeVendida: quantidade, receita, entradas: saldo == null ? 0 : quantidade + Math.ceil(saldo),
      saidasVenda: saldo == null ? 0 : quantidade, outros: i === 0 ? 4 : 0, ajustes: 0, saldoAtual: saldo,
    })),
  };
}

function quadroPorDia(comPontos: boolean) {
  const mes = quadroCheio({ comPontos });
  return {
    ...mes, receitaAnual: [], resumo: { ...mes.resumo, variacaoReceitaMesAnterior: null },
    evolucaoSemanal: Array.from({ length: 20 }, (_, i) => {
      const turno = TURNOS.find(([dia]) => dia === i + 1);
      return { semana: i + 1, label: `${String(i + 1).padStart(2, '0')}/11`, receita: turno?.[1] ?? 0, comandas: turno?.[2] ?? 0 };
    }),
  };
}

/** Troca só as respostas do Quadro; o resto da tela continua falando com o servidor do teste. */
export async function comQuadroCheio(page: Page, { comPontos = false } = {}) {
  await page.route(/\/api\/operacao\/dashboard\?/, (rota) => rota.fulfill({
    json: rota.request().url().includes('modo=periodo') ? quadroPorDia(comPontos) : quadroCheio({ comPontos }),
  }));
  await page.route(/\/api\/operacao\/dashboard\/produtos\?/, (rota) => rota.fulfill({ json: produtosDoQuadro() }));
  if (!comPontos) return;
  await page.route(/\/api\/operacao\/contexto/, async (rota) => {
    const resposta = await rota.fetch();
    const contexto = await resposta.json();
    await rota.fulfill({ response: resposta, json: { ...contexto, pontosVenda: [...contexto.pontosVenda.slice(0, 1), { ...contexto.pontosVenda[0], ...PONTOS[1] }].map((ponto, i) => ({ ...ponto, nome: PONTOS[i].nome })) } });
  });
}
