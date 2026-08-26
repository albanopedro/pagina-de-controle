import { Module } from "@nestjs/common";
import { IngestionModule } from "../ingestion/ingestion.module";
import { ConnectionsController } from "./connections.controller";
import { CredentialsController } from "./credentials.controller";

@Module({
  imports: [IngestionModule],
  controllers: [ConnectionsController, CredentialsController],
})
export class ConnectionsModule {}
