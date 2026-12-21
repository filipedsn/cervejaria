# Produtos, opcionais e combos

Fica em **Cardápio → Catálogo**. Aqui está tudo o que você vende, com o preço normal. Para mexer, é preciso o acesso **Manter catálogo e cardápios globais**.

![Catálogo](/manual/screenshots/catalogo.webp)

Os selos ao lado do preço mostram para onde vai o preparo (**cozinha** ou **bar**), se é **combo** e se está **sem estoque**, ou seja, sem controle de saldo. Nome riscado, com a palavra **inativo**, é produto desativado.

### Os ícones de cada produto

À direita de cada produto ficam três ícones, sempre na mesma ordem. Tocar no nome também abre a edição. No computador, o nome da ação aparece ao passar o mouse.

| Ícone | Ação |
| --- | --- |
| Botão de ligar (um círculo aberto com um traço em cima) | **Desativar** o produto, ou **Ativar** de novo se ele está riscado |
| Lápis | **Editar** nome, preço, categoria e preparo |
| Lista com um **+** | **Opcionais** do produto |
| Camadas, só nos combos, no lugar da lista | **Composição** do combo |

## Cadastrar um produto

1. Toque em **+ Produto**.
2. Deixe em **Produto simples**.
3. Escolha a **Categoria**. Se ela não existe, crie antes na aba Categorias.
4. Preencha **Nome** e **Preço**.
5. Escolha o **Destino do preparo**.
6. Decida se quer **Controlar estoque**.
7. Toque em **Salvar**.

![Novo produto](/manual/screenshots/produto-novo.webp)

> Depois de cadastrar, ponha o produto em um **cardápio**. Sem isso, ele não aparece para vender no turno.

### Destino do preparo

| Destino | O que acontece ao lançar | Exemplos |
| --- | --- | --- |
| **Balcão** | Sai na hora, sem fila | Lata, água, chope |
| **Cozinha** | Entra na fila da Cozinha | Porções, lanches |
| **Bar** | Entra na fila do Bar | Drinks, caipirinha |

Só aparecem as estações ligadas em **Configurações → PDV**.

### Preparar em pedido separado

Aparece quando o produto tem preparo. Marque para o item sair em um pedido só dele, com senha própria, mesmo que outros itens sejam lançados juntos. É útil para o que demora bem mais que o resto.

### Controlar estoque

Marcado, cada venda diminui o saldo e o produto fica **Esgotado** no zero. Desmarque para o que você não conta, como gelo ou copo, e para pratos feitos na hora.

## Desativar em vez de apagar

Toque no botão de ligar (**Desativar**) quando um produto sair de linha. Ele some das vendas, inclusive do turno que está aberto, e o histórico continua certo. Para voltar a vender, toque nele de novo (**Ativar**). Ele age na hora, sem perguntar.

## Opcionais

Opcional é um extra com preço: bacon, queijo a mais, borda.

1. No produto, toque no ícone da lista com **+** (**Opcionais**).
2. Toque em **+ Novo opcional** e informe nome e preço.
3. Se quiser que ele baixe estoque, ligue-o a um produto do estoque.
4. Marque os opcionais que valem para este produto.
5. Toque em **Salvar**.

![Opcionais de um produto](/manual/screenshots/opcionais.webp)

A lista de opcionais é uma só para a casa toda: crie uma vez e marque em cada produto. Na venda, a pessoa escolhe se quer e quais.

> Mudar o nome, o preço ou apagar um opcional vale para todos os produtos que o usam.

## Combos

Combo junta produtos por um preço. Existem dois tipos:

| Tipo | Como funciona | Exemplo |
| --- | --- | --- |
| **Fechado** | Sempre os mesmos itens | 1 balde com 5 latas |
| **Com escolhas** | O cliente escolhe em cada etapa | 1 lanche + 1 bebida à escolha |

### Criar um combo

1. Toque em **+ Produto** e escolha **Combo**.
2. Escolha a categoria, dê um nome e salve.
3. Toque no ícone de camadas (**Composição**). Ela também abre sozinha logo depois de criar o combo.
4. Escolha **Fechado** ou **Com escolhas**.
5. Monte os itens e informe o **Preço do combo**.
6. Toque em **Salvar composição**.

![Composição de um combo](/manual/screenshots/combo.webp)

### Montar as escolhas

- Cada escolha tem um nome, como Lanche ou Bebida, e a quantidade que o cliente escolhe.
- **Pode pular esta escolha** deixa a etapa opcional. Pelo menos uma precisa ser obrigatória.
- Cada produto tem um preço **neste combo**. Se o cliente pegar um item mais caro, o valor sobe. A faixa de valores aparece embaixo, antes de salvar.

O estoque e o preparo seguem cada item: o lanche vai para a cozinha, a lata sai do saldo.

> Enquanto a composição não for salva, o combo não pode ser vendido.

### Transformar um produto em combo

Dentro de **Editar**, use **Transformar em combo**. O saldo do produto precisa estar zerado, e os opcionais ligados a ele são removidos. As vendas antigas não mudam.
