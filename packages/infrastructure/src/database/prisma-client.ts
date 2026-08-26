import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";
import { rlsSettingFor } from "./tenant/rls";
import { applyTenantScope } from "./tenant/tenant-extension";

export type PrismaClientOptions = {
  connectionString: string;
  /** Consultas lentas viram log — útil para achar índice faltando em produção. */
  logQueries?: boolean;
};

/**
 * Cliente Prisma com o recorte de empresa já embutido.
 *
 * Nenhum repositório deve instanciar `PrismaClient` diretamente: é este `$extends`
 * que garante o isolamento multiempresa. Ver `tenant/tenant-extension.ts`.
 *
 * Nota de tipos: o Prisma continua exigindo `companyId` nos `create`, porque os
 * tipos gerados não enxergam a extensão. Quem resolve isso é a camada de
 * repositório, que recebe entrada de domínio e monta os argumentos com o
 * `currentCompanyId()` — fora dela, ninguém chama `db.<model>.create` direto.
 */
/**
 * Cliente cru, sem extensão nenhuma.
 *
 * Base dos dois clientes acima. Nenhum código de produto deve usá-lo direto:
 * sem a extensão, nada aplica o recorte de empresa.
 */
export function createRawPrismaClient({
  connectionString,
  logQueries = false,
}: PrismaClientOptions): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    log: logQueries ? ["query", "warn", "error"] : ["warn", "error"],
  });
}

export type GlobalPrismaClientOptions = PrismaClientOptions & {
  /**
   * Modelos que este cliente pode alcançar acima do recorte de empresa.
   *
   * Omitido, o bypass vale para tudo — é o que o harness de teste precisa, já
   * que ele inspeciona e limpa qualquer empresa. Informado, todo modelo de fora
   * da lista volta a cair no RLS, que é fail-closed: em vez de passar direto,
   * a consulta não enxerga linha alguma.
   */
  bypassModels?: ReadonlySet<string>;
};

/**
 * Cliente sem recorte de empresa, para quem legitimamente opera acima delas.
 *
 * Hoje é o harness de teste, que inspeciona e limpa qualquer empresa —
 * inclusive as que ele mesmo cria.
 *
 * Declara o bypass do RLS explicitamente. Sem isso, as políticas — que são
 * fail-closed — devolveriam vazio para tudo. É a mesma intenção do
 * `runWithoutTenant`, só que fixa para todo o ciclo de vida deste cliente.
 *
 * `bypassModels` estreita esse alcance quando o chamador sabe do que precisa.
 */
export function createGlobalPrismaClient({ bypassModels, ...options }: GlobalPrismaClientOptions) {
  const client = createRawPrismaClient(options);

  const withBypass = async <T>(operation: () => PromiseLike<T>): Promise<T> => {
    const [, result] = await client.$transaction([
      client.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`,
      operation() as never,
    ]);

    return result as T;
  };

  return client.$extends({
    name: "global-scope",
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          if (bypassModels && !bypassModels.has(model)) return query(args);
          return withBypass(() => query(args));
        },
      },
    },
  });
}
export function createPrismaClient({ connectionString, logQueries = false }: PrismaClientOptions) {
  const client = createRawPrismaClient({ connectionString, logQueries });

  /**
   * Executa a operação com a configuração de RLS na mesma transação.
   *
   * Forma em array de propósito: é o que garante que o `set_config` e a
   * consulta caiam na **mesma** transação, logo na mesma conexão. Chamar os
   * dois soltos deixaria a política lendo o valor de outra sessão.
   *
   * O `set_config` sai do cliente **sem extensão** — usar o estendido faria a
   * chamada recursar de volta para cá.
   */
  const withRls = async <T>(operation: () => PromiseLike<T>): Promise<T> => {
    const setting = rlsSettingFor();
    if (!setting) return operation();

    const [, result] = await client.$transaction([
      client.$executeRaw`SELECT set_config(${setting.name}, ${setting.value}, true)`,
      operation() as never,
    ]);

    return result as T;
  };

  return client.$extends({
    name: "tenant-scope",
    query: {
      // Consultas cruas não passam pelo recorte da extensão — é justamente o
      // caminho que o RLS existe para cobrir. Sem a configuração, a política
      // nega tudo; com ela, a consulta fica confinada à empresa corrente.
      async $queryRaw({ args, query }) {
        return withRls(() => query(args));
      },

      async $executeRaw({ args, query }) {
        return withRls(() => query(args));
      },

      async $queryRawUnsafe({ args, query }) {
        return withRls(() => query(args));
      },

      async $executeRawUnsafe({ args, query }) {
        return withRls(() => query(args));
      },

      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scoped = applyTenantScope(model, operation, args as Record<string, unknown>);

          // A configuração vale para **todo** modelo, inclusive os globais.
          // Pular os globais parecia economia até uma consulta a `Company`
          // filtrando por `connections: { some: {} }` passar a não achar nada:
          // o join alcança tabela protegida, e sem a configuração o RLS a
          // esvazia — silenciosamente, porque o resultado vazio é plausível.
          return withRls(() => query(scoped));
        },
      },
    },
  });
}

export type Database = ReturnType<typeof createPrismaClient>;
