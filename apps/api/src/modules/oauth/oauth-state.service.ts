import { randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Redis } from "@sld/infrastructure";
import { REDIS } from "../redis/redis.module";

/** O usuário tem 10 minutos para concluir o login no marketplace. */
const STATE_TTL_SECONDS = 600;

export type OAuthState = {
  companyId: string;
  marketplaceId: string;
  returnTo: string;
};

/**
 * `state` do OAuth: proteção contra CSRF no fluxo de autorização.
 *
 * Sem ele, alguém induziria o callback a completar com um `code` próprio,
 * vinculando a conta de marketplace dele a esta instalação — e passando a
 * despejar as vendas dele na sua dashboard.
 *
 * O valor é consumido na primeira leitura (`GETDEL`): um callback repetido não
 * cria uma segunda conexão.
 */
@Injectable()
export class OAuthStateService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async issue(payload: OAuthState): Promise<string> {
    const state = randomBytes(24).toString("base64url");

    await this.redis.set(this.key(state), JSON.stringify(payload), "EX", STATE_TTL_SECONDS);

    return state;
  }

  async consume(state: string): Promise<OAuthState | undefined> {
    const raw = await this.redis.getdel(this.key(state));
    if (!raw) return undefined;

    try {
      return JSON.parse(raw) as OAuthState;
    } catch {
      return undefined;
    }
  }

  private key(state: string): string {
    return `oauth:state:${state}`;
  }
}
