import { useState, type ReactNode } from 'react';
import { formatCurrency } from '../../lib/api';

export function QuadroBloco({ titulo, nota, children }: { titulo: string; nota?: string; children: ReactNode }) {
  return (
    <section className="quadro-cartao">
      <div className="quadro-cabecalho">
        <h2>{titulo}</h2>
        {nota && <span>{nota}</span>}
      </div>
      {children}
    </section>
  );
}

export interface LinhaDeBarra {
  chave: string;
  nome: string;
  valor: number;
  extra?: string;
  detalhe?: string;
}

/** Uma barra por linha, na mesma escala. A maior fica em destaque. */
export function QuadroBarras({ linhas }: { linhas: LinhaDeBarra[] }) {
  const maior = Math.max(...linhas.map((linha) => linha.valor), 0);
  const destaque = linhas.findIndex((linha) => linha.valor === maior);
  return (
    <ul>
      {linhas.map((linha, i) => (
        <li key={linha.chave} className="quadro-barra">
          <div>
            <span className="min-w-0 truncate">{linha.nome}</span>
            <span className="shrink-0 tabular-nums">
              <b>{formatCurrency(linha.valor)}</b>
              {linha.extra && <small> · {linha.extra}</small>}
            </span>
          </div>
          <div className="quadro-trilho" aria-hidden>
            <i data-destaque={i === destaque || undefined} style={{ width: maior > 0 ? `${(linha.valor / maior) * 100}%` : 0 }} />
          </div>
          {linha.detalhe && <small>{linha.detalhe}</small>}
        </li>
      ))}
    </ul>
  );
}

export interface ColunaDoQuadro {
  nome: string;
  curto: string;
  valor: number;
  comandas: number;
}

/**
 * Colunas de um período (meses do ano ou dias do intervalo). Tocar ou passar o mouse mostra o valor
 * no alto. Em destaque fica a coluna `atual`, que já tem o valor na tela, ou a maior, com o valor.
 */
export function QuadroColunas({ titulo, dica, colunas, atual = -1 }: {
  titulo: string;
  dica: string;
  colunas: ColunaDoQuadro[];
  atual?: number;
}) {
  const [tocada, setTocada] = useState<number | null>(null);
  const maior = Math.max(...colunas.map((coluna) => coluna.valor), 0);
  const indice = tocada ?? (atual >= 0 ? atual : colunas.findIndex((coluna) => coluna.valor === maior));
  const aberta = tocada !== null || (atual < 0 && maior > 0) ? colunas[indice] : undefined;
  const pulo = Math.ceil(colunas.length / 12);
  return (
    <div className="min-w-0">
      <div className="quadro-cabecalho !mb-0">
        <h2>{titulo}</h2>
      </div>
      <p className="quadro-nota" data-testid="quadro-coluna-aberta">
        {aberta
          ? <>{aberta.nome}: <b className="text-ink">{formatCurrency(aberta.valor)}</b> · {aberta.comandas} {aberta.comandas === 1 ? 'venda' : 'vendas'}</>
          : dica}
      </p>
      <ul className="quadro-colunas" onPointerLeave={() => setTocada(null)}>
        {colunas.map((coluna, i) => (
          <li key={i} data-destaque={i === indice || undefined} onPointerEnter={() => setTocada(i)} onClick={() => setTocada(i)}>
            <span className="sr-only">{coluna.nome}: {formatCurrency(coluna.valor)}</span>
            <i aria-hidden style={{ height: maior > 0 ? `calc((100% - 1.25rem) * ${coluna.valor / maior})` : 0 }} />
            <span aria-hidden>{i % pulo === 0 ? coluna.curto : '\u00a0'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
