import { getTenantScope } from "./tenant-context";
import { TENANT_MODELS } from "./tenant-models";

export class MissingTenantContextError extends Error {
  constructor(model: string, operation: string) {
    super(
      `Consulta a "${model}.${operation}" fora de contexto de empresa. ` +
        `Use runInTenantContext() ou, se a operação for legitimamente global, runWithoutTenant().`,
    );
    this.name = "MissingTenantContextError";
  }
}

type QueryArgs = Record<string, unknown>;

function scopeWhere(args: QueryArgs, companyId: string): QueryArgs {
  const where = (args["where"] as QueryArgs | undefined) ?? {};
  return { ...args, where: { ...where, companyId } };
}

function scopeData(args: QueryArgs, companyId: string): QueryArgs {
  const data = args["data"];

  if (Array.isArray(data)) {
    return { ...args, data: data.map((row) => ({ ...(row as QueryArgs), companyId })) };
  }

  return { ...args, data: { ...(data as QueryArgs), companyId } };
}

/**
 * Aplica o recorte por empresa em toda operação de modelo com `companyId`.
 *
 * A garantia que importa: não existe caminho em que uma query de modelo
 * multiempresa escape sem filtro. Ou o contexto existe e o filtro entra, ou a
 * chamada falha. Esquecer o `where` deixa de ser possível.
 *
 * Segunda camada (RLS no Postgres) entra na Fase 4.6, como defesa em profundidade.
 */
export function applyTenantScope(model: string, operation: string, args: QueryArgs): QueryArgs {
  if (!TENANT_MODELS.has(model)) return args;

  const scope = getTenantScope();
  if (!scope) throw new MissingTenantContextError(model, operation);
  if (scope.scope === "global") return args;

  const { companyId } = scope;

  switch (operation) {
    case "create":
    case "createMany":
    case "createManyAndReturn":
      return scopeData(args, companyId);

    case "upsert": {
      const scoped = scopeWhere(args, companyId);
      return {
        ...scoped,
        create: { ...(scoped["create"] as QueryArgs), companyId },
      };
    }

    case "findUnique":
    case "findUniqueOrThrow":
    case "findFirst":
    case "findFirstOrThrow":
    case "findMany":
    case "count":
    case "aggregate":
    case "groupBy":
    case "update":
    case "updateMany":
    case "updateManyAndReturn":
    case "delete":
    case "deleteMany":
      return scopeWhere(args, companyId);

    default:
      // Operação desconhecida: recusar é mais seguro do que deixar passar sem filtro.
      throw new MissingTenantContextError(model, operation);
  }
}
