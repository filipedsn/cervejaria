import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campoComTextoFocado,
  contarTrabalhosEmAndamento,
  haAtualizacaoPendente,
  lerEstadoDaTela,
  marcarAtualizacaoPendente,
  ouvirAtualizacaoPendente,
  podeRecarregarAgora,
  registrarTrabalhoEmAndamento,
  SELETOR_MODAL_ABERTO,
} from '../src/lib/pwa-reload.ts';

const livre = { trabalhosEmAndamento: 0, modalAberto: false, campoEmEdicao: false };

test('tela livre: pode recarregar para a versão nova', () => {
  assert.equal(podeRecarregarAgora(livre), true);
});

test('carrinho, pagamento ou modal de edição abertos: não recarrega', () => {
  assert.equal(podeRecarregarAgora({ ...livre, trabalhosEmAndamento: 1 }), false);
  assert.equal(podeRecarregarAgora({ ...livre, modalAberto: true }), false);
  assert.equal(podeRecarregarAgora({ ...livre, campoEmEdicao: true }), false);
});

test('campo com texto digitado segura; busca vazia com foco automático e botões não', () => {
  assert.equal(campoComTextoFocado(null), false);
  assert.equal(campoComTextoFocado({ tagName: 'INPUT', type: 'search', value: '' }), false);
  assert.equal(campoComTextoFocado({ tagName: 'INPUT', type: 'text', value: 'Mesa 4' }), true);
  assert.equal(campoComTextoFocado({ tagName: 'INPUT', value: '12,50' }), true);
  assert.equal(campoComTextoFocado({ tagName: 'INPUT', type: 'checkbox', value: 'on' }), false);
  assert.equal(campoComTextoFocado({ tagName: 'BUTTON', value: 'x' }), false);
  assert.equal(campoComTextoFocado({ tagName: 'TEXTAREA', value: 'sem cebola' }), true);
  assert.equal(campoComTextoFocado({ tagName: 'DIV', isContentEditable: true }), true);
});

test('lê modal aberto pelo seletor de diálogo modal', () => {
  const comModal = { querySelector: (s: string) => (s === SELETOR_MODAL_ABERTO ? {} : null), activeElement: null };
  const semModal = { querySelector: () => null, activeElement: { tagName: 'BODY' } };
  assert.deepEqual(lerEstadoDaTela(comModal, 0), { trabalhosEmAndamento: 0, modalAberto: true, campoEmEdicao: false });
  assert.deepEqual(lerEstadoDaTela(semModal, 2), { trabalhosEmAndamento: 2, modalAberto: false, campoEmEdicao: false });
});

test('registro de trabalho em andamento: marca e desmarca uma vez só', () => {
  const antes = contarTrabalhosEmAndamento();
  const liberarA = registrarTrabalhoEmAndamento();
  const liberarB = registrarTrabalhoEmAndamento();
  assert.equal(contarTrabalhosEmAndamento(), antes + 2);
  liberarA();
  liberarA();
  assert.equal(contarTrabalhosEmAndamento(), antes + 1);
  liberarB();
  assert.equal(contarTrabalhosEmAndamento(), antes);
});

test('atualização pendente avisa os ouvintes uma vez', () => {
  let avisos = 0;
  const parar = ouvirAtualizacaoPendente(() => { avisos += 1; });
  assert.equal(haAtualizacaoPendente(), false);
  marcarAtualizacaoPendente();
  marcarAtualizacaoPendente();
  assert.equal(haAtualizacaoPendente(), true);
  assert.equal(avisos, 1);
  parar();
});
