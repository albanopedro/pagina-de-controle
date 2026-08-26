import "server-only";
import { createPrismaClient, type Database } from "@sld/infrastructure";
import { getServerEnv } from "@/lib/env.server";

let client: Database | undefined;

/**
 * Cliente Prisma do app web, criado sob demanda e reaproveitado.
 *
 * Instanciar no topo do módulo abriria um pool a cada recompilação em
 * desenvolvimento, até esgotar as conexões do Postgres.
 */
export function getDb(): Database {
  client ??= createPrismaClient({ connectionString: getServerEnv().DATABASE_URL });
  return client;
}
