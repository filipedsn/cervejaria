import { expect, type Page } from '@playwright/test';
import type { Respostas } from './telas';

export const EMPRESA = 'tenant-test';
export const USUARIO = 'user-test';

export function pedidos(respostas: Respostas, quantidade: number, itensPorPedido: number[] = []) {
  return Array.from({ length: quantidade }, (_, indice) => {
    const numero = indice + 1;
    const hora = new Date(Date.UTC(2026, 9, 9, 12, 0, indice)).toISOString();
    return respostas.pedidoCozinha({
      id: `pedido-${String(numero).padStart(3, '0')}`,
      numero,
      status: 'RECEBIDO',
      createdAt: hora,
      statusDesde: hora,
      entregueEm: null,
      observacao: indice === 0 ? 'Observação do pedido: entregar na bancada azul.' : null,
      comanda: { id: `comanda-${numero}`, tipo: 'MESA', identificador: String(numero), numero, cliente: null },
      itens: Array.from({ length: itensPorPedido[indice] ?? 3 }, (_, item) => ({
        id: `item-${numero}-${item + 1}`,
        nome: `Produto do pedido ${numero}, item ${item + 1}`,
        quantidade: item + 1,
        observacao: `Observação do item ${item + 1}: sem pimenta, molho à parte.`,
        opcionais: [{ id: `opcional-${numero}-${item + 1}`, nome: `Complemento ${item + 1}`, precoAdicional: 0, quantidade: 1 }],
        cancelamentoPendente: false,
        paraViagem: item === 1,
      })),
    });
  });
}

/** Fila da cozinha com dono logado; o restante da tela responde com dados do servidor real. */
export async function simularCozinha(page: Page, respostas: Respostas, quantidade: number, itensPorPedido: number[] = []) {
  let fila = pedidos(respostas, quantidade, itensPorPedido);
  const mudancas: Array<{ id: string; status: string; expectedStatus?: string }> = [];
  let segurar = false;
  let soltar: (() => void) | null = null;
  let chegaDuranteAcao = false;
  const acrescentar = () => { fila = [...fila, pedidos(respostas, fila.length + 1).at(-1)!]; };
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: respostas.dono({ usuario: { id: USUARIO }, cervejaria: { id: EMPRESA, nome: 'Cozinha QA' } }) }));
  await page.route(/\/api\/operacao\/cozinha(\?|$)/, (route) => route.fulfill({ json: fila }));
  await page.route(/\/api\/operacao\/cozinha\/[^/]+\/status$/, async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    const { status, expectedStatus } = route.request().postDataJSON() as { status: string; expectedStatus?: string };
    mudancas.push({ id, status, expectedStatus });
    if (segurar) await new Promise<void>((liberar) => { soltar = liberar; });
    fila = fila.map((pedido) => (pedido.id === id ? { ...pedido, status, entregueEm: status === 'ENTREGUE' ? new Date().toISOString() : pedido.entregueEm } : pedido));
    if (chegaDuranteAcao) { chegaDuranteAcao = false; acrescentar(); }
    await route.fulfill({ json: respostas.de('PATCH', '/api/operacao/cozinha/pedido/status', { id, status }) });
  });
  return {
    fila: () => fila,
    mudancas,
    acrescentar,
    acrescentarNaProximaAcao: () => { chegaDuranteAcao = true; },
    segurarMudanca: () => {
      segurar = true;
      return () => { segurar = false; soltar?.(); soltar = null; };
    },
  };
}

export const cartoes = (page: Page) => page.locator('.cozinha-tv-grid article');

export async function contagem(page: Page, quantidade: number) {
  await expect(page.getByRole('navigation', { name: 'Fila da cozinha' })).toContainText(`${quantidade} pedidos`);
}

/**
 * Senhas na ordem em que a cozinha lê: da esquerda para a direita, linha a linha.
 * No tablet cada coluna é um bloco próprio, então a ordem do HTML não é a de leitura.
 */
export function senhasNaOrdemDeLeitura(page: Page) {
  return page.locator('.cozinha-tv-grid').evaluate((grade) => {
    const senha = (cartao: Element) => cartao.querySelector('.cozinha-tv-card-senha')?.textContent?.trim() ?? '';
    const colunas = [...grade.querySelectorAll('.cozinha-tv-grid-column')].map((coluna) => [...coluna.querySelectorAll('article')]);
    if (!colunas.length) return [...grade.querySelectorAll('article')].map(senha);
    const linhas = Math.max(...colunas.map((coluna) => coluna.length));
    return Array.from({ length: linhas }, (_, linha) => colunas.map((coluna) => coluna[linha])).flat().filter(Boolean).map((cartao) => senha(cartao!));
  });
}

export const senhas = (quantidade: number, inicio = 1) => Array.from({ length: quantidade }, (_, indice) => `Senha ${inicio + indice}`);
