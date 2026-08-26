import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Regras de React e Next. Recebe o glob de arquivos para que a config da raiz
 * consiga aplicá-las apenas ao diretório certo.
 */
export function nextRules(files) {
  return [
    {
      files,
      plugins: {
        "react-hooks": reactHooks,
        "@next/next": nextPlugin,
      },
      rules: {
        ...reactHooks.configs.recommended.rules,
        ...nextPlugin.configs.recommended.rules,
        ...nextPlugin.configs["core-web-vitals"].rules,
      },
    },
  ];
}
