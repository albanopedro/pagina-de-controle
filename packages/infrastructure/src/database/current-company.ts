import type { Database } from "./prisma-client";
import { runWithoutTenant } from "./tenant/tenant-context";

/**
 * A empresa da instalação.
 *
 * O produto roda para um operador só, numa rede local: não há login, não há
 * seleção de empresa, não há troca. Mas `companyId` continua sendo a chave que
 * particiona pedidos, métricas, metas, salas de socket e as políticas de RLS —
 * arrancá-la significaria reescrever o pipeline de ingestão e o tempo real para
 * não ganhar nada. Então ela permanece, resolvida uma vez, apontando sempre
 * para a mesma linha.
 *
 * O cache é do processo inteiro porque o valor não muda em execução: a empresa
 * nasce no seed e nenhuma tela a cria ou troca.
 */
export class CurrentCompany {
  private cached?: { id: string; name: string; currency: string; timezone: string };

  constructor(private readonly db: Database) {}

  async resolve(): Promise<{ id: string; name: string; currency: string; timezone: string }> {
    if (this.cached) return this.cached;

    // Fora do recorte de empresa: é justamente esta consulta que descobre qual
    // ela é. A mais antiga, para que criar uma segunda por engano não mude
    // silenciosamente de qual instalação estamos falando.
    const company = await runWithoutTenant(async () =>
      this.db.company.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, currency: true, timezone: true },
      }),
    );

    if (!company) {
      throw new MissingCompanyError();
    }

    this.cached = company;
    return company;
  }

  async id(): Promise<string> {
    return (await this.resolve()).id;
  }

  /** Descarta o cache. Chamado quando as configurações mudam. */
  forget(): void {
    this.cached = undefined;
  }
}

export class MissingCompanyError extends Error {
  constructor() {
    super("Nenhuma empresa cadastrada. Rode `pnpm db:seed` para criar a empresa da instalação.");
    this.name = "MissingCompanyError";
  }
}
