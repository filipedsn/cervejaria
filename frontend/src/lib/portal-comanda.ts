import { ApiError } from './api';

/** 401 no portal é definitivo: a comanda fechou ou a sessão acabou. Só uma nova identificação resolve. */
export function isSessaoPortalRecusada(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

/** A API não manda código nesse 401; o texto separa comanda fechada pela equipe de sessão expirada. */
export function isComandaEncerrada(error: ApiError): boolean {
  return /comanda encerrada/i.test(error.message);
}

/** Acompanhamento da comanda aberta: insiste em falha de rede e 5xx, para na primeira recusa de sessão. */
export const acompanhamentoComanda = {
  refetchInterval: 5_000,
  refetchIntervalInBackground: false,
  retry: (failureCount: number, error: unknown) => !isSessaoPortalRecusada(error) && failureCount < 2,
  // Pelo `enabled`, e não só pelo intervalo: voltar para a aba ou recuperar a rede também consultaria.
  enabled: (query: { state: { error: unknown } }) => !isSessaoPortalRecusada(query.state.error),
};
