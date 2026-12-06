import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { applyPgSpanPolicy } from './otel-resource-policy.mjs';

const requireFromEdot = createRequire(createRequire(import.meta.url).resolve('@elastic/opentelemetry-node/package.json'));

test('bootstrap OTel: instrumentação do pg sem spans de connect por padrão, configuração explícita vence', () => {
  assert.equal(process.env.OTEL_NODE_RESOURCE_DETECTORS, 'env,serviceinstance');
  const { PgInstrumentation } = requireFromEdot('@opentelemetry/instrumentation-pg');
  // O import do módulo já aplicou a política na cópia que o EDOT usa; aplicar de novo não duplica.
  assert.equal(applyPgSpanPolicy(PgInstrumentation), false);

  const padrao = new PgInstrumentation({ enabled: false });
  assert.equal(padrao.getConfig().ignoreConnectSpans, true);

  const explicito = new PgInstrumentation({ enabled: false, ignoreConnectSpans: false });
  assert.equal(explicito.getConfig().ignoreConnectSpans, false);

  padrao.setConfig({ enhancedDatabaseReporting: false });
  assert.equal(padrao.getConfig().ignoreConnectSpans, true, 'setConfig posterior (configuração central) mantém o padrão');
});
