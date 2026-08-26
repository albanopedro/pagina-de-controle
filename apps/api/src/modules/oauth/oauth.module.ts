import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { BackfillService } from "./backfill.service";
import { ConnectionReader } from "./connection.reader";
import { OAuthController } from "./oauth.controller";
import { OAuthStateService } from "./oauth-state.service";
import { OrderSyncService } from "./order-sync.service";
import { TokenRefreshScheduler } from "./token-refresh.scheduler";

@Module({
  imports: [IngestionModule],
  controllers: [OAuthController],
  providers: [
    OAuthStateService,
    ConnectionReader,
    BackfillService,
    // A varredura mora aqui, junto do backfill: os dois falam com o
    // marketplace pela mesma conexão e dividem o mesmo lock.
    OrderSyncService,
    TokenRefreshScheduler,
  ],
  exports: [BackfillService],
})
export class OAuthModule {}
