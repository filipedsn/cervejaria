import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatCurrency } from '../../lib/api';
import { collapseText } from '../../lib/audit-journey';
import type { OperacaoDashboard } from '../../lib/operacao';
import { formatDuracaoTurnoMinutos, formatTurnoTitulo, pluralComandasOperacao } from '../../lib/operacao';
import { diaDoTurno, mediaPorDiaDaSemana, MESES, semPontasVazias } from '../../lib/quadro';
import { PAYMENT_LABELS } from '../../types';
import { IconChevronRight } from '../NavIcons';
import { QuadroBarras, QuadroBloco, QuadroColunas, type LinhaDeBarra } from './QuadroPecas';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const inteiro = (n: number) => n.toLocaleString('pt-BR');

function Numero({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {hint && <dd className="quadro-dica">{hint}</dd>}
    </div>
  );
}

function Turnos({ turnos, titulo, filtro, comPonto }: {
  turnos: OperacaoDashboard['turnosRecentes'];
  titulo: string;
  filtro: string;
  comPonto: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const ordenados = [...turnos].sort((a, b) => new Date(b.abertoEm).getTime() - new Date(a.abertoEm).getTime());
  return (
    <QuadroBloco titulo={titulo} nota={turnos.length > 1 ? 'mais recentes primeiro' : undefined}>
      <div className="quadro-turnos" data-todos={todos || undefined}>
        <div className="quadro-turno quadro-turno-titulos" aria-hidden>
          <span>Turno</span>
          <span>Vendas</span>
          <span>Recebido</span>
          <span>Comandas</span>
          <span>Ticket médio</span>
          <span>Receita/h</span>
          <span />
        </div>
        {ordenados.map((turno) => {
          const comandas = pluralComandasOperacao(turno.comandasAtendidas);
          // No turno, o total já inclui as vendas avulsas; os cartões do topo contam separado.
          const semAvulsas = Math.max(0, turno.comandasAtendidas - turno.vendasAvulsas);
          const duracao = formatDuracaoTurnoMinutos(
            Math.max(1, Math.round((new Date(turno.fechadoEm).getTime() - new Date(turno.abertoEm).getTime()) / 60_000)),
          );
          const fiado = turno.fiadoQuitadoDepois ?? 0;
          return (
            <Link
              key={turno.sessaoId}
              to={`/operacao/turnos/${turno.sessaoId}${filtro ? `?${filtro}` : ''}`}
              className="quadro-turno"
              // Nome que o registro de ações grava ao tocar: é o mesmo de antes do novo desenho.
              data-audit={collapseText(`${formatTurnoTitulo(turno.abertoEm, turno.fechadoEm)} ${formatCurrency(turno.receitaTotal)} vendas do turno ${comandas} atendidas ${formatCurrency(turno.totalRecebido)}`, 80)}
            >
              <span className="min-w-0">
                <strong>{diaDoTurno(turno.abertoEm)}</strong>
                {comPonto && ` · ${turno.pontoNome}`}
                <small>
                  {hora(turno.abertoEm)} – {hora(turno.fechadoEm)}
                  <span className="lg:hidden"> · {turno.vendasAvulsas > 0 ? `${turno.comandasAtendidas} ${turno.comandasAtendidas === 1 ? 'venda' : 'vendas'}` : comandas}</span>
                  <span className="max-lg:hidden"> · {duracao}</span>
                </small>
              </span>
              <span className="text-right">
                <b>{formatCurrency(turno.receitaTotal)}</b>
                <small className="quadro-por-hora">{formatCurrency(turno.receitaPorHora)}/h</small>
              </span>
              <span className="text-right max-lg:hidden">
                {formatCurrency(turno.totalRecebido)}
                {fiado > 0 && <small>+ {formatCurrency(fiado)} fiado depois</small>}
              </span>
              <span className="text-right max-lg:hidden">
                {semAvulsas}
                {turno.vendasAvulsas > 0 && (
                  <small>+ {turno.vendasAvulsas} {turno.vendasAvulsas === 1 ? 'avulsa' : 'avulsas'}</small>
                )}
              </span>
              <span className="text-right max-lg:hidden">{formatCurrency(turno.ticketMedio)}</span>
              <span className="text-right max-lg:hidden">{formatCurrency(turno.receitaPorHora)}</span>
              <IconChevronRight className="quadro-seta" />
            </Link>
          );
        })}
      </div>
      {turnos.length > 5 && (
        <button type="button" className={`quadro-link ${turnos.length <= 10 ? 'lg:hidden' : ''}`} onClick={() => setTodos(!todos)}>
          {todos ? 'Mostrar menos turnos' : `Ver os ${turnos.length} turnos`}
        </button>
      )}
    </QuadroBloco>
  );
}

const MAIS_VENDIDOS = { produtos: 'Produtos', combos: 'Combos', opcionais: 'Opcionais' } as const;
type MaisVendido = keyof typeof MAIS_VENDIDOS;

function MaisVendidos({ data }: { data: OperacaoDashboard }) {
  const [escolhido, setEscolhido] = useState<MaisVendido>('produtos');
  const [aberto, setAberto] = useState(false);
  const listas: Record<MaisVendido, LinhaDeBarra[]> = {
    produtos: data.porProduto.map((p) => ({
      chave: p.produtoId,
      nome: p.nome,
      valor: p.receita,
      extra: `${inteiro(p.quantidade)} un`,
      detalhe: `${p.percentual}% do faturamento · ${p.quantidadeSolta ?? 0} soltas (${formatCurrency(p.receitaSolta ?? 0)}) · ${p.quantidadeEmCombo ?? 0} em combo (${formatCurrency(p.receitaEmCombo ?? 0)})`,
    })),
    combos: (data.porCombo ?? []).map((c) => ({
      chave: c.comboProdutoId,
      nome: c.nome,
      valor: c.receita,
      extra: `${inteiro(c.quantidade)} ${c.quantidade === 1 ? 'combo' : 'combos'}`,
      detalhe: `${c.percentual}% do faturamento`,
    })),
    opcionais: (data.porOpcional ?? []).map((o) => ({
      chave: o.opcionalId,
      nome: o.nome,
      valor: o.receita,
      extra: `${inteiro(o.quantidade)} un`,
      detalhe: `${o.percentual}% do faturamento`,
    })),
  };
  const opcoes = (Object.keys(MAIS_VENDIDOS) as MaisVendido[]).filter((nome) => listas[nome].length > 0);
  if (opcoes.length === 0) return null;
  const atual = opcoes.includes(escolhido) ? escolhido : opcoes[0];
  const linhas = listas[atual];
  return (
    <QuadroBloco titulo={opcoes.length === 1 ? `${MAIS_VENDIDOS[atual]} mais vendidos` : 'Mais vendidos'}>
      {opcoes.length > 1 && (
        <div className="quadro-abas mb-2 w-full" role="group" aria-label="Mais vendidos">
          {opcoes.map((nome) => (
            <button
              key={nome}
              type="button"
              aria-pressed={atual === nome}
              data-audit={`Mais vendidos: ${MAIS_VENDIDOS[nome]}`}
              className={atual === nome ? 'aba-aberta' : ''}
              onClick={() => setEscolhido(nome)}
            >
              {MAIS_VENDIDOS[nome]}
            </button>
          ))}
        </div>
      )}
      <QuadroBarras linhas={aberto ? linhas : linhas.slice(0, 5).map((linha) => ({ ...linha, detalhe: undefined }))} />
      {aberto && atual === 'produtos' && (
        <p className="quadro-nota mt-2">Solta = vendida fora de combo. Em combo = parte de um combo.</p>
      )}
      <button type="button" className="quadro-link" onClick={() => setAberto(!aberto)}>
        {aberto ? 'Mostrar menos' : linhas.length > 5 ? `Ver os ${linhas.length} mais vendidos` : 'Ver detalhes'}
      </button>
    </QuadroBloco>
  );
}

export function QuadroVisao({ data, modo, ano, mes, emAndamento, comPonto, filtro }: {
  data: OperacaoDashboard;
  modo: 'mes' | 'periodo';
  ano: number;
  mes: number;
  emAndamento: boolean;
  comPonto: boolean;
  filtro: string;
}) {
  const { resumo, turnosRecentes } = data;
  const comparativoPontos = data.comparativoPontos ?? [];
  const evolucao = semPontasVazias(data.evolucaoSemanal);
  const dias = mediaPorDiaDaSemana(turnosRecentes);
  const melhorDia = Math.max(...dias.map((dia) => dia.media), 0);
  const variacao = resumo.variacaoReceitaMesAnterior;
  const noAno = ano === data.anoVigente;
  const mesPassado = emAndamento && noAno && mes > 1 ? data.receitaAnual[mes - 2] : undefined;
  const vazio = resumo.receitaTotal === 0 && resumo.totalRecebido === 0 && turnosRecentes.length === 0;
  // Mês em andamento contra mês inteiro sempre cai: sem cor, para não parecer alarme.
  const tom = emAndamento || variacao == null ? undefined : variacao >= 0 ? 'subiu' : 'caiu';

  return (
    <>
      <section className="quadro-cartao quadro-heroi">
        <div>
          <div>
            <p className="quadro-rotulo">Vendas no período</p>
            <p className="quadro-grande">{formatCurrency(resumo.receitaTotal)}</p>
          </div>
          {variacao != null && (
            <p className="quadro-variacao" data-tom={tom}>
              {variacao >= 0 ? '▲' : '▼'} {Math.abs(variacao)}% vs mês anterior
            </p>
          )}
          {variacao != null && emAndamento && (
            <p className="quadro-nota mt-1.5">
              Mês em andamento.
              {mesPassado && <> {MESES[mes - 2]} inteiro: <span className="whitespace-nowrap">{formatCurrency(mesPassado.receita)}</span></>}
            </p>
          )}
        </div>
        {modo === 'mes' && (
          <QuadroColunas
            titulo={`Receita mês a mês · ${data.anoVigente}`}
            dica="Toque em um mês para ver o valor."
            atual={noAno ? mes - 1 : -1}
            colunas={data.receitaAnual.map((m) => ({ nome: MESES[m.mes - 1], curto: m.label.slice(0, 1), valor: m.receita, comandas: m.comandas }))}
          />
        )}
        {modo === 'periodo' && evolucao.length > 1 && (
          <QuadroColunas
            titulo="Evolução diária"
            dica="Toque em um dia para ver o valor."
            colunas={evolucao.map((d) => ({ nome: d.label, curto: d.label.slice(0, 2), valor: d.receita, comandas: d.comandas }))}
          />
        )}
      </section>

      <dl className="quadro-cartao quadro-numeros">
        <Numero label="Recebido no período" value={formatCurrency(resumo.totalRecebido)} />
        <Numero
          label="Pendente do período"
          value={formatCurrency(resumo.pendentePeriodo ?? 0)}
          hint={`Em aberto hoje (todos os meses): ${formatCurrency(Number.isFinite(resumo.totalPendente) ? resumo.totalPendente : 0)}`}
        />
        <Numero label="Ticket médio" value={formatCurrency(resumo.ticketMedio)} />
        <Numero label="Comandas atendidas" value={inteiro(resumo.comandasAtendidas)} />
      </dl>

      <dl className="quadro-cartao quadro-outros">
        <Numero label="Vendas avulsas" value={inteiro(resumo.vendasAvulsas)} />
        <Numero label="Itens vendidos" value={inteiro(resumo.itensVendidos)} />
        <Numero label="Turnos de caixa" value={inteiro(resumo.turnosCaixa)} />
        <Numero
          label="Combos vendidos"
          value={`${inteiro(resumo.combosVendidos ?? 0)} · ${formatCurrency(resumo.receitaCombo ?? 0)} · ${resumo.percentualReceitaCombo ?? 0}%`}
        />
        <Numero
          label="Opcionais"
          value={`${inteiro(resumo.unidadesOpcionais ?? 0)} un · ${formatCurrency(resumo.receitaOpcionais ?? 0)} · ${resumo.percentualReceitaOpcionais ?? 0}%`}
        />
      </dl>

      {resumo.historicoSemAtribuicao.count > 0 && (
        <div className="rounded-xl border border-line bg-surface-lighter/60 px-4 py-3 text-sm text-ink-soft">
          <strong className="text-ink">Histórico sem atribuição de caixa:</strong>{' '}
          {formatCurrency(resumo.historicoSemAtribuicao.total)} em {resumo.historicoSemAtribuicao.count} pagamentos.
          {' '}Esse valor já está incluído uma vez em “Recebido no período” e não compõe os totais dos turnos.
        </div>
      )}

      {vazio ? (
        <p className="turno-vazio">
          Nenhuma venda fechada {modo === 'periodo' ? `em ${data.periodo.label}` : `em ${MESES[mes - 1]} ${ano}`}
        </p>
      ) : (
        <div className="quadro-colunado">
          <div>
            {turnosRecentes.length > 0 && (
              <Turnos
                turnos={turnosRecentes}
                titulo={modo === 'periodo' ? 'Turnos encerrados no período' : 'Turnos encerrados no mês'}
                filtro={filtro}
                comPonto={comPonto}
              />
            )}
            <MaisVendidos data={data} />
          </div>
          <div>
            {dias.length > 1 && (
              <div className="quadro-primeiro">
                <QuadroBloco titulo="Qual dia rende mais" nota="média por turno">
                  <ul>
                    {dias.map((dia) => (
                      <li key={dia.dia} className="quadro-dia" data-destaque={dia.media === melhorDia || undefined}>
                        <span>{dia.dia}</span>
                        <div className="quadro-trilho" aria-hidden>
                          <i
                            data-destaque={dia.media === melhorDia || undefined}
                            style={{ width: melhorDia > 0 ? `${(dia.media / melhorDia) * 100}%` : 0 }}
                          />
                        </div>
                        <b>{formatCurrency(dia.media)}</b>
                      </li>
                    ))}
                  </ul>
                </QuadroBloco>
              </div>
            )}
            {data.porPagamento.length > 0 && (
              <QuadroBloco titulo="Recebimentos por forma">
                <QuadroBarras
                  linhas={data.porPagamento.map((p) => ({
                    chave: p.forma,
                    nome: PAYMENT_LABELS[p.forma as keyof typeof PAYMENT_LABELS] ?? p.forma,
                    valor: p.valor,
                    extra: `${p.percentual}%`,
                  }))}
                />
              </QuadroBloco>
            )}
            {modo === 'mes' && (
              <QuadroBloco titulo="Evolução semanal">
                <QuadroBarras
                  linhas={evolucao.map((semana) => ({
                    chave: semana.label,
                    nome: semana.label,
                    valor: semana.receita,
                    extra: pluralComandasOperacao(semana.comandas),
                  }))}
                />
              </QuadroBloco>
            )}
            {comparativoPontos.length > 1 && (
              <QuadroBloco titulo="Comparativo por ponto de venda">
                <QuadroBarras
                  linhas={comparativoPontos.map((ponto) => ({
                    chave: ponto.pontoVendaId,
                    nome: ponto.nome,
                    valor: ponto.receitaTotal,
                    detalhe: `${ponto.turnos} ${ponto.turnos === 1 ? 'turno' : 'turnos'} · ${pluralComandasOperacao(ponto.comandasAtendidas)}`,
                  }))}
                />
              </QuadroBloco>
            )}
            {data.porFuncionario.length > 0 && (
              <QuadroBloco titulo="Receita × funcionário" nota="quem fechou a conta">
                <QuadroBarras
                  linhas={data.porFuncionario.map((f) => ({
                    chave: f.usuarioId ?? f.nome,
                    nome: f.nome,
                    valor: f.receita,
                    extra: pluralComandasOperacao(f.comandas),
                  }))}
                />
              </QuadroBloco>
            )}
          </div>
        </div>
      )}
    </>
  );
}
