import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomainError } from '../domain-error.js';
import { fraseItensPagos } from '../functional/frases-operacao.js';
import { mudancaTiraItensDaConta } from './cozinha.js';
import { assertCabeNoQueFalta, assertNaoMexeNoQueFoiPago, montarPagamentoParcial, type ItemPagavel } from './pagamento-parcial.js';
import { itensNaContaDaComanda, quantidadePagaDoItem, saldoDaComandaEmCentavos } from './venda.js';

/** TAP-232: quem sai antes paga só os itens que consumiu; a comanda segue aberta. */

const espetinho: ItemPagavel = { id: 'esp', nome: 'Espetinho de boi', precoUnit: 9.5, quantidade: 3, quantidadePaga: 0, naConta: true };
const batata: ItemPagavel = { id: 'bat', nome: 'Batata frita', precoUnit: '18.00', quantidade: 1, quantidadePaga: 0, naConta: true };
const refri: ItemPagavel = { id: 'ref', nome: 'Refrigerante', precoUnit: 6, quantidade: 2, quantidadePaga: 1, naConta: true };

function recusa(fn: () => unknown, status: number, trecho: RegExp) {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof DomainError);
    assert.equal(err.statusCode, status);
    assert.match(err.message, trecho);
    return true;
  });
}

test('soma o valor das unidades escolhidas, em centavos', () => {
  const { linhas, totalCentavos } = montarPagamentoParcial(
    [{ itemId: 'esp', quantidade: 1 }, { itemId: 'bat', quantidade: 1 }, { itemId: 'ref', quantidade: 1 }],
    [espetinho, batata, refri],
  );
  assert.equal(totalCentavos, 950 + 1800 + 600);
  assert.deepEqual(linhas.map((l) => [l.nome, l.quantidade, l.valorCentavos]), [
    ['Espetinho de boi', 1, 950],
    ['Batata frita', 1, 1800],
    ['Refrigerante', 1, 600],
  ]);
});

test('recusa seleção vazia, item repetido e quantidade inválida (400)', () => {
  recusa(() => montarPagamentoParcial([], [espetinho]), 400, /ao menos um item/);
  recusa(() => montarPagamentoParcial([{ itemId: 'esp', quantidade: 1 }, { itemId: 'esp', quantidade: 1 }], [espetinho]), 400, /duas vezes/);
  recusa(() => montarPagamentoParcial([{ itemId: 'esp', quantidade: 0 }], [espetinho]), 400, /Quantidade inválida/);
});

test('recusa item fora da comanda, fora da conta, já pago ou além do que falta (409)', () => {
  recusa(() => montarPagamentoParcial([{ itemId: 'x', quantidade: 1 }], [espetinho]), 409, /não está mais na comanda/);
  recusa(() => montarPagamentoParcial([{ itemId: 'esp', quantidade: 1 }], [{ ...espetinho, naConta: false }]), 409, /ainda não entrou na conta/);
  recusa(() => montarPagamentoParcial([{ itemId: 'esp', quantidade: 1 }], [{ ...espetinho, quantidadePaga: 3 }]), 409, /já foi pago/);
  recusa(() => montarPagamentoParcial([{ itemId: 'ref', quantidade: 2 }], [refri]), 409, /Só falta pagar 1 de Refrigerante/);
});

test('item sem valor não gera pagamento', () => {
  recusa(() => montarPagamentoParcial([{ itemId: 'b', quantidade: 1 }], [{ ...batata, id: 'b', precoUnit: 0 }]), 400, /não têm valor/);
});

test('o pagamento parcial não passa do que falta na comanda', () => {
  assert.doesNotThrow(() => assertCabeNoQueFalta(2800, 2800));
  recusa(() => assertCabeNoQueFalta(2801, 2800), 409, /Esses itens \(R\$ 28,01\) passam do que falta pagar na comanda \(R\$ 28,00\)\. Feche a comanda\./);
});

test('o que já foi pago não sai da comanda; o resto pode sair', () => {
  assert.doesNotThrow(() => assertNaoMexeNoQueFoiPago({ nome: 'Espetinho', quantidadeAtual: 3, quantidadePaga: 0, quantidadeQueSai: 3 }));
  assert.doesNotThrow(() => assertNaoMexeNoQueFoiPago({ nome: 'Espetinho', quantidadeAtual: 3, quantidadePaga: 1, quantidadeQueSai: 2 }));
  recusa(() => assertNaoMexeNoQueFoiPago({ nome: 'Espetinho', quantidadeAtual: 3, quantidadePaga: 1, quantidadeQueSai: 3 }), 409, /Já foram pagas 1 unidade\(s\) de Espetinho/);
  recusa(() => assertNaoMexeNoQueFoiPago({ nome: 'Batata', quantidadeAtual: 1, quantidadePaga: 1, quantidadeQueSai: 1 }), 409, /Batata já foi pago/);
});

test('quantidade paga e o que falta da comanda', () => {
  assert.equal(quantidadePagaDoItem({ pagamentosParciais: [{ quantidade: 1 }, { quantidade: 2 }] }), 3);
  assert.equal(quantidadePagaDoItem({}), 0);
  assert.equal(saldoDaComandaEmCentavos(5000, 2800), 2200);
  assert.equal(saldoDaComandaEmCentavos(2000, 2800), 0);
});

test('só entra na conta (e pode ser pago) o item entregue ou cobrado ao lançar', () => {
  const itens = (status: string) => [
    { id: `${status}-boi`, precoUnit: 10, quantidade: 1, exigePreparo: true, estacaoPreparo: 'COZINHA' as const },
  ];
  const cancelado = { ...itens('ENTREGUE')[0]!, id: 'cancelado', canceladoEm: new Date() };
  const naConta = itensNaContaDaComanda({
    status: 'ABERTA',
    cobrancaAoLancar: false,
    itensSemPedido: [],
    pedidos: [
      { status: 'ENTREGUE', itens: itens('ENTREGUE') },
      { status: 'EM_PREPARO', itens: itens('EM_PREPARO') },
      { status: 'ENTREGUE', itens: [cancelado] },
    ],
  }).map((item) => item.id);
  assert.deepEqual(naConta, ['ENTREGUE-boi']);
});

test('cozinha e bar não tiram da conta pedido com item pago', () => {
  assert.equal(mudancaTiraItensDaConta('RECEBIDO', 'CANCELAMENTO_PENDENTE'), true);
  assert.equal(mudancaTiraItensDaConta('ENTREGUE', 'PRONTO'), true);
  assert.equal(mudancaTiraItensDaConta('PRONTO', 'ENTREGUE'), false);
  assert.equal(mudancaTiraItensDaConta('RECEBIDO', 'EM_PREPARO'), false);
});

test('frase da trilha: itens, valor e o que falta, só com o número da comanda', () => {
  assert.equal(
    fraseItensPagos({ comandaNumero: 12, linhas: [{ nome: 'Batata frita', quantidade: 1 }, { nome: 'Espetinho de boi', quantidade: 2 }], valor: 37, falta: 40.5 }),
    'Pagos 1x Batata frita, 2x Espetinho de boi da comanda nº 12 · R$ 37,00 · falta R$ 40,50',
  );
});
