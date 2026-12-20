import assert from 'node:assert/strict';
import test from 'node:test';
import { diaDoTurno, mediaPorDiaDaSemana, semPontasVazias } from '../src/lib/quadro.ts';

const turno = (ano: number, mes: number, dia: number, hora: number, receitaTotal: number) =>
  ({ abertoEm: new Date(ano, mes - 1, dia, hora).toISOString(), receitaTotal });

test('média por dia da semana: de segunda a domingo, só os dias com turno', () => {
  const dias = mediaPorDiaDaSemana([
    turno(2026, 12, 20, 18, 100), turno(2026, 12, 16, 18, 300), turno(2026, 12, 9, 18, 100), turno(2026, 12, 15, 18, 50),
  ]);
  assert.deepEqual(dias, [
    { dia: 'Ter', media: 50, turnos: 1 }, { dia: 'Qua', media: 200, turnos: 2 }, { dia: 'Dom', media: 100, turnos: 1 },
  ]);
});

test('turno aberto às 23h conta no dia em que abriu; turno só de dívida não entra', () => {
  assert.deepEqual(mediaPorDiaDaSemana([turno(2026, 12, 18, 23, 80), turno(2026, 12, 18, 10, 0)]), [{ dia: 'Sex', media: 80, turnos: 1 }]);
  assert.equal(diaDoTurno(new Date(2026, 11, 18, 23).toISOString()), 'Sex, 18 dez');
  assert.deepEqual(mediaPorDiaDaSemana([]), []);
});

test('pontas vazias saem, o vazio do meio fica', () => {
  const linha = (receita: number, comandas = 0) => ({ receita, comandas });
  assert.deepEqual(semPontasVazias([linha(0), linha(5), linha(0), linha(0, 1), linha(0)]), [linha(5), linha(0), linha(0, 1)]);
  assert.equal(semPontasVazias([linha(0), linha(0)]).length, 2);
});
