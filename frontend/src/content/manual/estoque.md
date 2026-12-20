# Estoque

A tela aparece quando o **Controle de estoque** está ligado em **Configurações → PDV**. Só entram os produtos com **Controlar estoque** marcado.

![Saldos do estoque](/manual/screenshots/estoque.webp)

Os esgotados vêm primeiro, depois os que estão acabando. O chope é contado em **litros**; o resto, em unidades.

## O que o app faz sozinho

- Cada venda diminui o saldo.
- Cancelar um item não entregue devolve o saldo.
- No combo e nos opcionais ligados ao estoque, a baixa é em cada item.
- Produto com saldo zero fica **Esgotado** em todas as telas, inclusive no portal do cliente.

## Repor: chegou mercadoria

1. Toque em **Repor** no produto.
2. Informe **só o que chegou**, não o total.
3. Confira o **Saldo depois** e confirme.

![Repor um produto](/manual/screenshots/estoque-repor.webp)

## Saída: foi embora sem venda

Toque em **Saída**, informe a quantidade e o motivo:

| Motivo | Exemplo |
| --- | --- |
| **Perda** | Quebrou, venceu, o chope espumou |
| **Cortesia** | Você deu de presente |
| **Consumo** | A equipe consumiu |

Não dá para tirar mais do que há em saldo.

## Ajustar: contei e não bate

1. Conte o que existe na prateleira.
2. Toque em **Ajustar** e informe **o total contado**. O app calcula a diferença.
3. Escreva o motivo na observação e confirme.

![Ajustar pelo total contado](/manual/screenshots/estoque-ajustar.webp)

> **Repor** soma ao que existe. **Ajustar** substitui pelo que você contou. Trocar um pelo outro é o erro mais comum.

## Aviso de estoque baixo

O dono toca em **Definir aviso de estoque baixo** e informa a quantidade. Quando o saldo chega nela, o produto passa a mostrar **Estoque baixo · restam N**. Para tirar o aviso, apague o número.

## Rotina sugerida

- **Antes de abrir:** reponha o que chegou.
- **Durante:** registre as perdas na hora.
- **Uma vez por semana:** conte tudo e ajuste. Se a diferença se repete no mesmo produto, procure venda sem registro ou perda não anotada.
