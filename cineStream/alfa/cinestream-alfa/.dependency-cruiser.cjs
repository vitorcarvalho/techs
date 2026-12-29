/** Regras de imports da alfa (guia 07 §3). Correm no CI com `npm run lint:deps`. */
module.exports = {
  forbidden: [
    {
      name: 'web-sem-regras-nem-bd',
      comment: 'A app web só fala com a API através de @cs/client e @cs/contracts.',
      severity: 'error',
      from: { path: '^apps/web' },
      to: { path: ['^packages/(core|db)', '^apps/(api|worker)', 'node_modules/postgres', '^(fs|node:fs)$'] },
    },
    {
      name: 'client-portavel',
      comment: '@cs/client é partilhado com a futura app móvel: sem regras, BD nem Next.js.',
      severity: 'error',
      from: { path: '^packages/client' },
      to: { path: ['^packages/(core|db)', '^apps/', 'node_modules/(next|react-dom)'] },
    },
    {
      name: 'core-puro',
      comment: '@cs/core são regras puras: sem base de dados nem I/O.',
      severity: 'error',
      from: { path: '^packages/core' },
      to: { path: ['^packages/(db|client)', '^apps/', 'node_modules/postgres', '^(fs|node:fs|child_process|node:child_process)$'] },
    },
    {
      name: 'contracts-sem-dependencias',
      severity: 'error',
      from: { path: '^packages/contracts' },
      to: { path: ['^packages/(core|db|client)', '^apps/'] },
    },
    {
      name: 'servidor-nao-usa-client',
      severity: 'error',
      from: { path: '^apps/(api|worker)' },
      to: { path: ['^packages/client', '^apps/web'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['\\.next', 'dist', '\\.test\\.ts$'] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'types', 'default'] },
  },
};
