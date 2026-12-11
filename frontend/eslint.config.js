// ESLint mínimo do frontend (TAP-228). Flat config + typescript-eslint (lint tipado) + react-hooks.
// Só regras de alto valor; tudo como aviso, menos rules-of-hooks (o código já está limpo).
// A baseline fica em docs/qa/eslint-baseline.md.
// Plano de volta: trocar a regra para 'off' aqui ou tirar o passo "Lint" da CI.
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: ['dist/**', 'dev-dist/**', 'node_modules/**', 'public/**', 'scripts/**', 'tests/**'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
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
      'react-hooks': reactHooks,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      // Hook fora de ordem quebra o estado do componente: é erro.
      'react-hooks/rules-of-hooks': 'error',
      // Dependência faltando no useEffect/useMemo/useCallback: aviso (muitos casos são intencionais).
      'react-hooks/exhaustive-deps': 'warn',
      // Promise solta: erro que some sem aviso para o operador.
      '@typescript-eslint/no-floating-promises': 'warn',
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
