import { AsyncLocalStorage } from "node:async_hooks";

export type TenantScope =
  | {
      scope: "tenant";
      companyId: string;
      /** Quem originou a operação, quando há usuário. Alimenta o AuditLog. */
      actorId?: string;
      /** Origem da requisição, para auditoria. Ausente em job de segundo plano. */
      request?: { ip?: string; userAgent?: string };
    }
  | { scope: "global" };

const storage = new AsyncLocalStorage<TenantScope>();

/**
 * Contexto do tenant propagado pela execução assíncrona.
 *
 * Vive aqui, e não num parâmetro repassado de mão em mão, porque a extensão do
 * Prisma precisa alcançá-lo de dentro de qualquer repositório sem que o autor da
 * query tenha que lembrar de nada.
 *
 * **Aguarde a query dentro do callback.** `PrismaPromise` é lazy: só executa no
 * `await`, e um `await` fora daqui roda sem contexto e falha.
 *
 *     runInTenantContext(ctx, async () => await db.order.findMany())  // ✓
 *     runInTenantContext(ctx, () => db.order.findMany())              // ✗
 *
 * Na prática o contexto embrulha a requisição ou o job inteiro, então todo
 * `await` já acontece dentro dele.
 */
export function runInTenantContext<T>(
  context: { companyId: string; actorId?: string; request?: { ip?: string; userAgent?: string } },
  fn: () => T,
): T {
  return storage.run({ scope: "tenant", ...context }, fn);
}

/**
 * Executa sem recorte de empresa.
 *
 * É explícito de propósito: ausência de contexto é erro, não permissão. Só
 * operações legitimamente globais entram aqui — seed, catálogo de marketplaces,
 * ingestão de webhook antes de resolver a empresa, jobs de manutenção.
 */
export function runWithoutTenant<T>(fn: () => T): T {
  return storage.run({ scope: "global" }, fn);
}

export function getTenantScope(): TenantScope | undefined {
  return storage.getStore();
}

/** `companyId` corrente, ou `undefined` fora de um contexto de empresa. */
export function currentCompanyId(): string | undefined {
  const current = storage.getStore();
  return current?.scope === "tenant" ? current.companyId : undefined;
}

export function currentActorId(): string | undefined {
  const current = storage.getStore();
  return current?.scope === "tenant" ? current.actorId : undefined;
}

/**
 * Origem da requisição corrente.
 *
 * Viaja junto do tenant porque tem o mesmo ciclo de vida — nasce e morre com a
 * requisição — e porque a auditoria precisa das duas coisas ao mesmo tempo.
 */
export function currentRequestOrigin(): { ip?: string; userAgent?: string } | undefined {
  const current = storage.getStore();
  return current?.scope === "tenant" ? current.request : undefined;
}
