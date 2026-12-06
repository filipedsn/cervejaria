// Apply the Quiver minimum host-metadata policy before EDOT initializes.
// Service, deployment and instance identity are retained; host/process detectors are omitted.
import { createRequire } from 'node:module';

process.env.OTEL_NODE_RESOURCE_DETECTORS = 'env,serviceinstance';

/**
 * Spans de banco sem `pg-pool.connect`/`pg.connect`: eram ~45% dos spans e não dizem nada
 * que o span da consulta não diga. O EDOT não expõe a opção por variável de ambiente, então
 * o padrão `ignoreConnectSpans: true` entra na própria classe da instrumentação, antes de o
 * EDOT criá-la. Configuração explícita (`ignoreConnectSpans: false`) continua valendo.
 */
export function applyPgSpanPolicy(PgInstrumentation) {
  const proto = PgInstrumentation?.prototype;
  if (!proto || proto.__quiverPgSpanPolicy) return false;
  const baseSetConfig = proto.setConfig;
  proto.setConfig = function setConfigComPolitica(config = {}) {
    return baseSetConfig.call(this, { ignoreConnectSpans: true, ...config });
  };
  Object.defineProperty(proto, '__quiverPgSpanPolicy', { value: true });
  return true;
}

try {
  // Mesma cópia que o EDOT carrega (require resolvido a partir do pacote do EDOT).
  const requireFromEdot = createRequire(createRequire(import.meta.url).resolve('@elastic/opentelemetry-node/package.json'));
  applyPgSpanPolicy(requireFromEdot('@opentelemetry/instrumentation-pg').PgInstrumentation);
} catch {
  // Fail open: sem a política, os spans de connect voltam, mas a API sobe normalmente.
}
