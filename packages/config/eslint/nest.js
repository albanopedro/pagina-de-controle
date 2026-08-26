/**
 * Ajustes para código NestJS. Recebe o glob de arquivos para que a config da
 * raiz consiga aplicá-los apenas ao diretório certo.
 */
export function nestRules(files) {
  return [
    {
      files,
      rules: {
        // `import type` apaga o símbolo em runtime e zera o `emitDecoratorMetadata`,
        // quebrando a injeção de dependência do Nest de forma silenciosa.
        // Já derrubou o boot da API uma vez: não reative sem trocar a estratégia de DI.
        "@typescript-eslint/consistent-type-imports": "off",
        "@typescript-eslint/no-extraneous-class": "off",
        "@typescript-eslint/no-empty-object-type": "off",
      },
    },
  ];
}
