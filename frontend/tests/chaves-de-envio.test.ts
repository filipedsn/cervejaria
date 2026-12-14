import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

import { ApiError } from '../src/lib/api.ts';
import { chaveDoEnvio, concluirEnvio, envioFicouEmDuvida, recomecarEnvios } from '../src/lib/chaves-de-envio.ts';

const OPERACAO = 'comanda:c1:lancar';
const semRede = () => new ApiError('Não foi possível falar com o servidor. Tente de novo.', 0);

beforeEach(() => {
  const dados = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (nome: string) => dados.get(nome) ?? null,
    setItem: (nome: string, valor: string) => void dados.set(nome, valor),
    removeItem: (nome: string) => void dados.delete(nome),
  } });
});

test('resposta perdida ou erro 5xx mantém a chave; recusa 4xx libera outra', () => {
  for (const erro of [semRede(), new ApiError('fora do ar', 503), new Error('falha sem status')]) {
    const chave = chaveDoEnvio(OPERACAO, 'a');
    assert.equal(envioFicouEmDuvida(OPERACAO, 'a', erro), true);
    assert.equal(chaveDoEnvio(OPERACAO, 'a'), chave);
  }
  const antes = chaveDoEnvio(OPERACAO, 'a');
  assert.equal(envioFicouEmDuvida(OPERACAO, 'a', new ApiError('sem estoque', 409)), false);
  assert.notEqual(chaveDoEnvio(OPERACAO, 'a'), antes);
});

test('conteúdo ou operação diferente nunca reaproveita a chave, e voltar ao primeiro conteúdo reaproveita', () => {
  const a = chaveDoEnvio(OPERACAO, 'a');
  envioFicouEmDuvida(OPERACAO, 'a', semRede());
  assert.notEqual(chaveDoEnvio(OPERACAO, 'b'), a);
  assert.notEqual(chaveDoEnvio('comanda:c2:lancar', 'a'), a);
  assert.equal(chaveDoEnvio(OPERACAO, 'a'), a);
});

test('envio concluído libera uma rodada igual', () => {
  const a = chaveDoEnvio(OPERACAO, 'a');
  concluirEnvio(OPERACAO, 'a');
  assert.notEqual(chaveDoEnvio(OPERACAO, 'a'), a);
});

test('recomeçar só esquece a dúvida quando a tela se atualizou depois dela', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  const a = chaveDoEnvio(OPERACAO, 'a');
  t.mock.timers.setTime(5_000);
  envioFicouEmDuvida(OPERACAO, 'a', semRede());
  recomecarEnvios(OPERACAO, 4_000);
  assert.equal(chaveDoEnvio(OPERACAO, 'a'), a, 'a tela ainda mostra dados de antes da falha');
  recomecarEnvios(OPERACAO, 6_000);
  assert.notEqual(chaveDoEnvio(OPERACAO, 'a'), a);
});
