export {
  createPrismaClient,
  createGlobalPrismaClient,
  createRawPrismaClient,
  type Database,
  type GlobalPrismaClientOptions,
  type PrismaClientOptions,
} from "./database/prisma-client";
export {
  currentActorId,
  currentRequestOrigin,
  currentCompanyId,
  getTenantScope,
  runInTenantContext,
  runWithoutTenant,
  type TenantScope,
} from "./database/tenant/tenant-context";
export { PrismaConnectionRepository } from "./database/repositories/prisma-connection-repository";
export { PrismaGoalRepository } from "./database/repositories/prisma-goal-repository";
export { PrismaProductRepository } from "./database/repositories/prisma-product-repository";
export { PrismaSnapshotRepository } from "./database/repositories/prisma-snapshot-repository";
export { PrismaOrderRepository } from "./database/repositories/prisma-order-repository";
export { MissingCompanyContextError } from "./database/errors";
export { CurrentCompany, MissingCompanyError } from "./database/current-company";
export { toCents, toDecimal } from "./database/decimal";
export { createRedis, type Redis, type RedisFactoryOptions } from "./cache/redis-client";
export { RedisLock } from "./cache/redis-lock";
export { ServiceMetrics } from "./observability/metrics";
export {
  currentTrace,
  currentTraceId,
  runWithTrace,
  type TraceContext,
} from "./observability/trace-context";
export { RedisMetricsStore } from "./cache/redis-metrics-store";
export { RedisRateLimiter, type RateLimitVerdict } from "./cache/redis-rate-limiter";
export {
  TokenDecryptionError,
  TokenVault,
  type SealedToken,
  type TokenVaultOptions,
} from "./crypto/token-vault";
export {
  MercadoLivreApiError,
  MercadoLivreProvider,
  type MercadoLivreOptions,
} from "./marketplaces/mercado-livre/mercado-livre.provider";
export { RedisEventPublisher } from "./messaging/redis-event-publisher";
export { PrismaTenantScope } from "./database/tenant/prisma-tenant-scope";
export { MissingTenantContextError } from "./database/tenant/tenant-extension";
export { FakeProvider, type FakeProviderOptions } from "./marketplaces/fake/fake-provider";
export { FAKE_CATALOG, type CatalogEntry } from "./marketplaces/fake/catalog";
export {
  CredentialAwareProviderFactory,
  type ProviderFactoryOptions,
} from "./marketplaces/provider-factory";
export {
  PrismaCredentialRepository,
  type StoredCredential,
} from "./database/repositories/prisma-credential-repository";
export { GLOBAL_MODELS, TENANT_MODELS } from "./database/tenant/tenant-models";
export type { PrismaClient } from "./database/generated/client";
// Namespace do Prisma para valores especiais de coluna (`DbNull` em Json).
export { Prisma } from "./database/generated/client";
