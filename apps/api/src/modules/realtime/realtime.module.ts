import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { DashboardContextBuilder } from "./dashboard-context.builder";
import { DashboardController } from "./dashboard.controller";
import { MetricsReader } from "./metrics.reader";
import { MetricsTickService } from "./metrics-tick.service";
import { RealtimeBridge } from "./realtime.bridge";
import { RealtimeGateway } from "./realtime.gateway";
import { SalesHistoryReader } from "./sales-history.reader";

@Module({
  imports: [IngestionModule],
  controllers: [DashboardController],
  providers: [
    RealtimeGateway,
    RealtimeBridge,
    MetricsReader,
    DashboardContextBuilder,
    MetricsTickService,
    SalesHistoryReader,
  ],
  exports: [RealtimeGateway, MetricsReader],
})
export class RealtimeModule {}
