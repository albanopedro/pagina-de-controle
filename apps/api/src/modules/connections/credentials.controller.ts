import { Controller, Delete, Get, Inject, Param, Put } from "@nestjs/common";
import { isMarketplaceId, type MarketplaceId } from "@sld/domain";
import type { CurrentCompany, PrismaCredentialRepository } from "@sld/infrastructure";
import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { ZodBody } from "../../shared/zod.pipe";
import { AuditService } from "../audit/audit.service";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { CREDENTIAL_REPOSITORY } from "../ingestion/ingestion.tokens";

const saveSchema = z.object({
  clientId: z.string().min(1).max(200),
  clientSecret: z.string().min(1).max(500),
});

/**
 * Credenciais da aplicação que a empresa registrou no marketplace.
 *
 * O segredo entra e nunca sai: não há rota que o devolva, nem mascarado. Quem
 * precisa trocá-lo digita de novo — é a única forma de garantir que uma sessão
 * comprometida não consiga extrair a credencial da plataforma.
 */
@Controller("marketplace-credentials")
export class CredentialsController {
  constructor(
    @Inject(CREDENTIAL_REPOSITORY) private readonly credentials: PrismaCredentialRepository,
    private readonly audit: AuditService,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  @Get()
  async list() {
    const stored = await this.credentials.list(await this.company.id());

    return stored.map((credential) => ({
      marketplaceId: credential.marketplaceId,
      clientId: credential.clientId,
      updatedAt: credential.updatedAt,
    }));
  }

  @Put(":marketplaceId")
  async save(
    @Param("marketplaceId") marketplaceParam: string,
    @ZodBody(saveSchema) body: z.infer<typeof saveSchema>,
  ) {
    const marketplaceId = this.resolve(marketplaceParam);

    await this.credentials.save({
      companyId: await this.company.id(),
      marketplaceId,
      clientId: body.clientId.trim(),
      clientSecret: body.clientSecret.trim(),
    });

    await this.audit.record({
      action: "marketplace_credential.saved",
      entity: "MarketplaceCredential",
      entityId: marketplaceId,
      // Só o `clientId`: registrar o segredo no log de auditoria o exporia a
      // quem tem permissão de leitura de auditoria, que é bem mais gente.
      diff: { marketplaceId, clientId: body.clientId },
    });

    return { marketplaceId, clientId: body.clientId };
  }

  @Delete(":marketplaceId")
  async remove(@Param("marketplaceId") marketplaceParam: string) {
    const marketplaceId = this.resolve(marketplaceParam);
    const removed = await this.credentials.remove(await this.company.id(), marketplaceId);

    if (removed) {
      await this.audit.record({
        action: "marketplace_credential.removed",
        entity: "MarketplaceCredential",
        entityId: marketplaceId,
      });
    }

    return { removed };
  }

  private resolve(param: string): MarketplaceId {
    const id = param.toUpperCase().replace(/-/g, "_");
    if (!isMarketplaceId(id)) throw new BadRequestException(`Marketplace desconhecido: ${param}`);
    return id;
  }
}
