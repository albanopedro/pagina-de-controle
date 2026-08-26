import base from "@sld/config/eslint/base";
import { nestRules } from "@sld/config/eslint/nest";
import { nextRules } from "@sld/config/eslint/next";

/**
 * Config única do monorepo, com escopo por caminho.
 *
 * Única de propósito: quando cada pacote tinha a sua, o `lint-staged` — que roda
 * da raiz — enxergava apenas esta e ignorava as demais. O resultado foi um
 * `--fix` transformar injeções do Nest em `import type` e derrubar o boot da API.
 * Um ponto de verdade elimina a classe inteira desse problema.
 */
export default [
  ...base,
  ...nextRules(["apps/web/**/*.{ts,tsx}"]),
  ...nestRules(["apps/api/**/*.ts"]),
];
