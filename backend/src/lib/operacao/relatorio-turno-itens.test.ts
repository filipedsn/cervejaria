import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { agregarRelatorioTurnoItens } from './relatorio-turno-itens.js';

describe('agregarRelatorioTurnoItens', () => {
  it('mantém o host em porProduto e lista a jantinha em porOpcional', () => {
    const resultado = agregarRelatorioTurnoItens(
      [
        {
          produtoId: 'churrasquinho',
          nome: 'Churrasquinho de boi',
          precoUnit: 18,
          quantidade: 2,
          produto: { categoria: 'Espetos' },
          opcionais: [
            {
              opcionalCatalogoId: 'jantinha',
              nome: 'Jantinha',
              precoAdicional: 5,
              quantidade: 1,
            },
          ],
        },
      ],
      36,
    );

    assert.equal(resultado.itensVendidos, 2);
    assert.equal(resultado.porProduto.length, 1);
    assert.equal(resultado.porProduto[0]?.produtoId, 'churrasquinho');
    assert.equal(resultado.porProduto[0]?.quantidade, 2);
    assert.equal(resultado.porProduto[0]?.receita, 36);

    const jantinha = resultado.porOpcional.find((item) => item.opcionalId === 'jantinha');
    assert.ok(jantinha);
    assert.equal(jantinha.nome, 'Jantinha');
    assert.equal(jantinha.quantidade, 2);
    assert.equal(jantinha.receita, 10);
    assert.equal(jantinha.percentual, 28);
  });

  it('ignora itens cancelados no host e nos opcionais', () => {
    const resultado = agregarRelatorioTurnoItens(
      [
        {
          produtoId: 'churrasquinho',
          nome: 'Churrasquinho',
          precoUnit: 18,
          quantidade: 1,
          canceladoEm: new Date(),
          produto: { categoria: 'Espetos' },
          opcionais: [
            { opcionalCatalogoId: 'jantinha', nome: 'Jantinha', precoAdicional: 5, quantidade: 1 },
          ],
        },
      ],
      0,
    );

    assert.equal(resultado.itensVendidos, 0);
    assert.equal(resultado.porProduto.length, 0);
    assert.equal(resultado.porOpcional.length, 0);
  });
});
