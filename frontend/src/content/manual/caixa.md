# Caixa e turno

Um turno vai da abertura ao fechamento do caixa. Todas as vendas ficam dentro dele. Só pode haver um caixa aberto por ponto de venda, e você pode abrir mais de um turno no mesmo dia, um depois do outro.

## Abrir o caixa

![Caixa fechado, pronto para abrir](/manual/screenshots/caixa-fechado.webp)

1. Abra **Comandas**. Com o caixa fechado, o formulário aparece no topo.
2. Se usa a Agenda, confira o **Agendamento de hoje**. Se não houver evento, escolha **Abrir sem agendamento**.
3. Conte o dinheiro da gaveta e informe o **Troco inicial**. O campo começa em R$ 100,00.
4. Escolha o **Cardápio do turno**: **Cardápio salvo** ou **Montar agora**.
5. Toque em **Abrir caixa**.
6. Confira o resumo e toque em **Confirmar e abrir caixa**.

O botão **Abrir caixa** só libera quando o cardápio e o agendamento estão escolhidos.

## Acompanhar o turno

Em Comandas, uma linha mostra desde quando o caixa está aberto. Toque no **olho** ao lado dela para ver os valores e os botões do caixa. Toque de novo para esconder.

![Painel do caixa em Comandas](/manual/screenshots/caixa-painel.webp)

Há também a tela completa do caixa: [abrir a tela do Caixa](/operacao/caixa). Nela estão os recebimentos por forma, o que deve haver na gaveta, os movimentos, as torneiras e o cardápio do turno.

![Caixa aberto](/manual/screenshots/caixa-aberto.webp)

> Só vê valores quem tem o acesso **Visualizar valores do caixa**.

## Sangria e suprimento

| Movimento | Quando usar | Exemplo |
| --- | --- | --- |
| **Sangria** | Tirou dinheiro da gaveta | Depósito no cofre, pagar o gelo |
| **Suprimento** | Colocou dinheiro que não é venda | Trouxe mais troco |

1. Toque em **Sangria** ou **Suprimento**.
2. Informe o valor e, de preferência, uma observação.
3. Toque em **Confirmar**.

![Registrar uma sangria](/manual/screenshots/sangria.webp)

> Registre na hora. Sangria esquecida vira falta de dinheiro no fechamento.

### Errou o valor?

Na [tela do Caixa](/operacao/caixa), em **Movimentos**, toque em **Corrigir**. Informe o valor certo, o motivo e o e-mail e a senha do dono. O lançamento original continua no histórico, e cada um só pode ser corrigido uma vez.

## Fechar o caixa

Antes de fechar, não pode haver comanda aberta nem pedido em preparo. O app mostra o que falta.

1. Toque em **Fechar caixa**.
2. Conte o dinheiro da gaveta, **com o troco**, e digite em **Contado — Dinheiro**.
3. Confira o extrato do Pix e o relatório da maquininha e preencha Pix, débito e crédito.
4. Veja a diferença de cada um.
5. Confira a **data e hora do encerramento**. Se esqueceu o caixa aberto, informe a hora em que a operação acabou de verdade.
6. Toque em **Confirmar fechamento**.

![Conferência do fechamento](/manual/screenshots/fechar-caixa.webp)

### Como ler a diferença

| Diferença | Significa |
| --- | --- |
| **R$ 0,00** | Confere |
| **Negativa** | Falta dinheiro em relação ao que foi registrado |
| **Positiva** | Sobra dinheiro |

O dinheiro esperado é: **troco inicial + recebido em dinheiro + suprimentos − sangrias**.

Campo em branco onde o app esperava algum valor trava o fechamento. Se não há nada mesmo, digite 0.

> **Pendente do turno** mostra o fiado do dia. Ele não entra na conferência, porque o dinheiro ainda não chegou.

### Deu diferença. E agora?

1. Conte de novo, com calma.
2. Procure uma venda lançada na forma errada, como dinheiro no lugar de Pix. As duas diferenças são do mesmo valor, uma positiva e outra negativa.
3. Lembre se houve sangria ou suprimento sem registro.
4. Se não achar, feche com a diferença real e escreva o que sabe na **Observação**.

## Encerrar administrativamente

É a saída de emergência do dono, para um caixa esquecido que não dá mais para conferir. Fica na [tela do Caixa](/operacao/caixa) e pede um motivo de pelo menos 8 letras. Aceita comanda aberta, mas não aceita pedido em preparo.

O turno é encerrado **sem contagem** e fica marcado com conferência pendente. No dia a dia, use sempre **Fechar caixa**.
