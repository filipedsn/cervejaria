import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { environmentManager, QueryClient, QueryObserver } from '@tanstack/react-query';

import { ApiError } from '../src/lib/api.ts';
import { acompanhamentoComanda, isComandaEncerrada, isSessaoPortalRecusada } from '../src/lib/portal-comanda.ts';

const encerrada = () => new ApiError('Comanda encerrada. Identifique-se novamente.', 401);

/** Roda a política real da tela no React Query real, com relógio simulado. */
async function acompanhar(t: TestContext, responder: () => Promise<unknown>) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  environmentManager.setIsServer(() => false); // no Node ele desligaria o intervalo
  // Mesmos padrões de query-client.ts: a política precisa vencer o `retry: 2` global.
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, retry: 2 } } });
  let consultas = 0;
  const observer = new QueryObserver(client, {
    ...acompanhamentoComanda,
    queryKey: ['comanda'],
    queryFn: () => { consultas++; return responder(); },
  });
  const cancelar = observer.subscribe(() => undefined);
  t.after(() => { cancelar(); client.clear(); environmentManager.setIsServer(() => true); });
  const avancar = async (segundos: number) => {
    for (let i = 0; i < segundos; i++) {
      t.mock.timers.tick(1000);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  await avancar(1);
  return { avancar, observer, consultas: () => consultas };
}

test('401 para o intervalo na primeira recusa, sem repetir', async (t) => {
  let responder = () => Promise.resolve<unknown>({ id: 'c1' });
  const tela = await acompanhar(t, () => responder());
  await tela.avancar(10);
  const antes = tela.consultas();
  assert.ok(antes >= 3, 'com a comanda aberta a consulta segue a cada 5 s');

  responder = () => Promise.reject(encerrada());
  await tela.avancar(150);
  assert.equal(tela.consultas() - antes, 1);
  assert.equal(isSessaoPortalRecusada(tela.observer.getCurrentResult().error), true);
});

for (const [nome, erro] of [
  ['falha de rede', () => new ApiError('Não foi possível falar com o servidor. Tente de novo.', 0)],
  ['erro 5xx', () => new ApiError('Servidor temporariamente indisponível.', 503)],
] as const) {
  test(`${nome} continua tentando e se recupera`, async (t) => {
    let responder = () => Promise.resolve<unknown>({ id: 'c1' });
    const tela = await acompanhar(t, () => responder());
    const antes = tela.consultas();
    responder = () => Promise.reject(erro());
    await tela.avancar(60);
    assert.ok(tela.consultas() - antes > 10, 'não desiste depois da primeira rodada de 3 tentativas');

    responder = () => Promise.resolve({ id: 'c1', total: 36 });
    await tela.avancar(10);
    assert.deepEqual(tela.observer.getCurrentResult().data, { id: 'c1', total: 36 });
    assert.equal(tela.observer.getCurrentResult().error, null);
  });
}

test('só o 401 conta como recusa, e só o texto da API diz que a comanda foi encerrada', () => {
  assert.equal(isSessaoPortalRecusada(encerrada()), true);
  for (const status of [0, 403, 404, 429, 500, 503]) assert.equal(isSessaoPortalRecusada(new ApiError('x', status)), false);
  assert.equal(isSessaoPortalRecusada(new Error('x')), false);
  assert.equal(isComandaEncerrada(encerrada()), true);
  assert.equal(isComandaEncerrada(new ApiError('Sessão expirada. Identifique-se novamente.', 401)), false);
});
