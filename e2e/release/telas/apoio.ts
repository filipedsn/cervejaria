import type { Page } from '@playwright/test';
import { expect, loginPage, type Ops, type Tenant } from '../support/ops';

/** Dono na tela, com caixa aberto e catálogo pronto: o ponto de partida da maioria dos cenários. */
export async function donoNaOperacao(ops: Ops, page: Page, opcoes: { antes?: (tenant: Tenant) => Promise<unknown>; caixa?: boolean; preferencias?: Record<string, unknown> } = {}) {
  const tenant = await ops.tenant();
  if (opcoes.caixa === false) await tenant.seedCatalog(); else await tenant.openCash();
  if (opcoes.preferencias) await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', opcoes.preferencias), 200, 'preferências');
  await opcoes.antes?.(tenant);
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  return tenant;
}

/** Texto em reais como a tela escreve (espaço não separável). */
export const reais = (valor: number) => new RegExp(`R\\$\\s${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }).replace(/[.]/g, '\\.')}`);

/** Cartão da comanda na lista, achado pelo conteúdo e não por classe. */
export const cartao = (page: Page, nome: string | RegExp) => page.getByRole('heading', { level: 3, name: nome }).locator('xpath=ancestor::*[count(.//button)>=2][1]');
/** Bloco que junta um rótulo curto e o seu número (indicadores). */
export const indicador = (page: Page, rotulo: string) => page.getByText(rotulo, { exact: true }).locator('xpath=..');

export const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

/** Abre uma tela pelo menu; no celular, as que não cabem na barra ficam em "Mais". */
export async function irPeloMenu(page: Page, nome: string) {
  const naBarra = menu(page).getByRole('link', { name: nome, exact: true });
  const mais = menu(page).getByRole('button', { name: 'Mais telas' });
  await expect(naBarra.or(mais).first()).toBeVisible();
  if (await naBarra.isVisible()) return naBarra.click();
  await mais.click();
  await page.getByRole('dialog', { name: 'Mais' }).locator('a').filter({ hasText: nome }).click();
}

/** Conta chamadas de escrita feitas pela tela, com o corpo, sem interferir nelas. */
export function escritas(page: Page, parte: string) {
  const lista: Array<{ metodo: string; caminho: string; corpo: any }> = [];
  page.on('request', (pedido) => {
    const { pathname } = new URL(pedido.url());
    if (pedido.method() !== 'GET' && pathname.startsWith('/api/') && pathname.includes(parte)) lista.push({ metodo: pedido.method(), caminho: pathname, corpo: pedido.postDataJSON() });
  });
  return lista;
}

/** Não deixa sair para o WhatsApp: guarda o endereço e devolve uma página vazia. */
export async function interceptarWhatsApp(page: Page) {
  const enderecos: string[] = [];
  await page.context().route(/https:\/\/(wa\.me|api\.whatsapp\.com)\//, (rota) => { enderecos.push(decodeURIComponent(rota.request().url())); return rota.fulfill({ contentType: 'text/html', body: '<title>WhatsApp</title>' }); });
  return enderecos;
}

export async function pagarPelaTela(page: Page) {
  await page.getByRole('button', { name: /^Revisar pagamento/ }).click();
  await page.getByRole('button', { name: /^Efetuar pagamento/ }).click();
}

export { expect };

/** Simula queda de rede só para as consultas escolhidas; devolve a função que religa. */
export async function derrubar(page: Page, endereco: RegExp) {
  await page.route(endereco, (rota) => (rota.request().method() === 'GET' ? rota.abort('failed') : rota.fallback()));
  return () => page.unroute(endereco);
}

/**
 * O servidor recebe e grava, mas a resposta não chega à tela: é quando "tentar de novo" pode repetir
 * dinheiro ou estoque. Devolve a função que religa.
 */
export async function perderResposta(page: Page, endereco: RegExp) {
  let perdidas = 0;
  await page.route(endereco, async (rota) => {
    if (rota.request().method() !== 'POST') return rota.fallback();
    await rota.fetch();
    perdidas += 1;
    return rota.abort('failed');
  });
  return { religar: () => page.unroute(endereco), perdidas: () => perdidas };
}

/**
 * Janela pelo título visível. As janelas do app repetem o mesmo id de título; quando uma abre
 * por cima da outra, o nome acessível da segunda sai errado (defeito relatado).
 */
export const janela = (page: Page, titulo: string) =>
  page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });

/** Conta os bipes pedidos ao navegador; chame antes de abrir a página. */
export async function contarToques(page: Page) {
  await page.addInitScript(() => {
    const alvo = window as unknown as { __toques: number };
    alvo.__toques = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function criar(this: AudioContext) { alvo.__toques += 1; return original.call(this); };
  });
  return () => page.evaluate(() => (window as unknown as { __toques: number }).__toques);
}
