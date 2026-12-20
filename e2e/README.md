# Testes de tela (e2e)

Todos rodam contra um servidor e um banco **descartáveis**, criados e apagados pelo próprio comando.
Nenhum usa o banco do DEV nem contas fixas.

| Comando | O que faz |
| --- | --- |
| `npm run test:e2e` | Tudo: computador, celular e telas simuladas |
| `npm run qa:release-e2e -- --project=mobile --grep "TCX-"` | Só uma parte |
| `npm run qa:contrato` | Depois do `test:e2e`: o que as telas pedem ao servidor e informam à observabilidade continua igual? |
| `npm run qa:provar-rede` | Estraga uma regra da tela por vez (só na memória da montagem) e confere se algum teste reprova |
| `npm run qa:galeria` | Fotografa cerca de 50 telas e janelas nos dois temas (celular e computador) e lista todo texto abaixo do contraste mínimo. Grava em `artifacts/galeria/atual`; com `GALERIA_PASTA=antes` guarda o estado anterior para comparar |
| `npm run test:e2e:smoke-ci` | O caminho do dinheiro, usado pelo GitHub Actions |

Não rode dois ao mesmo tempo.

## Onde fica cada coisa

- `release/`: cenários contra o servidor real. Em `release/telas/` estão as regras que **só a tela** garante.
- `current-model/`: telas com respostas simuladas, para situações difíceis de montar (muitos pedidos, TV, viradas de dia).
  As respostas partem de gravações do servidor real, e ao final de cada teste o formato de cada uma é comparado com a resposta verdadeira.
- `release/support/catalog.ts`: lista de cenários. Cenário novo entra aqui e em `scripts/qa/build-release-report.mjs`.

## Regras para escrever

1. Use o servidor real. Simule só o que não dá para montar, e com `support/telas.ts`, que compara com o real.
2. Localize pelo que a pessoa vê (nome do botão, título, rótulo), nunca por classe de estilo.
3. Confira o efeito: o que foi enviado ao servidor e o que ficou gravado, não só a mensagem na tela.
4. Defeito conhecido vira `test.fail()` com explicação. Quando for corrigido, o teste avisa e a marca sai.
5. Cenário com `-X` no código não pode alterar o banco; a conferência é automática.

## Antes e depois de uma mudança visual

1. `npm run test:e2e` e `npm run qa:contrato` devem passar **antes** de começar.
2. Faça a mudança.
3. Rode os dois de novo. Diferença no contrato só é aceita se foi pedida; nesse caso, `npm run qa:contrato -- --gravar` atualiza o arquivo na mesma PR.
