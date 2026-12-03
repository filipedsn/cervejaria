/**
 * Modo de captura de SQL da trilha funcional (TAP-209).
 * - `driver`: client Prisma sem Rust + pg capturando cada comando na ação (nível 1).
 * - `none`: client Prisma padrão (engine Rust); o documento declara capture=none.
 */
export function sqlCaptureMode(): 'driver' | 'none' {
  return process.env.PRISMA_SQL_CAPTURE === 'driver' ? 'driver' : 'none';
}
