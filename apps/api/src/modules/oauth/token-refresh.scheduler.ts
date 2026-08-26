import { Inject, Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import type { RefreshConnectionTokens } from "@sld/application";
import { REFRESH_TOKENS } from "../ingestion/ingestion.tokens";

/**
 * A cada 5 minutos: bem mais frequente que a janela de renovação de 15 min, de
 * modo que uma passagem perdida (deploy, reinício) ainda deixa duas chances
 * antes de o token vencer.
 */
const EVERY_5_MINUTES = 5 * 60 * 1000;

@Injectable()
export class TokenRefreshScheduler {
  private readonly logger = new Logger(TokenRefreshScheduler.name);

  constructor(@Inject(REFRESH_TOKENS) private readonly refresh: RefreshConnectionTokens) {}

  @Interval(EVERY_5_MINUTES)
  async tick(): Promise<void> {
    try {
      const outcome = await this.refresh.execute();

      if (outcome.refreshed > 0 || outcome.failed > 0) {
        this.logger.log(
          `tokens: ${outcome.refreshed} renovado(s), ${outcome.failed} falha(s), ${outcome.skipped} ignorado(s)`,
        );
      }
    } catch (error) {
      // O agendador não pode morrer: a próxima passagem tenta de novo.
      this.logger.error(`renovação de tokens falhou: ${String(error)}`);
    }
  }
}
