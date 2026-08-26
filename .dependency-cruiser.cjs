/**
 * A regra de dependência da Clean Architecture vira teste automatizado.
 * Sem isto, o acoplamento volta em silêncio na primeira sprint apertada.
 *
 *   apps → infrastructure → application → domain
 *
 * Rodar com: pnpm arch:check
 */
module.exports = {
  forbidden: [
    {
      name: "domain-e-puro",
      severity: "error",
      comment:
        "Domain é o núcleo: TypeScript puro, sem outras camadas, sem apps, sem bibliotecas externas. " +
        "Só arquivos de teste podem importar de fora.",
      from: { path: "^packages/domain/src", pathNot: "\\.(spec|test)\\.ts$" },
      to: { pathNot: "^packages/domain/src" },
    },
    {
      name: "application-sem-infra",
      severity: "error",
      comment:
        "Application fala com ports, nunca com adapters. Se precisa de Prisma ou Redis, falta uma interface.",
      from: { path: "^packages/application/src" },
      to: { path: "^(packages/infrastructure/|apps/)" },
    },
    {
      name: "infra-sem-apps",
      severity: "error",
      comment: "Infrastructure não conhece quem a consome.",
      from: { path: "^packages/infrastructure/src" },
      to: { path: "^apps/" },
    },
    {
      name: "contracts-isolado",
      severity: "error",
      comment: "Contracts é folha: schemas compartilhados não dependem de camada alguma.",
      from: { path: "^packages/contracts/src" },
      to: { path: "^(packages/(?!contracts/)|apps/)" },
    },
    {
      name: "apps-nao-se-cruzam",
      severity: "error",
      comment: "web e api se comunicam por HTTP e socket, nunca por import.",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/", pathNot: "^apps/$1/" },
    },
    {
      name: "sem-ciclos",
      severity: "error",
      comment: "Dependência circular indica fronteira de módulo errada.",
      from: {},
      to: { circular: true },
    },
    {
      name: "sem-orfaos",
      severity: "warn",
      comment: "Módulo que ninguém importa costuma ser código morto.",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)\\.[^/]+\\.(js|cjs|mjs|ts|json)$",
          "\\.d\\.ts$",
          "(^|/)tsconfig\\.json$",
          "(^|/)(eslint|next|postcss)\\.config\\.(js|cjs|mjs|ts)$",
          // Barris de pacote são pontos de entrada: ninguém os importa por caminho.
          "^packages/[^/]+/src/index\\.ts$",

          // O Next descobre estes por convenção de arquivo, não por import:
          // rotas, layouts, middleware e Server Actions não têm quem os importe.
          //
          //
          // São dois padrões, e não um com `(.*/)?`: o depcruise recusa o
          // quantificador aninhado como expressão insegura e aborta a análise
          // inteira. O primeiro cobre a raiz de `app/`, onde vive o
          // `global-error.tsx` — que caía como órfão por usar estilo embutido,
          // de propósito, para funcionar quando o CSS não carregou, e por isso
          // não ter nem aresta de entrada nem de saída.
          "^apps/web/src/app/(page|layout|route|actions|loading|error|not-found|global-error)\\.tsx?$",
          "^apps/web/src/app/.*/(page|layout|route|actions|loading|error|not-found|global-error)\\.tsx?$",
          "^apps/web/src/(middleware|instrumentation)\\.ts$",
          "^apps/web/next-env\\.d\\.ts$",

          // O Nest resolve controllers, módulos e o boot por decorator e DI.
          "^apps/api/src/main\\.ts$",
          "^apps/api/src/.*\\.(module|controller|spec)\\.ts$",
        ],
      },
      to: {},
    },
  ],
  options: {
    // `doNotFollow` (em vez de `exclude`) registra a aresta sem cruzar o alvo:
    // é isso que torna visível um `application → infrastructure/dist`.
    doNotFollow: { path: "(node_modules|/dist/)" },
    exclude: { path: "(\\.next|coverage|database/generated)" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
      // Sem isto os subpaths (`@sld/contracts/env`) não resolvem e as arestas somem do grafo.
      exportsFields: ["exports"],
      conditionNames: ["types", "import", "require", "node", "default"],
    },
    /**
     * O `@/*` do app web.
     *
     * É o único `paths` do monorepo, e sem ele **nenhum** import interno do web
     * resolvia: todo módulo folha de `src/lib` e `src/components` aparecia como
     * órfão. Foi o que levou a regra `sem-orfaos` a excluir `^apps/` inteiro —
     * cegando-a justamente na metade do código onde código morto se acumula.
     */
    tsConfig: { fileName: ".dependency-cruiser.tsconfig.json" },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
