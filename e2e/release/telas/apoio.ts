import { randomUUID } from 'node:crypto';
import { test, type Locator, type Page } from '@playwright/test';
import { expect, loginPage, todayIso, type Ops, type Tenant } from '../support/ops';

/** Dono na tela, com caixa aberto e catálogo pronto: o ponto de partida da maioria dos cenários. */
export async function donoNaOperacao(ops: Ops, page: Page, opcoes: { antes?: (tenant: Tenant) => Promise<unknown>; caixa?: boolean; preferencias?: Record<string, unknown> } = {}) {
  const tenant = await ops.tenant();
  if (opcoes.caixa === false) await tenant.seedCatalog(); else await tenant.openCash();
  if (opcoes.preferencias) await tenant.owner.expect(tenant.owner.patch('/api/cervejaria/operacao', opcoes.preferencias), 200, 'preferências');
  await opcoes.antes?.(tenant);
  await loginPage(page, tenant.ownerEmail, tenant.ownerPassword);
  return tenant;
}

/** Abre o caixa ligado a uma agenda de hoje e devolve o endereço do ranking, com os quatro períodos. */
export async function abrirCaixaComAgenda(tenant: Tenant) {
  const [o, dia] = [tenant.owner, todayIso()];
  const agenda = await o.expect(o.post('/api/operacao/agenda/agendas', { nome: 'Quinta do Chope', diaSemana: new Date(`${dia}T00:00:00Z`).getUTCDay(), primeiraData: dia, ultimaData: dia, horaInicio: '18:00', horaFim: '23:00' }), 201, 'agenda');
  await o.expect(o.post(`/api/operacao/agenda/agendas/${agenda.id}/retomar`, { requestId: randomUUID(), aPartirDe: dia }), 200, 'gerar ocorrência');
  const { ocorrencias } = await o.expect(o.get(`/api/operacao/agenda/ocorrencias?inicio=${dia}&fim=${dia}`), 200, 'ocorrências');
  const ocorrenciaId = ocorrencias.find((item: { agendaId: string }) => item.agendaId === agenda.id).id;
  await o.expect(o.post('/api/operacao/caixa/abrir', { pontoVendaId: tenant.pointId, trocoInicial: 100, cardapioId: tenant.catalog!.cardapioId, ocorrenciaId }), 201, 'abrir caixa da agenda');
  const sessao = (await tenant.cashState()).sessao.id;
  return `/operacao/ranking/tv?pontoVendaId=${tenant.pointId}&dia=${dia}&sessaoCaixaId=${sessao}&ocorrenciaId=${ocorrenciaId}&agendaId=${agenda.id}`;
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

/**
 * Regra de som do iPhone: o áudio só é liberado de dentro de um gesto, e com o dedo o gesto é soltar
 * (`pointerup`, `touchend`, `click`); encostar (`pointerdown`) não vale, porque pode ser rolagem.
 * O Chromium é mais permissivo e esconderia o defeito. Chame antes de abrir a página.
 */
export async function exigirGestoParaTocar(page: Page) {
  await page.addInitScript(() => {
    let emGesto = false;
    let liberado = false;
    const esperando: Array<() => void> = [];
    const anotar = (evento: Event) => {
      const ponteiro = (evento as PointerEvent).pointerType;
      const vale = ['touchend', 'click', 'keydown'].includes(evento.type)
        || (evento.type === 'pointerup' && ponteiro !== 'mouse') || (evento.type === 'pointerdown' && ponteiro === 'mouse');
      if (!evento.isTrusted || !vale) return;
      emGesto = true;
      setTimeout(() => { emGesto = false; }, 0);
    };
    for (const tipo of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(tipo, anotar, true);
    const estado = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state')!.get!;
    const retomar = AudioContext.prototype.resume;
    Object.defineProperty(AudioContext.prototype, 'state', { configurable: true, get(this: AudioContext) { return liberado ? estado.call(this) : 'suspended'; } });
    AudioContext.prototype.resume = async function resume(this: AudioContext) {
      if (emGesto) { liberado = true; esperando.splice(0).forEach((seguir) => seguir()); }
      if (!liberado) await new Promise<void>((seguir) => { esperando.push(seguir); });
      return retomar.call(this);
    };
  });
}

/** Toque de dedo no celular e clique no computador: cada um libera o som por um evento diferente. */
export const encostar = (page: Page, alvo: Locator) => (test.info().project.use.hasTouch ? alvo.tap() : alvo.click());

/** Cliente com comanda aberta pelo portal, pronto para pedir a conta. */
export async function clienteNoPortal(ops: Ops, tenant: Tenant, nome: string, telefone: string) {
  const portal = `/api/public/cervejarias/${tenant.slug}/pontos-venda/${tenant.pointId}`;
  const pessoa = await ops.anonymous(nome);
  const comanda = await pessoa.expect(pessoa.post(`${portal}/comandas`, { nome, telefone }), 201, 'abrir no portal');
  return {
    id: (comanda.comanda?.id ?? comanda.id) as string,
    pedirConta: () => pessoa.expect(pessoa.post(`${portal}/comanda/solicitar-pagamento`), 200, 'pedir a conta'),
  };
}
