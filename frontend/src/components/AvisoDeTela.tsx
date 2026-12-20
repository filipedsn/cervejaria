import type { ReactNode } from 'react';

export type IconeAvisoDeTela = 'perigo' | 'cadeado' | 'sem-rede';

const DESENHOS: Record<IconeAvisoDeTela, string> = {
  perigo: 'M12 9v4m0 4h.01M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  cadeado: 'M7 11V7a5 5 0 0 1 10 0v4M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z',
  'sem-rede': 'm3 3 18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 4.2-2.6M19 12.9a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.3-2.7M22 8.8A15 15 0 0 0 10.7 5M12 20h.01',
};

/**
 * Tela inteira que explica por que não dá para seguir (não carregou, sem acesso, erro):
 * ícone num círculo, título, explicação e a ação que resolve.
 */
export function AvisoDeTela({
  icone,
  titulo,
  texto,
  children,
  nivel = 'h1',
  testId,
}: {
  icone: IconeAvisoDeTela;
  titulo: ReactNode;
  texto: ReactNode;
  children?: ReactNode;
  nivel?: 'h1' | 'p';
  testId?: string;
}) {
  const Titulo = nivel;
  return (
    <div className="aviso-tela" role="alert" data-testid={testId}>
      <span className="aviso-tela-icone" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={DESENHOS[icone]} />
        </svg>
      </span>
      <Titulo className="aviso-tela-titulo">{titulo}</Titulo>
      <p className="aviso-tela-texto">{texto}</p>
      {children && <div className="aviso-tela-acoes">{children}</div>}
    </div>
  );
}
