import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../../test/database-url";
import { createPrismaClient, type Database } from "../prisma-client";
import { runWithoutTenant } from "../tenant/tenant-context";
import { PrismaGoalRepository } from "./prisma-goal-repository";

const db: Database = createPrismaClient({ connectionString: testDatabaseUrl() });
const repository = new PrismaGoalRepository(db);

let companyId: string;

const definirMeta = async (period: string, targetAmount: number, type = "DAILY" as const) =>
  runWithoutTenant(async () => {
    await db.goal.create({
      data: {
        companyId,
        type,
        scope: "COMPANY",
        targetAmount,
        period: new Date(`${period}T00:00:00.000Z`),
      },
    });
  });

/**
 * Contra Postgres real: o que se prova aqui é a consulta — o recorte por data e
 * a ordenação. Um dublê em memória provaria o dublê.
 *
 * A regra mudou em 11/08/2026. Antes a busca exigia data exata, e o efeito
 * observado era o painel abrir com o anel de progresso e o "faltam R$ X" vazios
 * em quase todo dia, porque ninguém cadastra meta toda manhã. Agora a meta vale
 * do dia em que foi definida até alguém definir outra.
 */
describe("PrismaGoalRepository", () => {
  beforeEach(async () => {
    await runWithoutTenant(async () => {
      await db.goal.deleteMany({});
      await db.company.deleteMany({ where: { slug: "metas" } });

      const company = await db.company.create({
        data: { name: "Metas", slug: "metas", timezone: "America/Sao_Paulo" },
      });
      companyId = company.id;
    });
  });

  afterAll(async () => {
    await runWithoutTenant(async () => {
      await db.goal.deleteMany({});
      await db.company.deleteMany({ where: { slug: "metas" } });
    });
    await db.$disconnect();
  });

  it("a meta definida hoje vale hoje", async () => {
    await definirMeta("2026-08-11", 500);

    const meta = await repository.findActive(companyId, "DAILY", "2026-08-11");

    expect(meta?.targetCents).toBe(50_000);
  });

  it("continua valendo nos dias seguintes, sem recadastro", async () => {
    // O ponto da mudança. Antes, esta consulta devolvia `undefined` e a tela
    // dizia "meta não definida" no dia seguinte ao cadastro.
    await definirMeta("2026-08-11", 500);

    const meta = await repository.findActive(companyId, "DAILY", "2026-08-25");

    expect(meta?.targetCents).toBe(50_000);
  });

  it("uma meta nova substitui a anterior a partir do dia dela", async () => {
    await definirMeta("2026-08-01", 300);
    await definirMeta("2026-08-10", 800);

    // Antes de a nova entrar em vigor, vale a antiga.
    expect((await repository.findActive(companyId, "DAILY", "2026-08-05"))?.targetCents).toBe(
      30_000,
    );
    // A partir do dia dela, vale a nova.
    expect((await repository.findActive(companyId, "DAILY", "2026-08-10"))?.targetCents).toBe(
      80_000,
    );
  });

  it("meta futura não vale hoje", async () => {
    // Planejar o alvo do mês que vem não pode trocar o de hoje pelas costas de
    // quem está olhando a tela.
    await definirMeta("2026-09-01", 900);

    expect(await repository.findActive(companyId, "DAILY", "2026-08-11")).toBeUndefined();
  });

  it("sem meta nenhuma devolve vazio, e não zero", async () => {
    // "Sem meta" e "meta de R$ 0,00" são coisas diferentes na tela: a primeira
    // convida a definir, a segunda diz que a meta já foi batida.
    expect(await repository.findActive(companyId, "DAILY", "2026-08-11")).toBeUndefined();
  });

  it("cada horizonte enxerga só as próprias metas", async () => {
    // Sem o recorte por tipo, a meta diária de R$ 500 apareceria como meta
    // mensal e o progresso do mês nasceria em 6.000%.
    await definirMeta("2026-08-01", 500, "DAILY");

    expect(await repository.findActive(companyId, "MONTHLY", "2026-08-01")).toBeUndefined();
  });

  /**
   * `findActiveDetailed` é o mesmo caminho de `findActive`, com o suficiente a
   * mais para a tela de Metas editar. Existe porque o `GoalsController`
   * chegou a reimplementar esta consulta por conta própria — e, ao fazer isso,
   * ficou para trás quando a regra mudou de data exata para "mais recente até
   * a data": a tela de Configurações passou a mostrar "meta não definida" para
   * um alvo que o Monitor e a TV, lendo por aqui, mostravam certo.
   */
  describe("findActiveDetailed", () => {
    it("traz id e o período real da definição, não a data consultada", async () => {
      await definirMeta("2026-08-03", 500);

      const meta = await repository.findActiveDetailed(companyId, "DAILY", "2026-08-11");

      expect(meta?.targetCents).toBe(50_000);
      expect(meta?.type).toBe("DAILY");
      // "Desde quando" é 03/08 — o dia em que a meta foi definida — mesmo a
      // consulta tendo sido para 11/08. É essa diferença que a tela usa para
      // mostrar "vale desde 03/08" em vez de fingir que foi definida hoje.
      expect(meta?.period).toBe("2026-08-03");
      expect(typeof meta?.id).toBe("string");
    });

    it("sem meta nenhuma devolve vazio", async () => {
      expect(await repository.findActiveDetailed(companyId, "DAILY", "2026-08-11")).toBeUndefined();
    });
  });
});
