# Portal do cliente

O cliente lê um QR Code, abre a própria comanda e pede pelo celular, sem baixar nada e sem senha. O fechamento e o pagamento continuam com a equipe.

## Colocar para funcionar

1. Em **Configurações → PDV → Portal do cliente**, escolha o que o cliente pode ver:
   - **Todas as categorias**, inclusive as que você criar depois;
   - **Selecionar categorias**, só as marcadas. Se salvar sem marcar nenhuma, o cardápio do cliente fica vazio.
2. Toque em **Salvar configuração**.
3. Em **Alertar o balcão nestas categorias**, marque o que sai direto do balcão, como chope e lata. É isso que faz aparecer **Servir** nas comandas.
4. Abra **QR Code para abrir comanda**.
5. Mostre na tela, imprima ou use **Enviar link por WhatsApp**.

![Configuração do portal](/manual/screenshots/ajustes-portal.webp)

![QR Code do ponto de venda](/manual/screenshots/qr-code.webp)

O mesmo QR está no topo da tela de Comandas. Um QR serve para todos os clientes e todos os dias.

> O portal só funciona com o **caixa aberto**. Fora do turno, o cliente vê uma mensagem de que não há atendimento.

## O que o cliente faz

**1. Abre a comanda.** Digita o telefone. Se já tem cadastro, é só abrir; se não, informa também o nome.

![O cliente abre a comanda](/manual/screenshots/portal-abrir.webp)

**2. Escolhe os itens.** O cardápio é o do turno, com os mesmos preços e o mesmo esgotado da equipe.

![O cardápio no celular do cliente](/manual/screenshots/portal-cardapio.webp)

**3. Ajusta o item.** Opcionais, quantidade, para viagem e observação.

![Detalhes do item](/manual/screenshots/portal-item.webp)

**4. Envia o pedido.** Nada chega à equipe antes de **Enviar pedido**.

![Pedido pronto para enviar](/manual/screenshots/portal-pedido.webp)

**5. Acompanha e pede a conta.** Em **Resumo da conta** ele vê os pedidos e o total, e toca em **Solicitar pagamento**.

![Resumo da conta do cliente](/manual/screenshots/portal-conta.webp)

## O que a equipe faz

| O que acontece | O que você vê | O que fazer |
| --- | --- | --- |
| Pediu algo do balcão | **Servir** na comanda | Entregar e tocar em **Entregue** |
| Pediu algo com preparo | Pedido na Cozinha ou no Bar | Preparar como qualquer outro |
| Pediu a conta | **Solicitou pagamento** | Ir até o cliente, tocar em **Resolver** e cobrar |

Você pode lançar itens na mesma comanda. O cliente vê tudo no celular dele.

## Dúvidas comuns

**Aparece "No momento não estamos aberto".** O caixa está fechado. Abra o turno.

**Aparece "Este QR Code não é válido".** O QR é antigo. Gere e imprima de novo.

**Sua sessão expirou.** O cliente digita o telefone de novo e volta para a mesma comanda.

**O cliente não vê um produto.** Confira se a categoria está liberada no portal, se o produto está no cardápio do turno e se tem saldo.
