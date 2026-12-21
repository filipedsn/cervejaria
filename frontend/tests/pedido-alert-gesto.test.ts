import assert from 'node:assert/strict';
import test from 'node:test';

/** Áudio com a regra do iPhone: `resume` só vale dentro de um gesto. */
class AudioFalso {
  static emGesto = false;
  static atual: AudioFalso | null = null;
  state = 'suspended';
  constructor() { AudioFalso.atual = this; }
  resume() {
    if (AudioFalso.emGesto) this.state = 'running';
    return AudioFalso.emGesto ? Promise.resolve() : new Promise<void>(() => {});
  }
}

const documento = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const janela = Object.assign(new EventTarget(), { AudioContext: AudioFalso });
Object.assign(globalThis, { window: janela, document: documento });

const { manterAudioLiberado, isPedidoAlertAudioLocked } = await import('../src/lib/pedido-alert.ts');

function gesto(tipo: string, vale: boolean) {
  AudioFalso.emGesto = vale;
  documento.dispatchEvent(new Event(tipo));
  AudioFalso.emGesto = false;
}

test('o som é liberado ao soltar o dedo; encostar não vale como gesto', () => {
  const parar = manterAudioLiberado();
  gesto('pointerdown', false);
  assert.equal(isPedidoAlertAudioLocked(), true);
  gesto('pointerup', true);
  assert.equal(isPedidoAlertAudioLocked(), false);
  parar();
});

test('áudio interrompido pelo iPhone (ligação, tela bloqueada) volta no toque seguinte', () => {
  const parar = manterAudioLiberado();
  AudioFalso.atual!.state = 'interrupted';
  gesto('touchend', true);
  assert.equal(isPedidoAlertAudioLocked(), false);
  parar();
});

test('depois de sair da tela os toques não mexem mais no áudio', () => {
  manterAudioLiberado()();
  AudioFalso.atual!.state = 'suspended';
  gesto('click', true);
  assert.equal(isPedidoAlertAudioLocked(), true);
});
