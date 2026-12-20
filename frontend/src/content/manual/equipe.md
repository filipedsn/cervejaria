# Equipe e permissões

Cada pessoa tem a própria conta e só vê o que você liberar. Só o **dono** cadastra gente e muda acessos. O dono pode tudo, sempre.

## Cadastrar um atendente

1. Abra **Configurações → Equipe**.
2. Toque em **+ Novo Atendente**.
3. Preencha nome, e-mail e uma senha inicial, com pelo menos 6 caracteres, e repita a senha.
4. Abra os grupos e marque os acessos.
5. Toque em **Cadastrar**.

![Cadastro de atendente](/manual/screenshots/equipe-novo.webp)

A pessoa entra com esse e-mail e essa senha. Para trocar a senha depois, ela usa **Esqueci minha senha?** na tela de entrada.

> O cadastro começa sem nenhum acesso. Se você não marcar nada, a pessoa entra e não vê tela nenhuma.

## Mudar os acessos

1. Na lista da equipe, toque em **Acessos**.
2. Abra o grupo e marque ou desmarque.
3. Toque em **Salvar**.

![Acessos por grupo, com a explicação de cada um](/manual/screenshots/equipe-acessos.webp)

O número ao lado do grupo, como **(2/7)**, mostra quantos acessos estão marcados.

> Alguns acessos dependem de outro e **não são marcados sozinhos**. Exemplo: para fechar e cobrar uma comanda, marque **Fechar comandas** e também **Receber pagamentos**.

## Combinações prontas

Use como ponto de partida e ajuste à sua operação.

| Função | Marque |
| --- | --- |
| **Garçom** (atende e não cobra) | Consultar comandas · Abrir comandas e lançar itens |
| **Garçom que cobra** | Os dois acima · Fechar comandas · Receber pagamentos |
| **Caixa** | Os quatro acima · Abrir caixa · Fechar caixa · Visualizar valores do caixa · Registrar suprimento e sangria · Receber dívidas |
| **Cozinheiro** | Consultar fila da cozinha · Avançar preparo e entrega |
| **Bartender** | Consultar fila do bar · Avançar preparo e entrega no bar · Montar e operar Taps, se cuidar do chope |
| **Gerente** | Tudo do Caixa · Aplicar descontos · Cancelar itens · Cancelar item já entregue · Cancelar comanda inteira · Manter cardápio e preços do turno · Movimentar estoque · Administrar clientes · Visualizar dashboard |

## O que cada acesso libera

### Atendimento

| Acesso | Libera |
| --- | --- |
| Consultar comandas | Ver a lista e os detalhes |
| Abrir comandas e lançar itens | Abrir comandas, incluir itens e fazer venda avulsa |
| Fechar comandas | Encerrar comandas. Para cobrar, precisa também de **Receber pagamentos** |
| Aplicar descontos | Dar desconto na comanda e na venda avulsa |
| Cancelar itens | Tirar itens e diminuir quantidades antes da entrega |
| Cancelar item já entregue | Tirar da conta o que já foi entregue. Precisa também de **Cancelar itens** |
| Cancelar comanda inteira | Encerrar uma comanda sem cobrar |

### Caixa e pagamentos

| Acesso | Libera |
| --- | --- |
| Abrir caixa | Começar o turno |
| Fechar caixa | Encerrar o turno. Precisa também de **Visualizar valores do caixa** |
| Visualizar valores do caixa | Ver quanto entrou e quanto deve haver na gaveta |
| Registrar suprimento e sangria | Lançar dinheiro que entra ou sai da gaveta |
| Receber pagamentos | Cobrar comandas e vendas, inclusive pagar só alguns itens |
| Receber dívidas | Receber contas pendentes |
| Estornar venda | Necessário para cancelar pedidos na cozinha e no bar |

### Cozinha e Bar

| Acesso | Libera |
| --- | --- |
| Consultar fila | Ver a tela da Cozinha ou do Bar |
| Avançar preparo e entrega | Mudar o pedido de etapa |
| Cancelar pedidos | Cancelar pela fila. Precisa também de **Estornar venda** |

### Estoque, Catálogo, Clientes e o resto

| Acesso | Libera |
| --- | --- |
| Consultar estoque | Ver os saldos |
| Movimentar estoque manualmente | Repor, dar saída e ajustar |
| Manter cardápio e preços do turno | Trocar o cardápio e os preços só do turno aberto |
| Manter catálogo e cardápios globais | Cadastrar produtos, opcionais, combos, cardápios e categorias |
| Administrar clientes | Ver, cadastrar e editar clientes |
| Administrar agendas | Criar e mudar agendamentos |
| Montar e operar Taps | Trocar o chope das torneiras durante o turno |
| Visualizar dashboard | Ver o Quadro com o resultado do mês |

## O que é só do dono

- Equipe, configurações do PDV e aparência.
- Cadastro das torneiras.
- Definir o aviso de estoque baixo.
- Unir, anonimizar e excluir clientes.
- Abrir o resumo completo de um turno fechado.
- Encerrar um caixa administrativamente.
- Autorizar, com a senha, a correção de uma sangria ou suprimento.
