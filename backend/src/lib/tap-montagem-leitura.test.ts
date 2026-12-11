import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { listarTapsDoEvento, type ListarTapsDoEventoDeps } from './tap-montagem.js';

type EventoSessao = NonNullable<Awaited<ReturnType<ListarTapsDoEventoDeps['findEventoSessao']>>>;

function fakeDeps(evento: Partial<EventoSessao> | null) {
  const calls: string[] = [];
  const deps = {
    findEventoSessao: async () => {
      calls.push('findEventoSessao');
      return evento as EventoSessao | null;
    },
    listTapsComChopeAtual: async () => {
      calls.push('listTapsComChopeAtual');
      return [];
    },
    listTapsMontagemPrevista: async () => {
      calls.push('listTapsMontagemPrevista');
      return [];
    },
  } as unknown as ListarTapsDoEventoDeps;
  return { deps, calls };
}

test('TAP-217: GET de taps de evento aberto só lê a montagem atual', async () => {
  const { deps, calls } = fakeDeps({ id: 'evento-1', trailerId: 'trailer-1', status: 'ABERTO' });
  const taps = await listarTapsDoEvento('evento-1', 'tenant-1', deps);
  assert.deepEqual(taps, []);
  assert.deepEqual(calls, ['findEventoSessao', 'listTapsComChopeAtual']);
});

test('TAP-217: GET de taps de evento fechado ou agendado devolve a montagem prevista', async () => {
  for (const status of ['FECHADO', 'AGENDADO']) {
    const { deps, calls } = fakeDeps({ id: 'evento-1', trailerId: 'trailer-1', status: status as EventoSessao['status'] });
    await listarTapsDoEvento('evento-1', 'tenant-1', deps);
    assert.deepEqual(calls, ['findEventoSessao', 'listTapsMontagemPrevista']);
  }
});

test('TAP-217: evento de outra empresa ou inexistente devolve null (404 na rota)', async () => {
  const { deps, calls } = fakeDeps(null);
  assert.equal(await listarTapsDoEvento('evento-x', 'tenant-1', deps), null);
  assert.deepEqual(calls, ['findEventoSessao']);
});

const here = fileURLToPath(new URL('.', import.meta.url));
const routeSource = readFileSync(resolve(here, '../routes/eventos.ts'), 'utf8');
const libSource = readFileSync(resolve(here, 'tap-montagem.ts'), 'utf8');

function bloco(source: string, inicio: string): string {
  const start = source.indexOf(inicio);
  assert.ok(start >= 0, `trecho não encontrado: ${inicio}`);
  const next = source.indexOf('\n  app.', start + inicio.length);
  return source.slice(start, next === -1 ? undefined : next);
}

test('TAP-217: a rota GET /:id/taps não chama nenhuma escrita', () => {
  const handler = bloco(routeSource, "app.get('/:id/taps'");
  assert.match(handler, /listarTapsDoEvento/);
  assert.doesNotMatch(handler, /ensureMontagemEvento|inicializarMontagem|ensureDefaultTaps|\.create|\.update|\.upsert|\.delete/);
});

test('TAP-217: a leitura de taps do evento não usa funções que gravam', () => {
  const start = libSource.indexOf('export async function listarTapsDoEvento');
  const end = libSource.indexOf('\nexport ', start + 1);
  const fn = libSource.slice(start, end);
  assert.doesNotMatch(fn, /ensureMontagemEvento|inicializarMontagem|ensureDefaultTaps|create|update|upsert|delete/i);
});
