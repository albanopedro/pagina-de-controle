import type { TenantScope } from "@sld/application";
import { runInTenantContext } from "./tenant-context";

/** Implementação da porta sobre o `AsyncLocalStorage` do contexto de tenant. */
export class PrismaTenantScope implements TenantScope {
  async runFor<T>(companyId: string, fn: () => Promise<T>): Promise<T> {
    return runInTenantContext({ companyId }, async () => fn());
  }
}
