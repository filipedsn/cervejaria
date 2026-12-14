/**
 * Chave de cada envio que mexe com dinheiro ou estoque. O servidor grava uma vez por chave e, na
 * repetição, responde "já feito". Por isso:
 * - tentar de novo o mesmo conteúdo usa a mesma chave: não grava em dobro;
 * - conteúdo diferente usa outra chave: senão o servidor diria "já feito" sem gravar o novo;
 * - ao recomeçar com a tela já atualizada depois do envio, a chave antiga não vale mais:
 *   a pessoa viu o que ficou gravado e está pedindo outra coisa, mesmo que seja igual.
 *
 * Fica na sessão do navegador para valer também se a página recarregar no meio do envio.
 */
interface Envio {
  chave: string;
  /** Início do envio ou, se a resposta se perdeu, quando a tela soube disso. */
  em: number;
}

const PREFIXO = 'quiver:envios:';

function ler(operacao: string): Record<string, Envio> {
  try {
    return JSON.parse(sessionStorage.getItem(PREFIXO + operacao) ?? '{}') as Record<string, Envio>;
  } catch {
    return {};
  }
}

function gravar(operacao: string, envios: Record<string, Envio>): void {
  if (Object.keys(envios).length === 0) sessionStorage.removeItem(PREFIXO + operacao);
  else sessionStorage.setItem(PREFIXO + operacao, JSON.stringify(envios));
}

export function chaveDoEnvio(operacao: string, conteudo: string): string {
  const envios = ler(operacao);
  const chave = envios[conteudo]?.chave ?? crypto.randomUUID();
  gravar(operacao, { ...envios, [conteudo]: { chave, em: Date.now() } });
  return chave;
}

/** O servidor respondeu (gravou ou recusou): a chave cumpriu o papel. */
export function concluirEnvio(operacao: string, conteudo: string): void {
  const { [conteudo]: _concluido, ...resto } = ler(operacao);
  gravar(operacao, resto);
}

/**
 * Envio que deu erro. Recusa do servidor (4xx) encerra a chave; sem resposta ou com erro 5xx
 * ninguém sabe se gravou, e a chave fica. Devolve true nesse caso.
 */
export function envioFicouEmDuvida(operacao: string, conteudo: string, erro: unknown): boolean {
  const status = (erro as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    concluirEnvio(operacao, conteudo);
    return false;
  }
  const envios = ler(operacao);
  if (envios[conteudo]) gravar(operacao, { ...envios, [conteudo]: { ...envios[conteudo], em: Date.now() } });
  return true;
}

/** A pessoa abriu a janela de novo: só continuam valendo os envios que a tela ainda não conferiu. */
export function recomecarEnvios(operacao: string, telaAtualizadaEm: number): void {
  gravar(operacao, Object.fromEntries(Object.entries(ler(operacao)).filter(([, envio]) => envio.em >= telaAtualizadaEm)));
}
