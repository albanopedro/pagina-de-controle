import { BadRequestException, Controller, Get, Inject, Param, Post } from "@nestjs/common";
import type { ProviderFactory } from "@sld/application";
import { isMarketplaceId, type MarketplaceId } from "@sld/domain";
import {
  runInTenantContext,
  type CurrentCompany,
  type PrismaConnectionRepository,
} from "@sld/infrastructure";
import { AuditService } from "../audit/audit.service";
import { RateLimit } from "../security/rate-limit.decorator";
import { API_ENV, type ApiEnv } from "../../config/env";
import { CONNECTION_WRITER, PROVIDER_FACTORY } from "../ingestion/ingestion.tokens";
import { CURRENT_COMPANY } from "../tenant/tenant.tokens";
import { BackfillService } from "./backfill.service";
import { OAuthStateService } from "./oauth-state.service";
import { z } from "zod";
import { ZodBody } from "../../shared/zod.pipe";

const exchangeSchema = z.object({
  /** `shop_id` da Shopee, quando o canal identifica a conta no retorno. */
  externalAccountId: z.string().optional(),
  code: z.string().min(1),
  state: z.string().min(1),
});

/**
 * Fluxo OAuth dos marketplaces.
 *
 * O usuário nunca informa a senha do marketplace ao sistema: ele autentica no
 * site oficial e o que volta para cá é um `code` de curta duração, trocado por
 * tokens que são cifrados antes de tocar o banco.
 */
@Controller("oauth")
export class OAuthController {
  constructor(
    @Inject(PROVIDER_FACTORY) private readonly providers: ProviderFactory,
    @Inject(CONNECTION_WRITER) private readonly connections: PrismaConnectionRepository,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly state: OAuthStateService,
    private readonly audit: AuditService,
    private readonly backfill: BackfillService,
    @Inject(CURRENT_COMPANY) private readonly company: CurrentCompany,
  ) {}

  /**
   * Devolve a URL de autorização em vez de redirecionar.
   *
   * Quem chama é o servidor do Next, não o navegador: o Next recebe a URL e
   * manda o navegador para o marketplace, e assim o fluxo inteiro acontece numa
   * origem só.
   */
  @Get(":provider/authorize")
  async authorize(@Param("provider") providerParam: string): Promise<{ url: string }> {
    const marketplaceId = this.resolveMarketplace(providerParam);
    const companyId = await this.company.id();

    const provider = await this.providers.forCompany(companyId, marketplaceId);
    if (!provider) {
      throw new BadRequestException(
        `Cadastre as credenciais do ${marketplaceId} antes de conectar uma conta`,
      );
    }

    const state = await this.state.issue({
      companyId,
      marketplaceId,
      returnTo: `${this.env.APP_URL}/settings/integrations`,
    });

    return {
      url: provider.buildAuthorizationUrl({
        state,
        redirectUri: this.callbackUrl(marketplaceId),
      }),
    };
  }

  /**
   * Troca o `code` por tokens e cria a conexão.
   *
   * Não redireciona e não é o endereço que o marketplace conhece: quem recebe o
   * callback do navegador é o app web, que repassa `code` e `state` para cá.
   *
   * A autorização desta chamada é o próprio `state`: imprevisível, de uso único
   * e portador da empresa de destino. É o que impede alguém de induzir o
   * callback a vincular uma conta de marketplace alheia a esta instalação.
   */
  @Post(":provider/exchange")
  // Consome um `state`. Limite baixo por origem para que adivinhá-lo por força
  // bruta não seja viável.
  @RateLimit({ limit: 20, windowSeconds: 60, scope: "ip" })
  async exchange(
    @Param("provider") providerParam: string,
    @ZodBody(exchangeSchema) body: z.infer<typeof exchangeSchema>,
  ): Promise<{ marketplaceId: MarketplaceId; connectionId: string }> {
    const marketplaceId = this.resolveMarketplace(providerParam);

    const payload = await this.state.consume(body.state);
    if (!payload) throw new BadRequestException("State inválido, expirado ou já utilizado");

    const provider = await this.providers.forCompany(payload.companyId, marketplaceId);
    if (!provider) throw new BadRequestException("Credenciais do marketplace não configuradas");

    const tokens = await provider.exchangeCode({
      code: body.code,
      redirectUri: this.callbackUrl(marketplaceId),
      // A Shopee identifica a loja já no callback e exige o valor na troca;
      // o Mercado Livre descobre a conta depois, ao ler o token.
      ...(body.externalAccountId ? { externalAccountId: body.externalAccountId } : {}),
    });

    const connectionId = await this.connections.upsertConnection({
      companyId: payload.companyId,
      marketplaceId,
      tokens,
    });

    // O contexto de empresa vem do `state`: esta requisição não carrega sessão.
    await runInTenantContext({ companyId: payload.companyId }, async () =>
      this.audit.record({
        action: "connection.created",
        entity: "MarketplaceConnection",
        entityId: connectionId,
        // Jamais registrar o token: o log de auditoria é lido por gente.
        diff: { marketplaceId, externalAccountId: tokens.externalAccountId },
      }),
    );

    // O histórico entra em segundo plano: o vendedor não deve esperar 30 dias
    // de pedidos com o navegador parado.
    this.backfill.schedule(connectionId);

    return { marketplaceId, connectionId };
  }

  private resolveMarketplace(param: string): MarketplaceId {
    const id = param.toUpperCase().replace(/-/g, "_");

    if (!isMarketplaceId(id) || !this.providers.implemented().includes(id)) {
      throw new BadRequestException(`Marketplace não disponível: ${param}`);
    }

    return id;
  }

  /**
   * Endereço que o marketplace conhece — no app web, não na API.
   *
   * Precisa ser idêntico no `authorize` e na troca do `code`: os provedores
   * validam a correspondência exata entre os dois.
   */
  private callbackUrl(marketplaceId: MarketplaceId): string {
    const slug = marketplaceId.toLowerCase().replace(/_/g, "-");
    return `${this.env.APP_URL}/api/oauth/${slug}/callback`;
  }
}
