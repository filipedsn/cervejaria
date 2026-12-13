import { expect, test as base, type Page, type WebSocketRoute } from '@playwright/test';
import { gravarRespostasReais } from './gravar-respostas';
import type { FormatosReais } from './formato-real';

export { expect };
export type { Page };

type Parcial<T = any> = { [chave: string]: T };

/** Junta o ajuste do teste à resposta verdadeira. Lista substitui lista inteira. */
function ajustar<T>(real: T, ajuste?: Parcial): T {
  if (!ajuste) return real;
  const saida: any = { ...(real as any) };
  for (const [chave, valor] of Object.entries(ajuste)) {
    const atual = saida[chave];
    const aninhado = valor && typeof valor === 'object' && !Array.isArray(valor) && atual && typeof atual === 'object' && !Array.isArray(atual);
    saida[chave] = aninhado ? ajustar(atual, valor as Parcial) : valor;
  }
  return saida;
}

/** Respostas verdadeiras do servidor descartável, com o ajuste que o teste precisa. */
export class Respostas {
  constructor(readonly formatos: FormatosReais) {}

  de<T = any>(metodo: string, caminho: string, ajuste?: Parcial, criterio?: (corpo: any) => boolean): T {
    return ajustar(this.formatos.corpo<T>(metodo, caminho, criterio), ajuste);
  }

  dono(ajuste?: Parcial) {
    return this.de('GET', '/api/auth/me', ajuste, (me) => me.usuario.papel === 'DONO');
  }

  atendente(permissoesOperacao: readonly string[], ajuste: Parcial = {}) {
    const real = this.de('GET', '/api/auth/me', { usuario: { permissoesOperacao: [...permissoesOperacao] } }, (me) => me.usuario.papel === 'ATENDENTE');
    return ajustar(real, ajuste);
  }

  contexto(ajuste?: Parcial) {
    return this.de('GET', '/api/operacao/contexto', ajuste);
  }

  /** O ponto de venda do dia gravado: telas que abrem com `?pontoVendaId=` usam este id. */
  ponto(): { id: string; nome: string } {
    return this.contexto().pontosVenda[0];
  }

  caixaAberto(ajuste?: Parcial) {
    return this.de('GET', '/api/operacao/caixa', ajuste, (caixa) => caixa.sessao);
  }

  caixaFechado(ajuste?: Parcial) {
    return this.de('GET', '/api/operacao/caixa', ajuste, (caixa) => !caixa.sessao);
  }

  pedidoCozinha(ajuste: Parcial, estacao: 'cozinha' | 'bar' = 'cozinha') {
    const real = this.formatos.corpo<any[]>('GET', `/api/operacao/${estacao}`, (fila) => fila.length > 0)[0];
    return ajustar(real, { ...ajuste, ...(ajuste.itens ? { itens: ajuste.itens.map((item: Parcial) => ajustar(real.itens[0], item)) } : {}) });
  }

  comanda(ajuste: Parcial) {
    const real = this.formatos.corpo<any>('GET', '/api/operacao/comandas/comanda', (comanda) => comanda.status === 'ABERTA');
    const pedidoReal = real.pedidos[0];
    const pedidos = ajuste.pedidos?.map((pedido: Parcial) => ajustar(pedidoReal, {
      ...pedido,
      itens: pedido.itens.map((item: Parcial) => ajustar({ ...pedidoReal.itens[0], opcionais: [], cancelamentosEntregue: [], quantidadePaga: 0 }, item)),
    }));
    // O dia gravado tem pagamento por itens; a comanda do teste só tem se ele disser.
    const semPagamento = { pago: 0, falta: ajuste.total ?? real.total };
    return ajustar(real, { ...semPagamento, ...ajuste, ...(pedidos ? { pedidos } : {}) });
  }
}

/** Quem está logado e como a empresa está configurada. O que não for dito aqui vem do servidor real. */
export async function entrarComo(page: Page, respostas: Respostas, pessoa: 'DONO' | readonly string[], opcoes: { usuario?: Parcial; cervejaria?: Parcial; contexto?: Parcial } = {}) {
  const ajuste = { usuario: opcoes.usuario ?? {}, cervejaria: opcoes.cervejaria ?? {} };
  const me = pessoa === 'DONO' ? respostas.dono(ajuste) : respostas.atendente(pessoa, ajuste);
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: me }));
  if (opcoes.contexto) await page.route('**/api/operacao/contexto', (route) => route.fulfill({ json: respostas.contexto(opcoes.contexto) }));
  return me;
}

/** Finge só o canal de tempo real: aceita a conexão, conta as entradas na sala e envia avisos. */
export class TempoReal {
  private readonly conexoes: WebSocketRoute[] = [];
  entradas = 0;

  async ligar(page: Page) {
    await page.routeWebSocket(/\/socket\.io\//, (socket) => {
      this.conexoes.push(socket);
      const numero = this.conexoes.length;
      socket.send(`0${JSON.stringify({ sid: `qa-${numero}`, upgrades: [], pingInterval: 25_000, pingTimeout: 20_000, maxPayload: 1_000_000 })}`);
      socket.onMessage((mensagem) => {
        const quadro = String(mensagem);
        if (quadro === '40') socket.send(`40${JSON.stringify({ sid: `sala-${numero}` })}`);
        if (quadro.startsWith('42["join:cervejaria"')) this.entradas += 1;
      });
    });
    return this;
  }

  get quantasConexoes() { return this.conexoes.length; }

  avisar(evento: string, dados: unknown = {}) {
    this.conexoes.at(-1)!.send(`42${JSON.stringify([evento, dados])}`);
  }

  async derrubar() {
    await this.conexoes.at(-1)!.close({ code: 1000, reason: 'qa' });
  }
}

export const test = base.extend<{ tempoReal: TempoReal }, { respostas: Respostas }>({
  respostas: [async ({}, use) => {
    await use(new Respostas(await gravarRespostasReais()));
  }, { scope: 'worker', timeout: 120_000 }],

  tempoReal: async ({ page }, use) => {
    await use(await new TempoReal().ligar(page));
  },

  page: async ({ page, respostas }, use) => {
    const problemas = new Set<string>();
    const leituras: Promise<void>[] = [];
    // Responde o que o teste não simulou com o que o servidor de fato devolve.
    await page.context().route('**/api/**', async (route) => {
      const pedido = route.request();
      const { pathname, search } = new URL(pedido.url());
      if (pathname === '/api/audit/events') return route.fulfill({ status: 204, body: '' });
      if (pedido.method() === 'GET' && respostas.formatos.conhece('GET', pathname)) return route.fulfill({ json: respostas.formatos.corpo('GET', pathname) });
      problemas.add(`${pedido.method()} ${pathname}${search}: a tela chamou uma rota que o teste não previu`);
      return route.fulfill({ status: 501, json: { error: 'Rota não prevista no teste de tela' } });
    });
    page.on('response', (resposta) => {
      const { pathname } = new URL(resposta.url());
      if (!pathname.startsWith('/api/') || pathname === '/api/audit/events' || !resposta.ok() || resposta.status() === 204) return;
      leituras.push(resposta.json().then((corpo) => {
        for (const diferenca of respostas.formatos.diferencas(resposta.request().method(), pathname, corpo)) problemas.add(diferenca);
      }, () => undefined));
    });
    await use(page);
    await Promise.all(leituras);
    expect([...problemas].sort(), 'a simulação precisa ter o formato do servidor real').toEqual([]);
  },
});
