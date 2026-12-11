// ESLint mínimo do backend (TAP-228). Flat config + typescript-eslint com lint tipado.
// Só regras de alto valor, todas como aviso por enquanto; a baseline fica em docs/qa/eslint-baseline.md.
// Plano de volta: trocar a regra para 'off' aqui ou tirar o passo "Lint" da CI.
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: ['dist/**', 'node_modules/**', 'prisma/**', 'scripts/**', 'qa/**', 'uploads/**'],
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        // Lint tipado: cada arquivo usa o tsconfig.json mais próximo (o mesmo do `tsc --noEmit`).
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      // Promise solta: erro que some sem log e sem resposta (ex.: emitir trilha, gravar no banco).
      '@typescript-eslint/no-floating-promises': [
        'warn',
        {
          // test()/describe()/it() do node:test devolvem Promise de propósito; o runner espera por elas.
          allowForKnownSafeCalls: [
            { from: 'package', name: ['test', 'describe', 'it', 'suite'], package: 'node:test' },
          ],
        },
      ],
      // Variável/import sem uso. `_` no começo marca que é de propósito.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
);
