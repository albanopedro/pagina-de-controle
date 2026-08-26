import { Module } from "@nestjs/common";
import { RealtimeModule } from "../realtime/realtime.module";
import { AuditController } from "./audit.controller";
import { SettingsController } from "./settings.controller";

/**
 * Importa `RealtimeModule` por causa do fuso: trocá-lo muda o recorte de "hoje"
 * em toda leitura de métrica, e o `MetricsReader` mantém um cache que precisa
 * ser descartado na hora da escrita.
 */
@Module({
  imports: [RealtimeModule],
  controllers: [SettingsController, AuditController],
})
export class SettingsModule {}
