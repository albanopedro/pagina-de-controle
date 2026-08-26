import { Controller, Get, Inject, Put } from "@nestjs/common";
import { assertValidTimeZone } from "@sld/domain";
import { runInTenantContext, type Database, type CurrentCompany } from "@sld/infrastructure";
import { z } from "zod";
import { ZodBody } from "../../shared/zod.pipe";
import { AuditService } from "../audit/audit.service";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { DATABASE } from "../database/database.module";
import { MetricsReader } from "../realtime/metrics.reader";

const settingsSchema = z.object({
  name: z.string().trim().min(1).max(80),
  timezone: z.string().refine(
    (value) => {
      try {
        assertValidTimeZone(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: "fuso horário inválido" },
  ),
  currency: z.enum(["BRL", "USD", "EUR"]),
  /** Som de venda na TV. Preferência da empresa, não do aparelho. */
  saleSound: z.boolean(),
  /** Segundos entre painéis no modo TV. */
  panelRotationSeconds: z.number().int().min(5).max(120),
});

export type CompanySettings = z.infer<typeof settingsSchema>;

/**
 * Configurações da empresa.
 *
 * O fuso é o campo com mais consequência: ele define o que é "hoje" para
 * faturamento, meta, snapshot e gráfico por hora. Trocá-lo muda o recorte de
 * todos eles — daí a validação contra a base de fusos do runtime, em vez de
 * aceitar texto livre.
 */
@Controller("settings")
export class SettingsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly metrics: MetricsReader,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async read(): Promise<CompanySettings> {
    const company = await runInTenantContext({ companyId: await this.company.id() }, async () =>
      this.db.company.findUniqueOrThrow({
        where: { id: await this.company.id() },
        select: { name: true, timezone: true, currency: true, settings: true },
      }),
    );

    const stored = (company.settings ?? {}) as Partial<CompanySettings>;

    return {
      name: company.name,
      timezone: company.timezone,
      currency: (company.currency as CompanySettings["currency"]) ?? "BRL",
      saleSound: stored.saleSound ?? false,
      panelRotationSeconds: stored.panelRotationSeconds ?? 20,
    };
  }

  @Put()
  async update(@ZodBody(settingsSchema) body: CompanySettings): Promise<CompanySettings> {
    // Uma resolução só: o id não muda dentro do método, e resolvê-lo de novo
    // depois de `company.forget()` forçaria uma consulta ao Postgres que o
    // processo já tinha em cache — só para reler o mesmo valor.
    const companyId = await this.company.id();

    await runInTenantContext({ companyId }, async () =>
      this.db.company.update({
        where: { id: companyId },
        data: {
          name: body.name,
          timezone: body.timezone,
          currency: body.currency,
          // Preferências de apresentação ficam em Json: crescem com o produto e
          // não merecem uma coluna cada.
          settings: {
            saleSound: body.saleSound,
            panelRotationSeconds: body.panelRotationSeconds,
          },
        },
      }),
    );

    // Antes de responder: a próxima leitura de métrica precisa já enxergar o
    // fuso novo. Sem isto, a pessoa salva, a tela recarrega e ainda mostra o
    // dia recortado pelo fuso antigo.
    this.metrics.forget(companyId);

    await this.audit.record({
      action: "company.settings_updated",
      entity: "Company",
      entityId: companyId,
      diff: { timezone: body.timezone, currency: body.currency },
    });

    // Por último: o cache da empresa também guarda nome, fuso e moeda — o
    // mesmo problema do cache de métricas, sem descartá-lo as telas seguem com
    // o valor anterior até o processo reiniciar. Descartar antes da auditoria
    // forçaria a linha acima a reler do banco um id que já tínhamos.
    this.company.forget();

    return body;
  }
}
