import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mensagemConfirmacaoEstoque,
  modoEmpresa,
  CAIXA_CAPACIDADES_INVALIDATION_KEYS,
} from '../src/lib/operacao-capacidades.ts';
import { getCervejariaNavItems, getComplementaryNavItems, getOperacaoNavItems, getOperationalModeNavItems, NAV_ITEMS_OPERACAO } from '../src/components/NavIcons.tsx';

test('TAP-42: identifica os três modos da empresa como informação', () => {
  assert.equal(modoEmpresa(true, false), 'Cervejaria');
  assert.equal(modoEmpresa(false, true), 'Operacao');
  assert.equal(modoEmpresa(true, true), 'Híbrida');
});

test('TAP-42: confirma desligamento preservando saldo e histórico', () => {
  const mensagem = mensagemConfirmacaoEstoque(false);
  assert.match(mensagem, /novas vendas não movimentarão o estoque/i);
  assert.match(mensagem, /saldos e históricos existentes serão preservados/i);
});

test('TAP-42: confirma reativação orientando revisão sem reconstrução implícita', () => {
  const mensagem = mensagemConfirmacaoEstoque(true);
  assert.match(mensagem, /não foram refletidas no saldo/i);
  assert.match(mensagem, /revise as quantidades/i);
});

test('TAP-42: invalida contexto, cozinha, bar e estoque após salvar', () => {
  assert.deepEqual(CAIXA_CAPACIDADES_INVALIDATION_KEYS, [
    ['operacao-contexto'],
    ['operacao-cozinha'],
    ['operacao-bar'],
    ['operacao-estoque'],
  ]);
});

test('TAP-50: mostra abas complementares quando capabilities estao ativas', () => {
  assert.deepEqual(getComplementaryNavItems({ controlaEstoque: true, temCozinha: true, isDono: true }).map((item) => item.path), [
    '/operacao/cozinha',
    '/operacao/estoque',
  ]);
  assert.deepEqual(getComplementaryNavItems({ controlaEstoque: false, temCozinha: false, isDono: true }), []);
});

test('TAP-216: atendente sem a lista de permissões não vê abas protegidas', () => {
  const recursos = { controlaEstoque: true, temCozinha: true, isDono: false };
  assert.deepEqual(getComplementaryNavItems(recursos), []);
  assert.deepEqual(getComplementaryNavItems({ ...recursos, permissoesOperacao: [] }), []);
  assert.deepEqual(getComplementaryNavItems({ ...recursos, permissoesOperacao: ['kitchen.read'] }).map((item) => item.path), ['/operacao/cozinha']);
  assert.equal(getOperationalModeNavItems({ operationMode: 'CAIXA', cashRegisterEnabled: true }).some((item) => item.path === '/operacao/comandas'), false);
  assert.equal(getOperationalModeNavItems({ operationMode: 'CAIXA', cashRegisterEnabled: true, permissoesOperacao: ['command.read'] }).some((item) => item.path === '/operacao/comandas'), true);
});

test('navigation exposes Comandas and the traditional product catalog by operating mode', () => {
  assert.equal(NAV_ITEMS_OPERACAO[0].shortLabel, 'Comandas');
  assert.deepEqual(getOperationalModeNavItems({ operationMode: 'CAIXA', cashRegisterEnabled: false, isDono: true }).map((item) => item.path), ['/operacao/comandas', '/operacao/catalogo']);
  assert.deepEqual(getOperationalModeNavItems({ operationMode: 'EVENTO', cashRegisterEnabled: true, isDono: true }).map((item) => item.path), ['/operacao/catalogo']);
});

test('TAP-219: brewery navigation no longer links the event-model screens', () => {
  for (const operationMode of ['CAIXA', 'EVENTO', null] as const) {
    const paths = getCervejariaNavItems({ isDono: true, operationMode }).map((item) => item.path);
    assert.deepEqual(paths, ['/clientes', '/configuracoes'], String(operationMode));
  }
  assert.deepEqual(getOperationalModeNavItems({ operationMode: 'CAIXA', cashRegisterEnabled: true, isDono: true }).map((item) => item.path), ['/operacao/comandas', '/operacao/catalogo']);
});

test('TAP-219: operation navigation always opens the canonical comandas screen', () => {
  const capabilities = { temCozinha: true, controlaEstoque: true, isDono: true };
  assert.equal(getOperacaoNavItems({ ...capabilities, operationMode: 'EVENTO' })[0].path, '/operacao/comandas');
  assert.equal(getOperacaoNavItems({ ...capabilities, operationMode: 'CAIXA' })[0].path, '/operacao/comandas');
});

test('TAP-182: Agenda some da nav quando temAgenda é false', () => {
  const base = { temCozinha: false, controlaEstoque: false, isDono: true, temAgenda: true };
  assert.equal(getOperacaoNavItems(base).some((item) => item.path === '/operacao/agenda'), true);
  assert.equal(getOperacaoNavItems({ ...base, temAgenda: false }).some((item) => item.path === '/operacao/agenda'), false);
});

test('TAP-234: Comandas e Clientes só aparecem no menu da operação para quem tem a permissão', () => {
  const paths = (permissoesOperacao?: string[], isDono = false) =>
    getOperacaoNavItems({ temCozinha: true, controlaEstoque: true, isDono, permissoesOperacao }).map((item) => item.path);
  assert.deepEqual(paths(), []);
  assert.deepEqual(paths([]), []);
  assert.deepEqual(paths(['command.read']), ['/operacao/comandas']);
  assert.deepEqual(paths(['clients.manage']), ['/clientes']);
  assert.deepEqual(paths(['kitchen.read']), ['/operacao/cozinha']);
  assert.deepEqual(paths(undefined, true).slice(0, 2), ['/operacao/comandas', '/clientes']);
});

test('TAP-234: quem só opera o caixa tem aba Caixa para voltar; quem vê Comandas não', () => {
  const paths = (permissoesOperacao: string[], isDono = false) =>
    getOperacaoNavItems({ temCozinha: false, controlaEstoque: false, isDono, permissoesOperacao }).map((item) => item.path);
  assert.deepEqual(paths(['cash.open', 'clients.manage']), ['/operacao/caixa', '/clientes']);
  assert.deepEqual(paths(['cash.values.read']), ['/operacao/caixa']);
  assert.deepEqual(paths(['cash.open', 'command.read']), ['/operacao/comandas']);
  assert.equal(paths([], true).includes('/operacao/caixa'), false);
});
