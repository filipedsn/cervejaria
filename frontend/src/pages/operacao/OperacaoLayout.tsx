import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { Loading } from '../../components/Loading';

/** Rotas do operacao usam a barra inferior global (Layout), como o modulo cervejaria. */
export function OperacaoLayout() {
  // TAP-224: telas de gestão do PDV são lazy; a barra do Layout continua visível enquanto o chunk chega.
  return (
    <Suspense fallback={<Loading />}>
      <Outlet />
    </Suspense>
  );
}
