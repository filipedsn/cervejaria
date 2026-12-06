import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import type { JwtPayload } from '../../types/auth.js';

/**
 * Papel, empresa e lista de permissões persistidos do usuário. É o que as
 * guardas da operação consultam; quem pode o quê continua decidido em
 * `permissoes.ts`, este módulo só cuida de como a linha é lida.
 */
export const AUTORIDADE_OPERACIONAL_SELECT = {
  papel: true,
  cervejariaId: true,
  permissoesOperacao: true,
} as const satisfies Prisma.UsuarioSelect;

export type AutoridadeOperacional = Prisma.UsuarioGetPayload<{ select: typeof AUTORIDADE_OPERACIONAL_SELECT }>;

type UsuarioReader = Pick<Prisma.TransactionClient, 'usuario'> | typeof prisma;

/**
 * Cache por requisição (TAP-222). A chave é o objeto `request.user`, criado
 * pelo `jwtVerify` de cada requisição HTTP e descartado com ela; por isso a
 * linha guardada nunca sobrevive à requisição que a leu. Só `verifySession`
 * grava aqui: o usuário de um socket (`verifyJwtPayload`) e cópias do payload
 * não têm entrada e continuam lendo do banco a cada consulta.
 */
const autoridadePorRequisicao = new WeakMap<JwtPayload, AutoridadeOperacional>();

/** Guarda a linha que a autenticação da requisição já leu do banco. */
export function guardarAutoridadeDaRequisicao(user: JwtPayload, autoridade: AutoridadeOperacional): void {
  autoridadePorRequisicao.set(user, {
    papel: autoridade.papel,
    cervejariaId: autoridade.cervejariaId,
    permissoesOperacao: [...autoridade.permissoesOperacao],
  });
}

/**
 * Papel, empresa e permissões do usuário: da requisição, se a autenticação já
 * leu; senão, uma leitura no banco (ou na transação recebida).
 */
export async function lerAutoridadeOperacional(
  user: JwtPayload,
  db: UsuarioReader = prisma,
): Promise<AutoridadeOperacional | null> {
  const daRequisicao = autoridadePorRequisicao.get(user);
  if (daRequisicao) return daRequisicao;
  return db.usuario.findUnique({ where: { id: user.sub }, select: AUTORIDADE_OPERACIONAL_SELECT });
}
