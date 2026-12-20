import type { ReactNode } from 'react';
import { IconCadeado } from './NavIcons';

export type TipoAvisoDeEntrada = 'erro' | 'ok' | 'atencao';

const DESENHOS: Record<Exclude<TipoAvisoDeEntrada, 'atencao'>, string> = {
  erro: 'M12 9v4m0 4h.01M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  ok: 'm5 12.5 4.5 4.5L19 7.5',
};

/** Aviso das telas de entrar (fundo escuro fixo): erro, deu certo ou empresa desativada. */
export function AvisoDeEntrada({ tipo, children, role }: { tipo: TipoAvisoDeEntrada; children: ReactNode; role?: 'alert' | 'status' }) {
  return (
    <div className={`entrar-aviso entrar-aviso-${tipo}`} role={role}>
      {tipo === 'atencao' ? (
        <IconCadeado className="entrar-aviso-icone" />
      ) : (
        <svg viewBox="0 0 24 24" className="entrar-aviso-icone" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={DESENHOS[tipo]} />
        </svg>
      )}
      <span>{children}</span>
    </div>
  );
}
