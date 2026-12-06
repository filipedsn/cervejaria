import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { applyPgSpanPolicy, applyServiceVersionPolicy } from './otel-resource-policy.mjs';

test('bootstrap OTel: service.version vira o commit publicado e preserva os outros atributos', () => {
  const sha = 'b62a7730b3395896e263b27e9f6296dd86864fbe';
  const env = {
    RELEASE_SHA: ` ${sha.toUpperCase()} `,
    OTEL_RESOURCE_ATTRIBUTES: 'deployment.environment.name=production, service.version=1.0.0,service.instance.id=vps-1',
  };
  assert.equal(applyServiceVersionPolicy(env), true);
  assert.equal(
    env.OTEL_RESOURCE_ATTRIBUTES,
    `deployment.environment.name=production,service.instance.id=vps-1,service.version=${sha}`,
  );

  const semAtributos = { RELEASE_SHA: 'abc1234' };
  applyServiceVersionPolicy(semAtributos);
  assert.equal(semAtributos.OTEL_RESOURCE_ATTRIBUTES, 'service.version=abc1234');
});

test('bootstrap OTel: sem RELEASE_SHA válido a configuração de versão fica como está', () => {
  for (const RELEASE_SHA of [undefined, '', 'dev', 'unknown', 'not-a-sha', 'abc12']) {
    const env = { RELEASE_SHA, OTEL_RESOURCE_ATTRIBUTES: 'service.version=1.0.0' };
    assert.equal(applyServiceVersionPolicy(env), false);
    assert.equal(env.OTEL_RESOURCE_ATTRIBUTES, 'service.version=1.0.0');
  }
});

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
