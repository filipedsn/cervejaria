import type { ReactNode } from 'react';
import { IconChefHat, IconCocktail } from '../NavIcons';
import type { EstacaoUi } from '../../lib/estacao';

export interface ContagemDaEtapa {
  pedidos: number;
  itens: number;
}

interface Props {
  estacao: EstacaoUi;
  titulo: string;
  empresa: string;
  fila: ContagemDaEtapa;
  preparo: ContagemDaEtapa;
  prontos: ContagemDaEtapa;
  /** Botões, à direita na TV e na primeira linha no celular. */
  children?: ReactNode;
}

function Etapa({ tipo, rotulo, pedidos, itens }: ContagemDaEtapa & { tipo: 'fila' | 'preparo' | 'pronto'; rotulo: ReactNode }) {
  return (
    <div className={`cozinha-tv-stat cozinha-tv-stat--${tipo}`}>
      <span className="cozinha-tv-stat-value">{pedidos}</span>
      <span className="cozinha-tv-stat-label">
        {rotulo}
        <small>{itens} {itens === 1 ? 'item' : 'itens'}</small>
      </span>
    </div>
  );
}

export function CozinhaTvTopo({ estacao, titulo, empresa, fila, preparo, prontos, children }: Props) {
  const Icone = estacao === 'bar' ? IconCocktail : IconChefHat;
  return (
    <header className="cozinha-tv-header">
      <div className="cozinha-tv-estacao">
        <span className="cozinha-tv-estacao-icone"><Icone className="h-7 w-7" strokeWidth={1.9} /></span>
        <div className="min-w-0">
          <h1 className="cozinha-tv-eyebrow">{titulo}</h1>
          <p className="cozinha-tv-title">{empresa}</p>
        </div>
      </div>
      <div className="cozinha-tv-stats">
        <Etapa tipo="fila" rotulo="Na fila" {...fila} />
        <Etapa tipo="preparo" rotulo={<><span className="max-sm:hidden">Em preparo</span><span className="sm:hidden">Preparo</span></>} {...preparo} />
        <Etapa tipo="pronto" rotulo="Prontos" {...prontos} />
      </div>
      {children && <div className="cozinha-tv-header-meta">{children}</div>}
    </header>
  );
}
