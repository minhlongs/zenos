import js from '@eslint/js';

export default [
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        process: 'readonly',
        module: 'readonly',
        require: 'readonly',
        exports: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
        setInterval: 'readonly',
        clearTimeout: 'readonly',
        clearInterval: 'readonly',
        AbortController: 'readonly',
        AbortSignal: 'readonly',
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
      }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/127\\.0\\.0\\.1:4000|localhost:4000/]',
          message: 'Do not hardcode legacy port 4000. Use port 20129 via zenos-config.ts or cli/lib/proxy-client.js.'
        }
      ]
    }
  },
  {
    files: ['proxy/src/workflow/**/*.js'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'fs', message: 'Use ../workspace-fs instead of direct fs in proxy/src/workflow/.' },
            { name: 'node:fs', message: 'Use ../workspace-fs instead of direct node:fs in proxy/src/workflow/.' }
          ]
        }
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='require'][arguments.0.value=/^(node:)?fs$/]",
          message: 'Use ../workspace-fs instead of direct fs/node:fs in proxy/src/workflow/.'
        },
        {
          selector: 'Literal[value=/127\\.0\\.0\\.1:4000|localhost:4000/]',
          message: 'Do not hardcode legacy port 4000. Use port 20129.'
        }
      ]
    }
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: {
      sourceType: 'module'
    }
  },
  {
    files: ['proxy/src/dashboard-client-script.js'],
    languageOptions: {
      globals: {
        document: 'readonly',
        window: 'readonly',
        EventSource: 'readonly'
      }
    }
  },
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/dist/**',
      '**/out/**',
      '**/.claude/**',
      '**/.zenos/**',
      'frontend/**'
    ]
  }
];
