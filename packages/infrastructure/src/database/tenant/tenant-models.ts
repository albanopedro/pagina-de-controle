/**
 * Modelos com recorte por empresa.
 *
 * Lista explícita em vez de introspecção: incluir um modelo novo aqui deve ser
 * uma decisão consciente. O teste `tenant-models.spec.ts` compara esta lista com
 * o `schema.prisma` e falha se as duas divergirem.
 */
export const TENANT_MODELS = new Set([
  "MarketplaceConnection",
  "MarketplaceCredential",
  "Customer",
  "Product",
  "Order",
  "OrderItem",
  "Goal",
  "MetricSnapshot",
  "WebhookEvent",
  "AuditLog",
]);

/** Modelos globais por natureza — não pertencem a nenhuma empresa. */
export const GLOBAL_MODELS = new Set(["Company", "Marketplace"]);
