import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page, Request } from '@playwright/test';

/**
 * Anota o que a tela pediu ao servidor e os nomes que mandou para a observabilidade.
 * scripts/qa/contrato-das-telas.mjs junta as anotações e compara com o contrato gravado.
 */
const AVISO = '[contrato]';

/** Troca identificadores e números variáveis por marcas fixas, para a comparação não depender dos dados do teste. */
const rota = (pathname: string) => pathname
  .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id')
  .replace(/\bc[a-z0-9]{24}\b/g, ':id')
  .replace(/^(\/api\/public\/cervejarias|\/c)\/[^/]+/, '$1/:slug')
  .replace(/\/\d+(?=\/|$)/g, '/:n');
const nome = (texto: string) => rota(texto).replace(/\d+/g, '#');

function campos(valor: unknown): string {
  if (Array.isArray(valor)) return valor.length ? `[${[...new Set(valor.map(campos))].sort().join('|')}]` : '[]';
  if (valor && typeof valor === 'object') {
    return `{${Object.entries(valor).map(([chave, item]) => (item && typeof item === 'object' ? `${chave}:${campos(item)}` : chave)).sort().join(',')}}`;
  }
  return '';
}

export async function anotarContrato(page: Page) {
  const gravacoes = new Set<string>(), leituras = new Set<string>(), cliques = new Set<string>(), paginas = new Set<string>();
  const eventos = (corpo: string | null) => {
    if (!corpo) return;
    for (const evento of (JSON.parse(corpo) as { events?: Array<Record<string, unknown>> }).events ?? []) {
      if (evento.type === 'page_view') paginas.add(rota(String(evento.page)));
      if (evento.type === 'click' || evento.type === 'submit') cliques.add(`${evento.type} ${nome(String(evento.label ?? ''))}`);
    }
  };
  // O envio de saída da página (sendBeacon) não expõe o corpo ao Playwright; uma cópia passa pelo console.
  await page.addInitScript((aviso) => {
    // Ler o Blob é assíncrono, e a página pode acabar antes: guarda o texto já na criação dele.
    const textos = new WeakMap<Blob, string>();
    window.Blob = new Proxy(window.Blob, {
      construct(Original, argumentos: [BlobPart[]?, BlobPropertyBag?]) {
        const blob = new Original(...argumentos);
        if (argumentos[0]?.every((parte) => typeof parte === 'string')) textos.set(blob, argumentos[0].join(''));
        return blob;
      },
    });
    const original = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, corpo) => {
      const texto = corpo instanceof Blob ? textos.get(corpo) : undefined;
      if (texto !== undefined) console.debug(aviso + texto);
      return original(url, corpo);
    };
  }, AVISO);
  page.on('console', (mensagem) => { if (mensagem.text().startsWith(AVISO)) eventos(mensagem.text().slice(AVISO.length)); });
  page.on('request', (pedido: Request) => {
    const { pathname } = new URL(pedido.url());
    if (!pathname.startsWith('/api/')) return;
    if (pathname === '/api/audit/events') { eventos(pedido.resourceType() === 'ping' ? null : pedido.postData()); return; }
    if (pedido.method() === 'GET') { leituras.add(rota(pathname)); return; }
    let corpo = '';
    try { corpo = campos(pedido.postDataJSON()); } catch { corpo = '(arquivo)'; }
    gravacoes.add(`${pedido.method()} ${rota(pathname)} ${corpo}`.trim());
  });
  return async (id: string, projeto: string, raiz: string) => {
    if (!page.isClosed() && page.url().startsWith('http')) {
      await page.evaluate(() => { window.dispatchEvent(new Event('beforeunload')); return new Promise((ok) => setTimeout(ok, 50)); }).catch(() => undefined);
    }
    if (process.env.QA_MUTACAO) return;
    if (!gravacoes.size && !leituras.size && !cliques.size) return;
    const pasta = path.join(raiz, 'contrato');
    await mkdir(pasta, { recursive: true });
    await writeFile(path.join(pasta, `${id}-${projeto}.json`), JSON.stringify({ id, gravacoes: [...gravacoes], leituras: [...leituras], cliques: [...cliques], paginas: [...paginas] }));
  };
}
