import { createGlobalPrismaClient } from "@sld/infrastructure";
import { loadRootEnv } from "@sld/contracts/node";

loadRootEnv();

const connectionString = process.env["DATABASE_URL"];
if (!connectionString) throw new Error("DATABASE_URL não definida");

/**
 * Acesso direto ao banco, no papel de bastidor do teste.
 *
 * Usa o cliente de escopo global porque o teste opera acima das empresas —
 * cria, inspeciona e limpa qualquer uma delas. Passar pelo recorte de tenant
 * aqui só esconderia o que o teste precisa enxergar.
 */
export const db = createGlobalPrismaClient({ connectionString });
