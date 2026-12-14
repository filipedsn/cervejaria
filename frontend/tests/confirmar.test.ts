import assert from 'node:assert/strict';
import test from 'node:test';
import { avisar, confirmar, perguntaAberta } from '../src/lib/confirmar';

const pergunta = (titulo: string) => ({ titulo, acao: 'Sim', voltar: 'Voltar', tipo: 'perigo' as const });

test('confirmar: só responde sim quando a pessoa confirma, e fecha a janela', async () => {
  const recusada = confirmar(pergunta('Excluir?'));
  assert.equal(perguntaAberta()?.pergunta.titulo, 'Excluir?');
  perguntaAberta()!.responder(false);
  assert.equal(await recusada, false);
  assert.equal(perguntaAberta(), null);

  const aceita = confirmar(pergunta('Excluir?'));
  perguntaAberta()!.responder(true);
  assert.equal(await aceita, true);
});

test('confirmar: duas perguntas esperam a vez, e toque repetido não responde a próxima', async () => {
  const primeira = confirmar(pergunta('Primeira'));
  const segunda = avisar('Segunda');
  const aberta = perguntaAberta()!;
  aberta.responder(false);
  aberta.responder(true);
  assert.equal(await primeira, false);
  assert.equal(perguntaAberta()?.pergunta.titulo, 'Segunda');
  assert.equal(perguntaAberta()?.pergunta.voltar, undefined);
  perguntaAberta()!.responder(true);
  assert.equal(await segunda, true);
});
