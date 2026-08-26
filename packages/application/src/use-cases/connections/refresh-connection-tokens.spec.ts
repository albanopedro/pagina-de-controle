import type { MarketplaceId } from "@sld/domain";
import { describe, expect, it } from "vitest";
import type { ConnectionWriter, ExpiringConnection, Lock } from "../../ports/connection-writer";
import type { MarketplaceProvider, OAuthTokens } from "../../ports/marketplace-provider";
import type { RefreshRequest } from "../../ports/marketplace-provider";
import type { ProviderFactory } from "../../ports/provider-factory";
import { RefreshConnectionTokens } from "./refresh-connection-tokens";

const connection = (overrides: Partial<ExpiringConnection> = {}): ExpiringConnection => ({
  connectionId: "conn-1",
  companyId: "company-1",
  marketplaceId: "MERCADO_LIVRE",
  refreshToken: "TG-refresh-1",
  externalAccountId: "seller-1",
  ...overrides,
});

class FakeWriter implements ConnectionWriter {
  readonly saved: { connectionId: string; tokens: OAuthTokens }[] = [];
  readonly errors: { connectionId: string; reason: string }[] = [];

  constructor(private readonly expiring: ExpiringConnection[] = [connection()]) {}

  async findExpiring(): Promise<ExpiringConnection[]> {
    return Promise.resolve(this.expiring);
  }

  async saveTokens(connectionId: string, tokens: OAuthTokens): Promise<void> {
    this.saved.push({ connectionId, tokens });
    return Promise.resolve();
  }

  async markError(connectionId: string, reason: string): Promise<void> {
    this.errors.push({ connectionId, reason });
    return Promise.resolve();
  }
}

class FakeRegistry implements ProviderFactory {
  readonly refreshedWith: RefreshRequest[] = [];

  constructor(
    private readonly available = true,
    private readonly failure?: Error,
  ) {}

  implemented(): MarketplaceId[] {
    return ["MERCADO_LIVRE"];
  }

  async forCompany(
    _companyId: string,
    id: MarketplaceId,
  ): Promise<MarketplaceProvider | undefined> {
    if (!this.available) return Promise.resolve(undefined);
    return Promise.resolve(this.build(id));
  }

  private build(id: MarketplaceId): MarketplaceProvider {
    const refreshedWith = this.refreshedWith;
    const failure = this.failure;

    return {
      id,
      capabilities: { webhooks: true, sqs: false, polling: true, catalog: true, stock: true },
      buildAuthorizationUrl: () => "",
      exchangeCode: () => Promise.reject(new Error("não usado")),
      refreshTokens: (input: RefreshRequest) => {
        refreshedWith.push(input);
        if (failure) return Promise.reject(failure);
        return Promise.resolve({
          accessToken: "novo-access",
          refreshToken: "TG-refresh-2",
          expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
          scopes: ["read"],
          externalAccountId: "123",
        });
      },
      verifyWebhook: () => ({ valid: true }),
      parseWebhook: () => [],
      fetchOrder: () => Promise.reject(new Error("não usado")),
      listOrdersSince: () => Promise.resolve({ orders: [] }),
      listProducts: () => Promise.resolve([]),
    };
  }
}

class FakeLock implements Lock {
  readonly keys: string[] = [];

  constructor(private readonly available = true) {}

  async runExclusive<T>(key: string, _ttl: number, fn: () => Promise<T>): Promise<T | undefined> {
    this.keys.push(key);
    if (!this.available) return Promise.resolve(undefined);
    return fn();
  }
}

describe("RefreshConnectionTokens", () => {
  it("renova e grava o par de tokens novo", async () => {
    const writer = new FakeWriter();
    const registry = new FakeRegistry();

    const outcome = await new RefreshConnectionTokens(writer, registry, new FakeLock()).execute();

    expect(outcome).toEqual({ refreshed: 1, failed: 0, skipped: 0 });
    // A conta viaja junto do token: sem ela a Shopee não consegue renovar.
    expect(registry.refreshedWith).toEqual([
      { refreshToken: "TG-refresh-1", externalAccountId: "seller-1" },
    ]);
    // O refresh token novo precisa ser gravado: o antigo já foi queimado.
    expect(writer.saved[0]?.tokens.refreshToken).toBe("TG-refresh-2");
  });

  it("renova cada conexão sob o seu próprio lock", async () => {
    const lock = new FakeLock();
    const writer = new FakeWriter([
      connection({ connectionId: "conn-1" }),
      connection({ connectionId: "conn-2" }),
    ]);

    await new RefreshConnectionTokens(writer, new FakeRegistry(), lock).execute();

    // Lock por conexão: empresas diferentes não esperam umas pelas outras.
    expect(lock.keys).toEqual(["refresh:conn-1", "refresh:conn-2"]);
  });

  it("não renova quando outra réplica já está renovando", async () => {
    const writer = new FakeWriter();
    const registry = new FakeRegistry();

    const outcome = await new RefreshConnectionTokens(
      writer,
      registry,
      new FakeLock(false),
    ).execute();

    // O refresh token do Mercado Livre é de uso único: renovar em paralelo
    // invalidaria a conexão.
    expect(outcome).toEqual({ refreshed: 0, failed: 0, skipped: 1 });
    expect(registry.refreshedWith).toEqual([]);
    expect(writer.saved).toEqual([]);
  });

  it("marca a conexão como erro quando o marketplace recusa", async () => {
    const writer = new FakeWriter();
    const registry = new FakeRegistry(true, new Error("invalid_grant"));

    const outcome = await new RefreshConnectionTokens(writer, registry, new FakeLock()).execute();

    expect(outcome).toEqual({ refreshed: 0, failed: 1, skipped: 0 });
    expect(writer.errors[0]).toMatchObject({ connectionId: "conn-1", reason: "invalid_grant" });
    expect(writer.saved).toEqual([]);
  });

  it("uma conexão quebrada não impede as outras de renovar", async () => {
    const writer = new FakeWriter([
      connection({ connectionId: "conn-1" }),
      connection({ connectionId: "conn-2", marketplaceId: "SHOPEE" }),
    ]);

    const outcome = await new RefreshConnectionTokens(
      writer,
      new FakeRegistry(),
      new FakeLock(),
    ).execute();

    expect(outcome.refreshed).toBe(2);
  });

  it("ignora marketplace sem credencial configurada", async () => {
    const writer = new FakeWriter();

    const outcome = await new RefreshConnectionTokens(
      writer,
      new FakeRegistry(false),
      new FakeLock(),
    ).execute();

    expect(outcome).toEqual({ refreshed: 0, failed: 0, skipped: 1 });
  });

  it("nada a renovar não é erro", async () => {
    const outcome = await new RefreshConnectionTokens(
      new FakeWriter([]),
      new FakeRegistry(),
      new FakeLock(),
    ).execute();

    expect(outcome).toEqual({ refreshed: 0, failed: 0, skipped: 0 });
  });
});
