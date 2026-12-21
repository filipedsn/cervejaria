import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LETRAS_COM_ACENTO, LETRAS_SEM_ACENTO, nomeSemAcento, padraoBuscaNome } from './cliente-busca-nome.js';

describe('busca de cliente pelo nome sem acento', () => {
  it('trata "Fábio", "fabio" e "FÁBIO" como o mesmo nome', () => {
    assert.equal(nomeSemAcento('Fábio'), 'fabio');
    assert.equal(nomeSemAcento('FÁBIO'), 'fabio');
    assert.equal(nomeSemAcento('fabio'), 'fabio');
    assert.equal(nomeSemAcento('Márcio Conceição'), 'marcio conceicao');
  });

  it('o banco e o termo digitado tiram o acento do mesmo jeito', () => {
    assert.equal([...LETRAS_COM_ACENTO].length, [...LETRAS_SEM_ACENTO].length);
    [...LETRAS_COM_ACENTO].forEach((letra, i) => {
      assert.equal(nomeSemAcento(letra), [...LETRAS_SEM_ACENTO][i], `letra ${letra}`);
    });
  });

  it('monta o padrão do LIKE sem acento e com os curingas como texto', () => {
    assert.equal(padraoBuscaNome('  Fábio '), '%fabio%');
    assert.equal(padraoBuscaNome('50%_off\\'), '%50\\%\\_off\\\\%');
    assert.equal(padraoBuscaNome('   '), null);
  });
});
