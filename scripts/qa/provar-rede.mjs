/**
 * Prova que os testes pegam quebras: estraga uma regra da tela por vez e confere se algum teste reprova.
 * A troca acontece só na memória da montagem (frontend/vite.mutacao.config.ts); nenhum arquivo é alterado.
 *
 *   node scripts/qa/provar-rede.mjs --conferir     confere só se os trechos ainda existem
 *   node scripts/qa/provar-rede.mjs                roda todas (cerca de 1 minuto cada)
 *   node scripts/qa/provar-rede.mjs --so=fechar    roda as que têm o texto no nome
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DETALHE = 'pages/operacao/OperacaoComandaDetailPage.tsx';
const CAIXA = 'components/operacao/PainelCaixaOperacao.tsx';
const QUEBRAS = [
  ['lancar-sem-permissao', DETALHE, '{aberta && podeOperarComanda && (', '{aberta && (', 'RBAC-S10'],
  ['fechar-sem-permissao', DETALHE, 'disabled={!podeFecharComanda || !podeReceber ||', 'disabled={!podeReceber ||', 'RBAC-S12'],
  ['retirar-item-sem-permissao', DETALHE, 'disabled={itemEmEdicao || !podeCancelarItem}', 'disabled={itemEmEdicao}', 'RBAC-S13'],
  ['desconto-sem-permissao', DETALHE, "  const hasActionBar = aberta || !aberta;\n  const podeAplicarDesconto = canPermission('discount.apply') && podeDarDescontoOperacao;", '  const hasActionBar = aberta || !aberta;\n  const podeAplicarDesconto = true;', 'RBAC-S20'],
  ['pendente-sem-telefone', DETALHE, 'deferDisabled={!clienteElegivelParaPendente || totalAPagar <= 0 || cobrarPendencias}', 'deferDisabled={false}', 'TPG-S06'],
  ['pagamento-fecha-ao-tocar-fora', 'components/PaymentFormModal.tsx', 'closeOnBackdrop={false}', 'closeOnBackdrop', 'TPG-S04'],
  ['janela-nao-fecha-com-esc', 'components/Modal.tsx', "'Escape'", "'F9'", 'TPG-S12'],
  ['soma-errada-pagar-juntas', 'pages/operacao/OperacaoComandasPage.tsx', 'selectedComandas.reduce((sum, c) => sum + faltaPagarComanda(c), 0)', 'selectedComandas.reduce((sum, c) => sum + c.total, 0)', 'TCM-S06'],
  ['comandas-param-de-atualizar', 'pages/operacao/OperacaoComandasPage.tsx', 'const pollMs = usePollInterval(30_000);', 'const pollMs = false as const;', 'TAT-S01'],
  ['caixa-movimento-sem-permissao', CAIXA, "            {canPermission('cash.movement.write') && <>\n              {canPermission('cash.movement.write') && <button", '            {<>\n              {<button', 'TCX-S05'],
  ['caixa-encerra-sem-motivo', CAIXA, 'if (motivoEncerramentoAdministrativo.trim().length < 8) {', 'if (motivoEncerramentoAdministrativo.trim().length < 0) {', 'TCX-S07'],
  ['caixa-contagem-trocada', CAIXA, "contadoPix: parseCurrencyInput(contado.pix ?? '0')", "contadoPix: parseCurrencyInput(contado.debito ?? '0')", 'TCX-S03'],
  ['cozinha-prepara-sem-permissao', 'pages/operacao/OperacaoCozinhaPage.tsx', 'onAvancar={podeAvancarPreparo ? (', 'onAvancar={true ? (', 'RBAC-S15'],
  ['cozinha-apita-ao-abrir', 'hooks/useOperacaoCozinha.ts', '      pedidosConhecidos.current = idsAtuais;\n      alerta.ignorar([...idsAtuais]);\n      return;\n', '      pedidosConhecidos.current = new Set();\n', 'TCZ-S02'],
  ['cozinha-aviso-de-menos', 'hooks/useCozinhaAlerta.ts', '      void playAlertaAgora();\n    },\n    [ativo],', '    },\n    [ativo],', 'TCZ-S02'],
  ['som-do-bar-igual-ao-da-cozinha', 'hooks/useCozinhaAlerta.ts', "const STORAGE_KEY_COZINHA = 'quiver:cozinha-alerta';", "const STORAGE_KEY_COZINHA = 'quiver:bar-alerta';", 'TCZ-S02'],
  ['caixa-suprimento-sem-permissao', CAIXA, "sm:grid-cols-4\">\n              {canPermission('cash.movement.write') && <button", 'sm:grid-cols-4">\n              {<button', 'TCX-S05'],
  ['servir-so-em-comandas', 'components/Layout.tsx', '  useAtendimentoBalcao();\n', '', 'TEA-S03'],
  ['montagem-sem-permissao', 'components/OperacaoMontagemChopeHeaderButton.tsx', " && canPermission('taps.operate')", '', 'TEA-S02'],
  ['atrasada-conta-errado', 'pages/operacao/OperacaoContasPendentesPage.tsx', 'diasEmAbertoDesde(conta.createdAt) >= 3;', 'diasEmAbertoDesde(conta.createdAt) > 3;', 'TDV-S03'],
  ['estoque-sem-urgencia', 'pages/operacao/OperacaoEstoquePage.tsx', 'return prioridade[a.statusEstoque] - prioridade[b.statusEstoque];', 'return prioridade[b.statusEstoque] - prioridade[a.statusEstoque];', 'TES-S01'],
  ['agenda-perde-rascunho', 'components/operacao/AgendaOperacionalPanel.tsx', 'const blocker = useBlocker(dirty);', 'const blocker = useBlocker(false);', 'TAG-S02'],
  ['whatsapp-sem-ddi', 'components/PdvPortalQrButton.tsx', "telefone.startsWith('55') ? telefone : '55' + telefone", 'telefone', 'TAJ-S06'],
  ['mes-a-mes-no-periodo', 'components/operacao/QuadroVisao.tsx', "        {modo === 'mes' && (\n          <QuadroColunas", '        {true && (\n          <QuadroColunas', 'TQD-S02'],
  ['quadro-turnos-antigos-primeiro', 'components/operacao/QuadroVisao.tsx', 'new Date(b.abertoEm).getTime() - new Date(a.abertoEm).getTime()', 'new Date(a.abertoEm).getTime() - new Date(b.abertoEm).getTime()', 'TQD-S08'],
  ['quadro-soma-no-lugar-da-media', 'lib/quadro.ts', 'media: soma[i].total / soma[i].turnos,', 'media: soma[i].total,', 'TQD-S08'],
  ['quadro-mes-aberto-vira-alarme', 'components/operacao/QuadroVisao.tsx', 'const tom = emAndamento || variacao == null', 'const tom = variacao == null', 'TQD-S08'],
  ['quadro-inventa-saldo', 'components/operacao/OperacaoDashboardProdutosTab.tsx', '{row.saldoAtual != null\n                          ? <>', '{true\n                          ? <>', 'TQD-S09'],
  ['quadro-carrega-para-sempre', 'pages/operacao/OperacaoDashboardPage.tsx', "aba === 'visao' && isError && !data", 'false', 'TQD-X01'],
  ['menu-sem-permissao', 'components/NavIcons.tsx', "(!('permissionOnly' in item && item.permissionOnly) || pode(item.permissionOnly)) &&", 'true &&', 'RBAC-S09'],
  ['cobra-divida-sem-somar', DETALHE, 'Math.max(0, totalComDesconto - pagoParcial) + pendenciaNoFechamento', 'Math.max(0, totalComDesconto - pagoParcial)', 'TDR-S02'],
  ['combo-incompleto', 'components/operacao/AdicionarItensOperacaoModal.tsx', 'const comboCompleto = Boolean(composicao && escolhasCompletas(composicao.grupos, escolhasCombo));', 'const comboCompleto = Boolean(composicao);', 'TDR-S03'],
  ['conta-som-so-libera-com-pendencia', 'hooks/useComandasAtendimentoAlarme.ts', 'useEffect(() => (ativo ? manterAudioLiberado() : undefined), [ativo]);', 'useEffect(() => (ativo && precisaAlarme ? manterAudioLiberado() : undefined), [ativo, precisaAlarme]);', 'TCM-S15', 'mobile'],
  ['conta-som-no-gesto-errado', 'lib/pedido-alert.ts', "['pointerup', 'touchend', 'click', 'keydown'] as const", "['pointerdown'] as const", 'TCM-S15', 'mobile'],
  ['conta-antiga-fica-muda', 'hooks/usePedidoDeConta.ts', 'const chamando = pendentes.length > 0;', 'const chamando = chegou;', 'TCM-S15', 'mobile'],
  ['conta-repete-ao-atualizar', 'lib/pedido-de-conta.ts', '.filter((item) => !conhecidos.has(item))', '', 'TCM-S15', 'mobile'],
  ['conta-muda-dentro-da-comanda', DETALHE, '  useAvisoDePedidoDeConta(comanda);\n', '', 'TCM-S16', 'mobile'],
  ['some-resolver-solicitacao', DETALHE, '{aberta && comanda.solicitacaoPagamentoEm && <div', '{false && comanda.solicitacaoPagamentoEm && <div', 'TDR-S01'],
  ['atualiza-no-meio-da-venda', 'hooks/useTrabalhoEmAndamento.ts', 'if (!ativo) return;', 'if (ativo || !ativo) return;', 'TDR-S13'],
  ['janela-sem-marca-de-janela', 'components/Modal.tsx', '        aria-modal\n', '', 'TDR-S13'],
  ['resumo-conta-cancelado', 'lib/operacao.ts', '      if (item.cancelamentoPendenteEm || item.canceladoEm) continue;\n      if (!itemCobradoAoLancar', '      if (!itemCobradoAoLancar', 'TDR-S14'],
  ['servir-fora-do-topo', 'lib/operacao.ts', 'if (pendenteA !== pendenteB) return pendenteB - pendenteA;', '', 'TDR-S15'],
  ['mesa-acima-do-limite-some', 'lib/operacao.ts', 'return [...mesasConfiguradas, ...mesasOcupadasForaDoLimite];', 'return mesasConfiguradas;', 'TDR-S15'],
  ['abas-fora-da-ordem', 'components/operacao/AdicionarItensOperacaoModal.tsx', 'return aIndex - bIndex || a.label', 'return a.label', 'TDR-S17'],
  ['busca-ignora-telefone', 'lib/contas-pendentes-busca.ts', "    conta.cliente.telefone ?? '',\n", '', 'TDV-S01'],
  ['convite-aparece-sempre', 'lib/pwa-display.ts', "const DISMISS_KEY = 'quiver-tap-pwa-safari-hint';", "const DISMISS_KEY = 'x' + Math.random();", 'TEA-S04'],
  ['defeito-linhas-do-carrinho-juntas', 'lib/operacao.ts', '    linha.opcionais ?? [], linha.combo?.escolhas ?? null,', '    linha.combo?.escolhas ?? null,', 'TPG-X0'],
  ['defeito-pede-estoque-sem-permissao', DETALHE, "const acompanhaSaldo = controlaEstoque && canPermission('inventory.read');", 'const acompanhaSaldo = controlaEstoque;', 'RBAC-X11'],
  ['defeito-esgotado-nao-aparece', 'components/operacao/GradeProdutos.tsx', 'saldo === null ? Boolean(produto.esgotado) : saldo <= 0', 'saldo !== null && saldo <= 0', 'RBAC-X11'],
  ['defeito-recusa-some-ao-pagar-juntas', 'pages/operacao/OperacaoComandasPage.tsx', 'headerExtra={groupError ?', 'headerExtra={false ?', 'TDR-X01'],
  ['defeito-comandas-carrega-para-sempre', 'pages/operacao/OperacaoComandasPage.tsx', 'if (caixaQuery.isLoading && !caixaSemResposta)', 'if (caixaQuery.isLoading)', 'TCX-X01'],
  ['defeito-esc-fecha-a-pergunta', 'components/operacao/AgendaOperacionalPanel.tsx', ' && !event.defaultPrevented', '', 'TAG-X01'],
  ['defeito-erro-vira-nenhuma-conta', 'pages/operacao/OperacaoContasPendentesPage.tsx', 'contasQuery.isSuccess && contas.length === 0', 'contas.length === 0', 'TDV-S04'],
  ['portal-insiste-na-comanda-encerrada', 'lib/portal-comanda.ts', 'return error instanceof ApiError && error.status === 401;', 'return false && error instanceof ApiError;', 'POR-S06'],
  ['portal-ressuscita-comanda-encerrada', 'pages/PortalPdvPage.tsx', "queryClient.setQueryData(['portal-pdv-sessao', slug, pontoVendaId], null);", '', 'POR-S06'],
  ['portal-trava-na-mesma-comanda', 'pages/PortalPdvPage.tsx', "queryClient.removeQueries({ queryKey: ['portal-pdv-comanda'] });", '', 'POR-S08'],
  ['portal-desiste-sem-rede', 'lib/portal-comanda.ts', 'error.status === 401', 'error.status !== 200', 'POR-S09'],
  ['envio-perde-a-chave-sem-resposta', 'lib/chaves-de-envio.ts', 'status >= 400 && status < 500', 'status < 500', 'TPG-S13'],
  ['envio-rodada-nova-vira-repeticao', 'lib/chaves-de-envio.ts', 'envio.em >= telaAtualizadaEm', 'true', 'TPG-S13'],
  ['envio-itens-diferentes-mesma-chave', DETALHE, 'chaveDoEnvio(envio.pagarItens, JSON.stringify(input))', "chaveDoEnvio(envio.pagarItens, 'fixa')", 'TPG-S14'],
  ['envio-pendente-e-receber-mesma-chave', DETALHE, "chaveDoEnvio(envio.cobrar, deixarPendente ? 'pendente' : 'receber')", "chaveDoEnvio(envio.cobrar, 'fixa')", 'TPG-S15'],
  ['envio-contagem-em-branco-vira-zero', CAIXA, 'if (contagensFaltando.length > 0) {', 'if (false) {', 'TCX-S03'],
  ['etapa2-toque-duplo-paga', 'lib/segurar-toques.ts', "parte.style.pointerEvents = 'none';", "parte.style.pointerEvents = '';", 'TPG-S16'],
  ['etapa2-atualiza-sem-perguntar', 'components/PwaUpdateBanner.tsx', '      if (!ok) return;', '', 'TDR-S13'],
  ['etapa2-desativa-empresa-sem-confirmar', 'pages/AdminCervejariasPage.tsx', '    if (ok) {', '    if (ok || !ok) {', 'TAD-S01'],
  ['etapa3-mais-perde-uma-tela', 'components/NavIcons.tsx', 'demais: itens.slice(MAXIMO_NA_BARRA - 1)', 'demais: itens.slice(MAXIMO_NA_BARRA)', 'TEA-S08', 'mobile'],
  ['etapa3-mais-nao-fecha', 'components/BarraNavegacao.tsx', '                onClick={fecharMais}\n', '', 'TEA-S08', 'mobile'],
  ['etapa3-mais-nao-marca-a-tela', 'components/BarraNavegacao.tsx', 'classesDoItem(demais.some(estaAtivo))', 'classesDoItem(false)', 'TEA-S01', 'mobile'],
  ['etapa4-clique-fora-do-nome', 'pages/operacao/OperacaoComandasPage.tsx', 'className="comanda-card-abrir flex', 'className="flex', 'TCM-S11'],
  ['etapa4-some-mais-itens', DETALHE, '{aberta && podeOperarComanda && (', '{aberta && !temItens && podeOperarComanda && (', 'TPG-S02'],
  ['etapa4-cancelar-nao-sai-da-escolha', 'pages/operacao/OperacaoComandasPage.tsx', 'aria-label="Cancelar seleção" onClick={exitSelectMode}', 'aria-label="Cancelar seleção" onClick={() => setGroupError(\'\')}', 'TCM-S12'],
  ['etapa4-valor-sem-rotulo', 'components/PaymentFormModal.tsx', 'htmlFor={`${idDoCampo}-${i}`}', '', 'TCM-S12'],
  ['etapa4-senha-espremida', 'components/operacao/CozinhaPedidoCard.tsx', '<span className="shrink-0">Senha {pedido.numero}</span>', '<span className="truncate">Senha {pedido.numero}</span>', 'TCZ-S07'],
  ['etapa4-acoes-pequenas', 'components/operacao/CozinhaPedidoCard.tsx', 'className="pedido-acao-texto ml-auto text-danger"', 'className="ml-auto text-danger"', 'TCZ-S07'],
  ['etapa4-movimentos-empilhados', 'components/operacao/PainelCaixaOperacao.tsx', 'cash.movement.write\') && <div className="grid grid-cols-2 gap-2.5">', 'cash.movement.write\') && <div className="grid grid-cols-1 gap-2.5">', 'TCX-S09'],
  ['etapa4-fechar-estreito', 'components/operacao/PainelCaixaOperacao.tsx', 'className="touch-btn-soft w-full disabled:opacity-50"\n', 'className="touch-btn-soft disabled:opacity-50"\n', 'TCX-S09'],
  ['estoque-cancelar-nao-fecha', 'pages/operacao/OperacaoEstoquePage.tsx', 'className="touch-btn-orange" onClick={fecharDialogo} data-audit="operacao-estoque-ajuste-cancelar"', 'className="touch-btn-orange" data-audit="operacao-estoque-ajuste-cancelar"', 'TES-S05'],
  ['cozinha-cancela-comanda-paga', 'components/operacao/CozinhaPedidoCard.tsx', "const comandaJaPaga = pedido.cancelavelNaEstacao === false;", 'const comandaJaPaga = false;', 'TCZ-S09'],
  ['etapa4-estoque-empilhado', 'pages/operacao/OperacaoEstoquePage.tsx', '<div className="grid grid-cols-3 gap-2">', '<div className="grid grid-cols-1 gap-2">', 'TES-S04'],
  ['etapa4-saldo-depois-errado', 'pages/operacao/OperacaoEstoquePage.tsx', 'produtoSelecionado.quantidade + qtd', 'produtoSelecionado.quantidade', 'TES-S04'],
  ['etapa4-nome-cortado', 'pages/operacao/OperacaoCatalogoPage.tsx', '<p className={`font-semibold ${produto.ativo', '<p className={`truncate font-semibold ${produto.ativo', 'TCT-S07'],
  ['etapa4-acoes-do-catalogo-pequenas', 'pages/operacao/OperacaoCatalogoPage.tsx', "const CLASSE_ACAO = 'catalogo-acao';", "const CLASSE_ACAO = 'text-sm';", 'TCT-S07'],
  ['etapa4-cli-resumo-cortado', 'pages/operacao/OperacaoContasPendentesPage.tsx', "const CLASSE_VALOR_DO_RESUMO = 'contas-resumo-valor ';", "const CLASSE_VALOR_DO_RESUMO = 'truncate text-4xl ';", 'TDV-S05'],
  ['etapa4-cli-filtros-fora-da-tela', 'pages/operacao/OperacaoContasPendentesPage.tsx', '<div className="contas-filtros">', '<div className="flex overflow-x-auto" style={{ gap: 48 }}>', 'TDV-S05'],
  ['etapa4-cli-botao-do-turno-pequeno', 'pages/operacao/OperacaoContasPendentesPage.tsx', "const CLASSE_BOTAO_DO_TURNO = 'inline-flex min-h-11", "const CLASSE_BOTAO_DO_TURNO = 'inline-flex min-h-8", 'TDV-S05'],
  ['etapa4-cli-acoes-do-cliente-fora', 'pages/ClienteDetailPage.tsx', "const CLASSE_ACOES_DO_CLIENTE = 'cliente-acoes';", "const CLASSE_ACOES_DO_CLIENTE = 'flex gap-2 whitespace-nowrap';", 'TCL-S04'],
  ['etapa4-qdr-abas-pequenas', 'pages/operacao/OperacaoDashboardPage.tsx', "aria-selected={aba === 'produtos'}", "aria-selected={aba === 'produtos'} style={{ minHeight: 24, height: 24 }}", 'TQD-S05'],
  ['etapa4-qdr-novo-atendente-em-cima', 'pages/FuncionariosPage.tsx', "const CLASSE_NOVO_ATENDENTE = 'touch-btn-soft w-full';", "const CLASSE_NOVO_ATENDENTE = 'touch-btn-soft w-full fixed top-0 left-0';", 'TAJ-S07'],
  ['etapa4-ent-avisos-juntos', 'pages/LoginPage.tsx', "    setAviso('');\n", '', 'TEA-S09'],
  ['etapa4-ent-texto-sob-o-icone', 'pages/LoginPage.tsx', 'className="login-input com-icone w-full rounded-xl px-4 py-3.5 text-base outline-none', 'className="login-input w-full rounded-xl px-4 py-3.5 text-base outline-none', 'TEA-S09'],
  ['login-sem-confirmar-senha-nova', 'pages/ResetPasswordPage.tsx', "      saveLoginNotice('Senha redefinida! Faça login.', 'ok');\n", '', 'TEA-S11'],
  ['login-repete-a-confirmacao', 'pages/LoginPage.tsx', '  useEffect(clearLoginNotice, []);\n', '', 'TEA-S11'],
  ['etapa4-ent-tentar-estreito', 'components/ContextoOperacaoIndisponivel.tsx', "const CLASSE_ACAO_DO_AVISO = 'touch-btn-primary w-full';", "const CLASSE_ACAO_DO_AVISO = 'touch-btn-primary touch-btn-sm';", 'TEA-S10'],
  ['etapa4-por-carrinho-cobre-a-lista', 'pages/PortalPdvPage.tsx', "cartDockVisible ? ' portal-pdv-workspace--with-cart' : ''", "cartDockVisible ? '' : ''", 'POR-S10'],
  ['etapa4-por-carrinho-sem-rolagem', 'pages/PortalPdvPage.tsx', 'className="portal-pdv-cart-itens"', 'className="portal-pdv-cart-tudo"', 'POR-S10'],
  ['etapa4-por-chope-sem-preco', 'pages/PortalPdvPage.tsx', '{aPartirDe !== null && (', '{aPartirDe === null && (', 'POR-S10'],
  ['etapa4-por-sem-nome-da-casa', 'pages/PortalPdvPage.tsx', '<strong>{info.data.cervejaria.nome}</strong>', '<strong />', 'POR-S11'],
  ['etapa4-taj-lista-solta', 'pages/operacao/OperacaoConfiguracoesPage.tsx', 'className="ajustes-lista"', 'className="space-y-4"', 'TAJ-S08'],
  ['etapa4-taj-seta-parada', 'pages/operacao/OperacaoConfiguracoesPage.tsx', 'className="ajuste-seta"', 'className=""', 'TAJ-S08'],
  ['etapa4-taj-interruptor-sem-botao', 'components/ToggleAtivo.tsx', 'className="interruptor-botao"', 'className=""', 'TAJ-S08'],
  ['etapa4-taj-interruptor-sem-estado', 'components/ToggleAtivo.tsx', 'aria-pressed={ativo}', '', 'TAJ-S08'],
  ['etapa4-taj-aparelho-sem-marca', 'pages/AparenciaPage.tsx', "previewDevice === device ? 'segmented-control-btn-active'", "previewDevice === device ? 'segmented-control-btn-inactive'", 'TAJ-S09'],
  ['etapa4-taj-erro-calado', 'pages/AparenciaPage.tsx', '<div className="alert-error" role="alert">', '<div className="alert-error">', 'TAJ-S09'],
  ['etapa4-tag-lista-em-cima', 'components/operacao/AgendaOperacionalPanel.tsx', '<div className="agenda-cartao">', '<div className="agenda-cartao order-last">', 'TAG-S08'],
  ['etapa4-tag-sem-termino', 'components/operacao/AgendaOperacionalPanel.tsx', '`até ${item.horaFim}`', '\'\'', 'TAG-S08'],
  ['etapa4-tag-clique-renomeado', 'components/operacao/AgendaOperacionalPanel.tsx', ' data-audit={`', ' data-nome={`', 'TAG-S08'],
  ['etapa4-tag-criar-no-topo', 'components/operacao/AgendaOperacionalPanel.tsx', 'touch-btn-primary botao-flutuante', 'touch-btn-primary', 'TAG-S08'],
  ['etapa4-tag-data-americana', 'components/operacao/AgendaOperacionalPanel.tsx', 'Período: {dataBr(agenda.primeiraData)}', 'Período: {agenda.primeiraData.slice(0, 10)}', 'TAG-S09'],
  ['etapa4-tag-pausada-sem-cor', 'components/operacao/AgendaOperacionalPanel.tsx', "agenda.ativa ? 'text-success' : 'text-orange-dark'", "agenda.ativa ? 'text-success' : 'text-ink'", 'TAG-S09'],
  ['etapa4-tag-termino-sempre', 'components/operacao/AgendaOperacionalPanel.tsx', '{!draft.semFim && <label', '{<label', 'TAG-S09'],
  ['etapa4-trn-destaque-errado', 'pages/operacao/OperacaoTurnoResumoPage.tsx', 'turno-total">{formatCurrency(totalRecebido)}', 'turno-total">{formatCurrency(data.vendasTotal ?? 0)}', 'TQD-S06'],
  ['etapa4-trn-falta-vira-sobra', 'pages/operacao/OperacaoTurnoResumoPage.tsx', 'return valor < 0', 'return valor > 0', 'TQD-S06'],
  ['etapa4-trn-gaveta-sem-troco', 'pages/operacao/OperacaoTurnoResumoPage.tsx', "chave === 'dinheiro' ? caixa.gaveta.esperadoDinheiro", "chave === 'dinheiro' ? caixa.esperado.dinheiro", 'TQD-S06'],
  ['etapa4-trn-fiado-trocado', 'pages/operacao/OperacaoTurnoResumoPage.tsx', "pagamento.nesteTurno ? 'neste caixa' : 'depois do turno'", "pagamento.nesteTurno ? 'depois do turno' : 'neste caixa'", 'TQD-S06'],
  ['etapa4-trn-pagina-unica', 'pages/operacao/OperacaoTurnoResumoPage.tsx', 'paginacao.paginas > 1 &&', 'paginacao.paginas > 0 &&', 'TQD-S06'],
  ['etapa4-trn-conferencia-no-fim', 'pages/operacao/OperacaoTurnoResumoPage.tsx', '<div className="turno-coluna">\n          {conferenciaFisicaPendente', '<div className="turno-coluna" style={{ order: 1 }}>\n          {conferenciaFisicaPendente', 'TQD-S06'],
  ['etapa4-trn-toque-pequeno', 'pages/operacao/OperacaoTurnoResumoPage.tsx', 'className="turno-acao"\n', 'className="turno-acao" style={{ minHeight: 32 }}\n', 'TQD-S06'],
  ['etapa4-trn-tipo-em-codigo', 'components/operacao/ComandaEspelhoTurnoModal.tsx', 'TIPO_COMANDA[data.tipo] ?? data.tipo', 'data.tipo', 'TQD-S07'],
  ['etapa4-trn-pedido-em-codigo', 'components/operacao/ComandaEspelhoTurnoModal.tsx', '{situacaoPedido(pedido.status)}', '{pedido.status}', 'TQD-S07'],
  ['etapa4-trn-cancelado-nos-itens', 'components/operacao/ComandaEspelhoTurnoModal.tsx', 'const ativo = (item: ItemEspelho) => !item.canceladoEm;', 'const ativo = (item: ItemEspelho) => Boolean(item);', 'TQD-S04'],
  ['etapa4-topo-sem-a-data', 'components/operacao/PainelCaixaOperacao.tsx', 'turnoDeOutroDia ? `em', 'false ? `em', 'TCM-S13'],
  ['etapa4-topo-frase-repetida', 'components/operacao/PainelCaixaOperacao.tsx', ' && !painelCompactoAberto;', ';', 'TCM-S13'],
  ['etapa4-topo-botao-flutuando', 'pages/operacao/OperacaoComandasPage.tsx', 'to="/operacao/comandas/nova" className={`touch-btn-primary ${caixaAberto', 'to="/operacao/comandas/nova" className={`touch-btn-primary botao-flutuante ${caixaAberto', 'TCM-S13'],
  ['etapa4-topo-sem-o-evento', 'components/operacao/PainelCaixaOperacao.tsx', '{textoOcorrencia && <span', '{false && <span', 'DSH-S06'],
  ['etapa4-aju-itens-apagado', 'pages/operacao/OperacaoComandaDetailPage.tsx', 'touch-btn-primary comanda-acao-itens', 'touch-btn-soft comanda-acao-itens', 'TCM-S14'],
  ['etapa4-aju-sem-lista', 'components/ManualWikiPanel.tsx', "data-aberto={escolhido ? 'texto' : 'lista'}", 'data-aberto="texto"', 'TAJ-S10'],
  ['etapa4-aju-voltar-do-aparelho', 'components/ManualWikiPanel.tsx', 'replace: escolhido !== null', 'replace: true', 'TAJ-S10'],
  ['etapa4-aju-atalho-recarrega', 'components/ManualWikiPanel.tsx', "<Link to={href ?? ''}>{children}</Link>", '<a href={href}>{children}</a>', 'TAJ-S11'],
  ['etapa4-aju-foto-apagada', 'content/manual/comandas.md', 'screenshots/comanda.webp', 'screenshots/comanda-antiga.webp', 'TAJ-S11'],
  ['etapa4-cor-cancelar-cinza', 'pages/NovoClientePage.tsx', 'touch-btn-orange w-full', 'touch-btn-secondary w-full', 'TEA-S12'],
  ['etapa4-cor-link-azul', 'components/BackLink.tsx', 'touch-btn-secondary link-voltar', 'touch-btn-secondary', 'TEA-S12'],
  ['etapa4-cor-excluir-laranja', 'components/JanelaConfirmacao.tsx', 'touch-btn-danger', 'touch-btn-orange', 'TEA-S12'],
  ['etapa4-adm-rotulo-solto', 'pages/AdminCervejariasPage.tsx', 'htmlFor="empresa-dono"', 'htmlFor="empresa-dona"', 'TAD-S02'],
  ['etapa4-adm-inativa-calada', 'pages/AdminCervejariasPage.tsx', '{!c.ativo && <span className="admin-selo admin-selo-perigo">', '{false && <span className="admin-selo admin-selo-perigo">', 'TAD-S02'],
  ['etapa4-adm-interruptor-morto', 'pages/AdminConfiguracoesPage.tsx', 'enabled: !backup.enabled', 'enabled: backup.enabled', 'TAD-S02'],
  ['etapa4-adm-sem-tema-no-celular', 'pages/AdminConfiguracoesPage.tsx', 'admin-bloco md:hidden', 'admin-bloco hidden', 'TAD-S02'],
  ['etapa5-tv-janela-atras', 'pages/operacao/OperacaoCozinhaTvPage.tsx', 'document.documentElement.requestFullscreen', "document.querySelector('.qt-tv')?.requestFullscreen", 'TCZ-S08'],
  ['etapa5-tv-sair-sem-nome', 'pages/operacao/OperacaoCozinhaTvPage.tsx', 'aria-label="Modo operacional"', 'aria-label="Sair"', 'TCZ-S08'],
  ['etapa5-tv-viagem-so-icone', 'components/operacao/CozinhaPedidoCard.tsx', 'shrink-0" />Para viagem</p>', 'shrink-0" /></p>', 'TCZ-S08'],
  ['etapa5-tv-etapas-iguais', 'components/operacao/CozinhaPedidoCard.tsx', "'cozinha-tv-card ' + badge.tvClasse", "'cozinha-tv-card '", 'TCZ-S08'],
  ['etapa5-tv-lider-repetido', 'components/ranking/RankingStatsBar.tsx', 'formatLiters(stats.gapMl)', 'formatLiters(stats.leaderMl)', 'TTV-S02'],
  ['etapa5-tv-rodape-cortado', 'components/RankingTvView.tsx', 'max-lg:hidden">Quiver TAP:', 'max-sm:hidden">Quiver TAP:', 'TTV-S02'],
  ['etapa5-tv-sair-do-ranking', 'components/ranking/RankingToolbarActions.tsx', 'aria-label={exitLabel}', 'aria-label="Sair"', 'TTV-S02'],
];

const arg = (nome) => process.argv.find((item) => item.startsWith(`--${nome}`));
const filtro = arg('so=')?.slice(5);
const lista = QUEBRAS.filter(([nome]) => !filtro || nome.includes(filtro));

const invalidas = lista.filter(([, arquivo, de]) => readFileSync(`frontend/src/${arquivo}`, 'utf8').replace(/\r\n/g, '\n').split(de).length !== 2);
if (invalidas.length) {
  console.error('Trecho não encontrado (ou repetido):', invalidas.map(([nome]) => nome).join(', '));
  process.exit(2);
}
console.log(`${lista.length} quebras com trecho válido.`);
if (arg('conferir')) process.exit(0);

const resultados = [];
for (const [nome, arquivo, de, para, teste, projeto = 'desktop'] of lista) {
  const rodada = spawnSync(`npm run qa:release-e2e -- --project=${projeto} --grep "${teste}"`, {
    shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, QA_MUTACAO: JSON.stringify({ arquivo, de, para }) },
  });
  const saida = `${rodada.stdout}\n${rodada.stderr}`;
  const reprovou = /^\s*\d+ failed/m.test(saida);
  const passou = /^\s*\d+ passed/m.test(saida);
  const motivo = saida.match(/^\s*Error: .*$/m)?.[0].trim() ?? '';
  const situacao = reprovou ? 'PEGA' : passou ? 'ESCAPOU' : 'NÃO RODOU';
  resultados.push({ nome, teste, situacao });
  console.log(`${situacao.padEnd(10)} ${nome} (${teste}) ${motivo.slice(0, 140)}`);
}
const ruins = resultados.filter((item) => item.situacao !== 'PEGA');
console.log(`${resultados.length - ruins.length} de ${resultados.length} quebras pegas pelos testes.`);
process.exit(ruins.length ? 1 : 0);
