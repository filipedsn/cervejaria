import { useEffect, useMemo, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link, useSearchParams } from 'react-router-dom';
import {
  isManualSlug,
  MANUAL_ARTICLES,
  MANUAL_DEFAULT_SLUG,
  type ManualArticle,
} from '../content/manual/manifest';
import { IconChevronLeft, IconChevronRight } from './NavIcons';

const articleModules = import.meta.glob('../content/manual/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

function articleMarkdown(slug: string): string {
  const entry = Object.entries(articleModules).find(([path]) => path.endsWith(`/${slug}.md`));
  return entry?.[1] ?? '# Artigo não encontrado\n\nVolte ao índice e escolha outra página.';
}

function groupedArticles(): { group: string; items: ManualArticle[] }[] {
  const groups: { group: string; items: ManualArticle[] }[] = [];
  for (const article of MANUAL_ARTICLES) {
    const existing = groups.find((g) => g.group === article.group);
    if (existing) existing.items.push(article);
    else groups.push({ group: article.group, items: [article] });
  }
  return groups;
}

/**
 * Celular e tablet: a lista de assuntos e, ao tocar num deles, o texto com a volta para a lista.
 * Computador: os dois lado a lado; sem assunto escolhido, abre o primeiro.
 */
export function ManualWikiPanel() {
  const [searchParams, setSearchParams] = useSearchParams();
  const pagina = searchParams.get('pagina');
  const escolhido = isManualSlug(pagina) ? pagina : null;
  const slug = escolhido ?? MANUAL_DEFAULT_SLUG;
  const markdown = useMemo(() => articleMarkdown(slug), [slug]);
  const current = MANUAL_ARTICLES.find((article) => article.slug === slug) ?? MANUAL_ARTICLES[0];
  const groups = useMemo(() => groupedArticles(), []);
  const indiceRef = useRef<HTMLElement>(null);
  const artigoRef = useRef<HTMLElement>(null);
  const anterior = useRef(escolhido);

  useEffect(() => {
    if (anterior.current === escolhido) return;
    anterior.current = escolhido;
    // O botão tocado some da tela: o foco e a rolagem vão para o começo do que abriu.
    const alvo = escolhido ? artigoRef.current : indiceRef.current;
    alvo?.focus({ preventScroll: true });
    alvo?.scrollIntoView({ block: 'start' });
  }, [escolhido]);

  function selectArticle(nextSlug: string) {
    const next = new URLSearchParams(searchParams);
    next.set('pagina', nextSlug);
    // Da lista para o texto entra no histórico: o "voltar" do celular volta para a lista.
    setSearchParams(next, { replace: escolhido !== null });
  }

  function voltarParaLista() {
    const next = new URLSearchParams(searchParams);
    next.delete('pagina');
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="ajuda" data-aberto={escolhido ? 'texto' : 'lista'} data-testid="manual-wiki-panel">
      <nav ref={indiceRef} tabIndex={-1} className="ajuda-indice" aria-label="Índice do manual">
        {groups.map(({ group, items }) => (
          <section key={group}>
            <h2 className="ajuda-grupo">{group}</h2>
            <ul className="ajuda-lista">
              {items.map((article) => (
                <li key={article.slug}>
                  <button
                    type="button"
                    className="ajuda-item"
                    aria-current={article.slug === slug ? 'page' : undefined}
                    data-audit={article.title}
                    onClick={() => selectArticle(article.slug)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="ajuda-item-titulo">{article.title}</span>
                      <span className="ajuda-item-resumo">{article.summary}</span>
                    </span>
                    <IconChevronRight className="ajuda-item-seta" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>

      <article ref={artigoRef} tabIndex={-1} className="ajuda-texto" aria-label={current.title}>
        <button type="button" className="ajuda-voltar" onClick={voltarParaLista}>
          <IconChevronLeft className="h-5 w-5" />
          Todos os assuntos
        </button>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            // A página já tem o título "Configurações": os do manual descem um nível.
            h1: ({ children }) => (
              <>
                <h2>{children}</h2>
                <p className="ajuda-resumo">{current.summary}</p>
              </>
            ),
            h2: ({ children }) => <h3>{children}</h3>,
            h3: ({ children }) => <h4>{children}</h4>,
            ol: ({ children, start }) => <ol style={{ counterReset: `passo ${(start ?? 1) - 1}` }}>{children}</ol>,
            table: ({ children }) => (
              <div className="ajuda-tabela">
                <table>{children}</table>
              </div>
            ),
            a: ({ href, children }) => <Link to={href ?? ''}>{children}</Link>,
            img: ({ src, alt }) => (
              <span className="ajuda-foto">
                <img src={src} alt={alt ?? ''} loading="lazy" />
                {alt ? <span aria-hidden="true">{alt}</span> : null}
              </span>
            ),
          }}
        >
          {markdown}
        </ReactMarkdown>
      </article>
    </div>
  );
}
