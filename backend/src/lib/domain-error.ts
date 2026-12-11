/**
 * Erro de regra de negócio (TAP-230): código estável, status HTTP e a mensagem
 * pronta para quem opera. O tratador central (app.ts) responde
 * `{ error: message }` com o status; a trilha funcional grava
 * `app.erro.tipo = http_<status>`, como na recusa devolvida pela própria rota.
 *
 * O código serve para o código decidir sem olhar o texto (ex.: o portal do
 * cliente troca "caixa fechado" por uma frase amigável). Ele não vai na
 * resposta: o contrato da API continua só com `error`.
 */
export class DomainError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
