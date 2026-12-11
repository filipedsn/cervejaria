import assert from 'node:assert/strict';
import test from 'node:test';
import { OPERACAO_NO_ACCESS_PATH, contextoIndisponivelTitulo, getOperacaoEntryPath, getTenantCashEntryPath, getTenantEntryDecision } from '../src/lib/tenant-entry';

const grants = (...permissions: string[]) => (permission: string) => permissions.includes(permission);
const all = () => true;
const enabled = { kitchenEnabled: true, inventoryEnabled: true };

test('CAIXA with an active point of sale resumes in Comandas for whoever reads commands', () => {
  assert.equal(getTenantCashEntryPath('CAIXA', 1, { can: all, ...enabled }), '/operacao/comandas');
  assert.equal(getTenantCashEntryPath('CAIXA', 1, { can: grants('command.read'), ...enabled }), '/operacao/comandas');
});

test('CAIXA without an active point of sale resumes in cash setup', () => {
  assert.equal(getTenantCashEntryPath('CAIXA', 0, { can: all, ...enabled }), '/operacao/caixa');
});

test('EVENTO and unset modes do not force the cash entry flow', () => {
  assert.equal(getTenantCashEntryPath('EVENTO', 1, { can: all, ...enabled }), null);
  assert.equal(getTenantCashEntryPath(null, 0, { can: all, ...enabled }), null);
});

test('kitchen staff enters the kitchen queue when the PDV has a kitchen', () => {
  const can = grants('kitchen.read', 'kitchen.operate');
  assert.equal(getOperacaoEntryPath({ can, ...enabled }), '/operacao/cozinha');
  assert.equal(getOperacaoEntryPath({ can, kitchenEnabled: false, inventoryEnabled: true }), OPERACAO_NO_ACCESS_PATH);
});

test('cash staff without command access enters the cash screen', () => {
  assert.equal(getOperacaoEntryPath({ can: grants('cash.open'), ...enabled }), '/operacao/caixa');
  assert.equal(getOperacaoEntryPath({ can: grants('cash.values.read'), ...enabled }), '/operacao/caixa');
});

test('inventory staff enters stock only when stock control is enabled', () => {
  const can = grants('inventory.read');
  assert.equal(getOperacaoEntryPath({ can, ...enabled }), '/operacao/estoque');
  assert.equal(getOperacaoEntryPath({ can, kitchenEnabled: true, inventoryEnabled: false }), OPERACAO_NO_ACCESS_PATH);
});

test('users without any operational permission land on the no-access screen', () => {
  assert.equal(getOperacaoEntryPath({ can: grants(), ...enabled }), OPERACAO_NO_ACCESS_PATH);
  assert.equal(getOperacaoEntryPath({ can: grants('clients.manage'), ...enabled }), OPERACAO_NO_ACCESS_PATH);
});

test('priority follows the daily flow: commands, kitchen, cash, stock', () => {
  assert.equal(getOperacaoEntryPath({ can: grants('inventory.read', 'cash.open', 'kitchen.read'), ...enabled }), '/operacao/cozinha');
  assert.equal(getOperacaoEntryPath({ can: grants('inventory.read', 'cash.open'), ...enabled }), '/operacao/caixa');
});

test('bar staff enters the bar queue only when the bar is enabled', () => {
  const can = grants('bar.read', 'bar.operate');
  assert.equal(getOperacaoEntryPath({ can, ...enabled, barEnabled: true }), '/operacao/bar');
  assert.equal(getOperacaoEntryPath({ can, ...enabled, barEnabled: false }), OPERACAO_NO_ACCESS_PATH);
  assert.equal(getOperacaoEntryPath({ can, ...enabled }), OPERACAO_NO_ACCESS_PATH);
  // kitchen permission does not grant the bar queue and vice versa
  assert.equal(getOperacaoEntryPath({ can: grants('kitchen.read'), kitchenEnabled: false, barEnabled: true, inventoryEnabled: false }), OPERACAO_NO_ACCESS_PATH);
});

test('TAP-217: contexto com erro mostra a tela de erro e nunca aponta para o modelo antigo', () => {
  const decision = getTenantEntryDecision({ contextoIndisponivel: true, cashEntryPath: null, needsTrailerSelection: false, eventoStatus: null });
  assert.deepEqual(decision, { kind: 'contexto-indisponivel' });
  // Mesmo com um eventoAtivo velho (ABERTO) ou seleção de trailer pendente, o erro vence.
  for (const eventoStatus of ['ABERTO', 'FECHADO', null, undefined]) {
    for (const needsTrailerSelection of [true, false]) {
      const d = getTenantEntryDecision({ contextoIndisponivel: true, cashEntryPath: null, needsTrailerSelection, eventoStatus });
      assert.equal(d.kind, 'contexto-indisponivel');
    }
  }
});

test('TAP-217: com contexto carregado a entrada segue o modo da empresa', () => {
  assert.deepEqual(
    getTenantEntryDecision({ contextoIndisponivel: false, cashEntryPath: '/operacao/comandas', needsTrailerSelection: true, eventoStatus: 'ABERTO' }),
    { kind: 'redirect', to: '/operacao/comandas' },
  );
  assert.deepEqual(getTenantEntryDecision({ contextoIndisponivel: false, cashEntryPath: null, needsTrailerSelection: true }), { kind: 'redirect', to: '/trailer' });
  assert.deepEqual(getTenantEntryDecision({ contextoIndisponivel: false, cashEntryPath: null, needsTrailerSelection: false, eventoStatus: 'ABERTO' }), { kind: 'redirect', to: '/comandas' });
  assert.deepEqual(getTenantEntryDecision({ contextoIndisponivel: false, cashEntryPath: null, needsTrailerSelection: false }), { kind: 'redirect', to: '/eventos' });
});

test('TAP-217: título da tela de erro distingue aparelho sem rede de erro da API', () => {
  assert.equal(contextoIndisponivelTitulo(false), 'Sem conexão com o sistema');
  assert.equal(contextoIndisponivelTitulo(true), 'Não foi possível carregar a operação');
});
